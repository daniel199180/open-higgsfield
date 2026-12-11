"use client";

/* eslint-disable @next/next/no-img-element -- Private brand assets are served through authenticated URLs. */
import { AtSign, ImagePlus, Star, Trash2 } from "lucide-react";
import { MAX_BRAND_REFERENCES } from "@/social/brand";
import { applications, categories, type VisualReference } from "@/social/visual-references";
import { ReferenceFields } from "./ReferenceFields";

export function BrandReferencesEditor({ references, disabled, onChange, onUpload, onMention, selected, onSelect }: {
    references: VisualReference[]; disabled: boolean; onChange: (value: VisualReference[]) => void;
    onUpload: (files: File[]) => void; onMention: (name: string) => void;
    selected?: string; onSelect: (assetId: string) => void;
}) {
    const item = references.find(ref => ref.assetId === selected) ?? references[0];
    const approved = references.filter(ref => ref.approved);
    const update = (patch: Partial<VisualReference>) => onChange(references.map(ref => ref === item ? { ...ref, ...patch } : ref));
    return <fieldset id="brand-references" disabled={disabled} className="@container min-w-0 scroll-mt-24 space-y-4" aria-label="Referencias visuales">
        <h4 className="flex items-center gap-3 text-sm font-semibold"><span className="text-xs font-semibold text-[#ff4d4d]">02</span>Referencias visuales <span className="ml-auto text-xs font-normal text-white/60">{references.length}/{MAX_BRAND_REFERENCES}</span></h4>
        <p className="text-xs leading-5 text-white/60">Elige qué tomar de cada imagen. La estrella identifica los diseños aprobados. Solo se envían las referencias activas que correspondan a la pieza.</p>
        {approved.length > 0 && <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="mr-1 inline-flex items-center gap-1.5 text-amber-200"><Star size={13} fill="currentColor" />Aprobados · {approved.length}</span>
            {approved.map(ref => <button key={ref.assetId} type="button" aria-pressed={item === ref} onClick={() => onSelect(ref.assetId)}
                className="max-w-full truncate rounded-full border border-white/10 px-2.5 py-1 text-white/65 aria-pressed:border-amber-200/40 aria-pressed:text-amber-100">@{ref.name}</button>)}
        </div>}
        {item && <>
            <div className="grid grid-cols-3 gap-2 @min-[520px]:grid-cols-4">
                {references.map(ref => <button type="button" key={ref.assetId} onClick={() => onSelect(ref.assetId)} aria-pressed={ref === item}
                    className="relative min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[.03] text-left aria-pressed:border-[#ff4d4d] aria-pressed:bg-[#ff4d4d]/10">
                    <img src={`/api/workflows/assets/${ref.assetId}`} alt="" className="aspect-square w-full object-contain" />
                    {ref.approved && <span aria-label="Aprobado" className="absolute right-1 top-1 rounded-full bg-black/80 p-1 text-amber-300"><Star size={13} fill="currentColor" /></span>}
                    <span className="block truncate px-2 pt-2 text-xs font-semibold">@{ref.name}</span>
                    <span className="block truncate px-2 pb-2 pt-1 text-[10px] text-white/60">{ref.enabled === false ? "Desactivada" : categories[ref.category ?? "style"]}</span>
                </button>)}
            </div>
            <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[.025] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-white">@{item.name}</span>
                    <span className="text-white/55">{item.enabled === false ? "Desactivada" : applications[item.applyTo ?? "all"]}</span>
                </div>
                <ReferenceFields value={item} onChange={update} />
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs">
                    <button type="button" disabled={item.enabled === false || !/^[a-z][a-z0-9_-]{0,39}$/.test(item.name)} onClick={() => onMention(item.name)} className="flex items-center gap-1 text-[#ff7777] disabled:opacity-40"><AtSign size={14} />Mencionar en reglas</button>
                    <button type="button" aria-label={`Quitar referencia ${item.name}`} onClick={() => onChange(references.filter(ref => ref !== item))} className="flex items-center gap-1 p-1 text-white/60 hover:text-red-300"><Trash2 size={14} />Quitar</button>
                </div>
            </div>
        </>}
        <label className="block cursor-pointer rounded-2xl border border-dashed border-white/20 p-4 text-xs text-white/65 hover:border-white/40 focus-within:ring-1">
            <span className="flex items-center justify-center gap-2"><ImagePlus size={16} />{references.length >= MAX_BRAND_REFERENCES ? "Límite de referencias alcanzado" : "Añadir imágenes de referencia"}</span>
            <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/avif" disabled={references.length >= MAX_BRAND_REFERENCES} className="sr-only" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) onUpload(files); }} />
        </label>
    </fieldset>;
}
