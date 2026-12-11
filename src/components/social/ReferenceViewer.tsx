"use client";

/* eslint-disable @next/next/no-img-element -- Show the authenticated original at its own aspect ratio. */
import { useState } from "react";
import { ChevronLeft, ChevronRight, Scan, Star } from "lucide-react";
import { compositionFormat, defaultComposition, type Composition } from "@/social/composition";
import { categories, type VisualReference } from "@/social/visual-references";

export function ReferenceViewer({ references, selected, onSelect, composition }: {
    references: VisualReference[]; selected?: string; onSelect: (id: string) => void; composition?: Composition;
}) {
    const [guides, setGuides] = useState(true);
    const [size, setSize] = useState<{ id: string; ratio: string }>();
    const index = Math.max(0, references.findIndex(ref => ref.assetId === selected));
    const ref = references[index];
    if (!ref) return null;
    const format = size?.id === ref.assetId && size.ratio ? compositionFormat(size.ratio) : null;
    const margins = format && (composition ?? defaultComposition).margins[format];
    const move = (delta: number) => onSelect(references[(index + delta + references.length) % references.length].assetId);
    return <aside aria-label="Arte de referencia" className="min-w-0 space-y-3 rounded-3xl border border-white/10 bg-[#101010] p-4 lg:sticky lg:top-24">
        <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-white/50">Referencia {index + 1} de {references.length}</p>
                <h3 className="mt-1 truncate text-sm font-semibold">{ref.approved && <Star className="mr-1 inline text-amber-300" fill="currentColor" size={14} />}@{ref.name}</h3>
            </div>
            <button type="button" aria-pressed={guides} onClick={() => setGuides(!guides)}
                className="flex shrink-0 items-center gap-2 rounded-full border border-white/15 px-3 py-2 text-xs aria-pressed:border-cyan-200/30 aria-pressed:text-cyan-200"><Scan size={14}/>Márgenes</button>
        </div>
        <div className="grid min-h-32 place-items-center rounded-2xl bg-black/50 p-2">
            <div className="relative w-fit max-w-full overflow-hidden">
                <img key={ref.assetId} src={`/api/workflows/assets/${ref.assetId}`} alt={`Referencia ${ref.name}`}
                    className="block max-h-[50dvh] w-auto max-w-full"
                    onLoad={({ currentTarget: img }) => setSize({ id: ref.assetId, ratio: img.naturalWidth + ":" + img.naturalHeight })}
                    onError={() => setSize({ id: ref.assetId, ratio: "" })} />
                {guides && margins && <div aria-hidden className="pointer-events-none absolute border border-dashed border-cyan-200"
                    style={{ inset: `${margins.top}% ${margins.right}% ${margins.bottom}% ${margins.left}%`, boxShadow: "0 0 0 100vmax #0006, inset 0 0 0 1px #0005" }} />}
            </div>
        </div>
        <div className="flex items-center justify-between gap-3">
            <div className="text-xs leading-5 text-white/65">
                <p>{categories[ref.category ?? "style"]}{ref.enabled === false && " · Desactivada"}</p>
                {guides && format && <p className="text-cyan-200">{composition?.enabled ? "Guías" : "Guías de muestra"} · {format}</p>}
                {size?.id === ref.assetId && !size.ratio && <p role="alert">No se pudo cargar el arte.</p>}
            </div>
            {references.length > 1 && <div className="flex gap-2">
                <button type="button" className="rounded-full border border-white/10 p-2 hover:bg-white/10" aria-label="Referencia anterior" onClick={() => move(-1)}><ChevronLeft size={16}/></button>
                <button type="button" className="rounded-full border border-white/10 p-2 hover:bg-white/10" aria-label="Referencia siguiente" onClick={() => move(1)}><ChevronRight size={16}/></button>
            </div>}
        </div>
        <button type="button" onClick={() => document.getElementById("brand-references")?.scrollIntoView({ behavior: "smooth" })}
            className="w-full rounded-xl border border-white/15 p-2 text-xs hover:bg-white/5">Configurar esta referencia</button>
    </aside>;
}
