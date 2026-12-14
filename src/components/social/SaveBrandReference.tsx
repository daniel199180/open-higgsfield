"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { mutate } from "swr";
import { MAX_BRAND_REFERENCES, brandMentionTokens } from "@/social/brand";
import type { BrandSystem } from "@/social/types";
import { newReference } from "@/social/visual-references";
import { ReferenceFields } from "./ReferenceFields";

const library = "/api/social?includeAssets=0";

export function SaveBrandReference({ taskId, index, initialBrandId }: { taskId: string; index: number; initialBrandId?: string }) {
    const [open, setOpen] = useState(false);
    const [brands, setBrands] = useState<BrandSystem[]>([]);
    const [brandId, setBrandId] = useState("");
    const [options, setOptions] = useState(newReference(""));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [saved, setSaved] = useState("");
    const current = brands.find(brand => brand.id === brandId);
    const full = (current?.references?.length ?? 0) >= MAX_BRAND_REFERENCES;

    function choose(brand?: BrandSystem) {
        setError("");
        setBrandId(brand?.id ?? "");
        const taken = new Set(brand ? brandMentionTokens(brand) : []);
        let n = 1;
        while (taken.has(`arte-${n}`)) n++;
        setOptions({ ...newReference(`arte-${n}`), approved: true });
    }

    async function start() {
        if (open) { setOpen(false); setError(""); return; }
        setBusy(true); setError(""); setSaved("");
        try {
            const response = await fetch(library, { cache: "no-store" });
            if (!response.ok) throw new Error("No se pudieron cargar las marcas.");
            const data: { brands: BrandSystem[] } = await response.json();
            setBrands(data.brands);
            const preferred = initialBrandId ?? localStorage.getItem("open-higgsfield:selected-brand");
            choose(data.brands.find(item => item.id === preferred));
            setOpen(true);
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Error al cargar las marcas."); }
        finally { setBusy(false); }
    }

    async function save(event: React.FormEvent) {
        event.preventDefault();
        if (!current || busy || full) return;
        setBusy(true); setError("");
        try {
            const response = await fetch("/api/social", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "save-gallery-reference", brandId, galleryImageId: `task:${taskId}:${index}`, reference: options }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "No se pudo guardar la referencia.");
            setSaved(`@${options.name} guardada en ${current.name}.`);
            setOpen(false);
            void mutate(library);
            window.dispatchEvent(new Event("open-higgsfield:social-brands-updated"));
        } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la referencia."); }
        finally { setBusy(false); }
    }

    return <div className="@container mb-5 space-y-3">
        <button type="button" aria-expanded={open} disabled={busy} onClick={() => void start()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 p-3 text-sm text-white hover:bg-white/5">
            <Star size={16} className="text-amber-300" />{open ? "Cancelar" : "Guardar como referencia de marca"}
        </button>
        {open && (brands.length ? <form onSubmit={save}>
            <fieldset disabled={busy} className="min-w-0 space-y-4">
                <label className="block text-xs text-white/70">Sistema de diseño
                    <select required className="mt-2 block w-full rounded-xl border border-white/15 bg-[#101010] p-3 text-sm text-white" value={brandId}
                        onChange={event => choose(brands.find(item => item.id === event.target.value))}>
                        <option value="">Elige una marca</option>
                        {brands.map(brand => <option key={brand.id} value={brand.id}>{brand.name} · {brand.references?.length ?? 0}/{MAX_BRAND_REFERENCES}</option>)}
                    </select>
                </label>
                {current && (full ? <p className="text-xs text-amber-200">La marca ya tiene {MAX_BRAND_REFERENCES} referencias. Quita una en Sistemas de diseño antes de añadir otra.</p> : <>
                    <ReferenceFields value={options} onChange={patch => setOptions(old => ({ ...old, ...patch }))} />
                    <button type="submit" className="w-full rounded-xl bg-white px-3 py-2.5 text-sm font-semibold text-black disabled:opacity-50">{busy ? "Guardando…" : "Guardar referencia"}</button>
                </>)}
            </fieldset>
        </form> : <p className="text-xs text-white/70">Primero crea una marca en Sistemas de diseño.</p>)}
        {saved && <p role="status" className="text-xs text-emerald-300">{saved}</p>}
        {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
    </div>;
}
