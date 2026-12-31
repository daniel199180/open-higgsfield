"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Accessibility, Check, Loader2, Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { poseAngles, poseCategories, poseImageUrl, poseStyles, type Pose, type PoseSelection, type SelectedPose } from "@/poses/types";

async function loadPoses(url: string): Promise<{ poses: Pose[] }> {
    const response = await fetch(url);
    if (!response.ok) throw new Error("No se pudieron cargar las poses.");
    return response.json();
}
const searchable = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function PoseSelector({ selected, onSelect, disabled, supportsReferences }: {
    selected: SelectedPose | null;
    onSelect: (pose: SelectedPose | null) => void;
    disabled?: boolean;
    supportsReferences: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState("");
    const [style, setStyle] = useState<PoseSelection["style"]>("maniqui-3d");
    const [angle, setAngle] = useState<PoseSelection["angle"]>("frontal");
    const [preview, setPreview] = useState<Pose | null>(null);
    const [limit, setLimit] = useState(48);
    const { data, error, isLoading, mutate } = useSWR(open ? "/api/poses" : null, loadPoses, { revalidateOnFocus: false, shouldRetryOnError: false });
    const filtered = useMemo(() => {
        const words = searchable(search).trim().split(/\s+/).filter(Boolean);
        return (data?.poses ?? []).filter(pose => (!category || pose.category === category) &&
            words.every(word => searchable(`${pose.name} ${poseCategories[pose.category]} ${pose.description} ${pose.tags.join(" ")}`).includes(word)));
    }, [data, category, search]);
    const selectClass = "min-w-0 rounded-lg border border-white/15 bg-[#181818] px-3 py-2 text-xs text-white focus-visible:outline-2 focus-visible:outline-brand";

    function show() {
        setPreview(selected?.pose ?? null);
        setStyle(selected?.style ?? "maniqui-3d");
        setAngle(selected?.angle ?? "frontal");
        setOpen(true);
    }

    return <>
        <div className="flex max-w-full items-center gap-1">
            <button type="button" disabled={disabled} onClick={show} aria-label={selected ? `Cambiar pose: ${selected.pose.name}` : "Seleccionar pose"}
                className={`flex min-w-0 items-center gap-1.5 rounded-full border px-3 py-2 text-xs transition-colors disabled:opacity-50 ${selected ? "border-brand/40 bg-brand/10 text-brand" : "border-white/10 text-white/75 hover:bg-white/5"}`}>
                <Accessibility className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-44 truncate">{selected ? selected.pose.name : "Poses"}</span>
                {selected && <span className="hidden text-[10px] opacity-70 sm:inline">{poseAngles[selected.angle]}</span>}
            </button>
            {selected && <button type="button" disabled={disabled} aria-label="Quitar pose" onClick={() => onSelect(null)} className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white"><X size={14} /></button>}
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="flex h-[min(88dvh,850px)] max-w-[calc(100%-1rem)] flex-col gap-3 overflow-hidden border border-white/10 bg-[#111] p-4 text-white sm:max-w-5xl" overlayClassName="bg-black/70">
                <div className="shrink-0 pr-8">
                    <DialogTitle className="text-lg font-semibold">Elige una pose</DialogTitle>
                    <DialogDescription className="mt-1 text-xs text-white/55">La imagen y su descripción acompañarán tu prompt. El personaje conserva su identidad.</DialogDescription>
                </div>
                <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-[1fr_200px]">
                    <label className="col-span-2 flex min-w-0 items-center gap-2 rounded-lg border border-white/15 bg-[#181818] px-3 sm:col-span-1">
                        <Search size={15} className="shrink-0 text-white/40" />
                        <input aria-label="Buscar poses" value={search} onChange={event => { setSearch(event.target.value); setLimit(48); }} placeholder="Buscar: sentado, caminar, manos…" className="w-full min-w-0 bg-transparent py-2 text-sm outline-none" />
                    </label>
                    <select aria-label="Categoría de poses" value={category} onChange={event => { setCategory(event.target.value); setLimit(48); }} className={`${selectClass} col-span-2 sm:col-span-1`}>
                        <option value="">Todas las categorías</option>
                        {Object.entries(poseCategories).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                    </select>
                    <select aria-label="Estilo de la pose" value={style} onChange={event => setStyle(event.target.value as PoseSelection["style"])} className={selectClass}>
                        {Object.entries(poseStyles).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                    </select>
                    <select aria-label="Ángulo de la pose" value={angle} onChange={event => setAngle(event.target.value as PoseSelection["angle"])} className={selectClass}>
                        {Object.entries(poseAngles).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                    </select>
                </div>
                {!supportsReferences && <p role="status" className="shrink-0 rounded-lg bg-amber-400/10 p-2 text-xs text-amber-200">Para usar una pose, selecciona un modelo que admita imágenes de referencia.</p>}
                <div className="flex min-h-0 flex-1 gap-4">
                    <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain pr-1">
                        {isLoading ? <p role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-white/60"><Loader2 size={18} className="animate-spin" /> Cargando poses…</p> : error ? <div role="alert" className="py-10 text-center text-sm"><p>No se pudieron cargar las poses.</p><button type="button" onClick={() => void mutate()} className="mt-3 underline">Volver a intentar</button></div> : <>
                            <p className="mb-2 text-xs text-white/45" aria-live="polite">{filtered.length} poses{data ? ` de ${data.poses.length}` : ""}</p>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                                {filtered.slice(0, limit).map(pose => <button type="button" key={pose.id} aria-label={`Ver pose: ${pose.name}`} aria-pressed={preview?.id === pose.id} onClick={() => setPreview(pose)}
                                    className={`relative overflow-hidden rounded-xl border text-left focus-visible:outline-2 focus-visible:outline-brand ${preview?.id === pose.id ? "border-brand ring-1 ring-brand" : "border-white/10 hover:border-white/40"}`}>
                                    {/* eslint-disable-next-line @next/next/no-img-element -- small original WebP reference, lazy loaded */}
                                    <img src={poseImageUrl(pose, { style, angle })} alt={pose.name} width={900} height={1200} loading="lazy" className="aspect-[3/4] w-full bg-white object-contain" />
                                    {preview?.id === pose.id && <span className="absolute right-2 top-2 rounded-full bg-brand p-1 text-black"><Check size={14} /></span>}
                                    <span className="block px-2 pt-2 text-[10px] text-white/45">{poseCategories[pose.category]}</span>
                                    <span className="block px-2 pb-2 text-xs leading-snug">{pose.name}</span>
                                </button>)}
                            </div>
                            {!filtered.length && <p className="py-12 text-center text-sm text-white/55">No hay poses con esos filtros.</p>}
                            {filtered.length > limit && <button type="button" onClick={() => setLimit(value => value + 48)} className="mt-4 w-full rounded-lg border border-white/15 py-2 text-xs hover:bg-white/5">Mostrar más ({filtered.length - limit} restantes)</button>}
                        </>}
                    </div>
                    <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-white/10 pl-4 md:block">
                        {preview ? <>
                            {/* eslint-disable-next-line @next/next/no-img-element -- original pose preview */}
                            <img src={poseImageUrl(preview, { style, angle })} alt={`${preview.name}, ${poseAngles[angle]}`} className="max-h-72 w-full rounded-xl bg-white object-contain" />
                            <h3 className="mt-3 text-sm font-semibold">{preview.name}</h3>
                            <p className="mt-1 text-xs text-white/45">{poseStyles[style]} · {poseAngles[angle]}</p>
                            <p className="mt-3 text-xs leading-relaxed text-white/65">{preview.description}</p>
                            {style === "mapa-profundidad" && <p className="mt-3 text-xs text-white/45">Se envía como referencia visual. La precisión depende del modelo elegido.</p>}
                        </> : <p className="pt-10 text-center text-xs text-white/40">Selecciona una pose para ver su imagen y descripción.</p>}
                    </aside>
                </div>
                <div className="shrink-0 border-t border-white/10 pt-3">
                    {preview && <p className="mb-2 truncate text-xs text-white/70 md:hidden">{preview.name} · {poseStyles[style]} · {poseAngles[angle]}</p>}
                    <div className="flex items-center justify-between gap-3">
                        <button type="button" onClick={() => { onSelect(null); setOpen(false); }} className="shrink-0 rounded-lg px-3 py-2 text-xs text-white/65 hover:bg-white/5">Sin pose</button>
                        <span className="hidden text-[10px] text-white/35 sm:block">Referencias de WaveSpeed AI</span>
                        <button type="button" disabled={!preview || !supportsReferences || disabled} onClick={() => { if (preview) { onSelect({ id: preview.id, style, angle, pose: preview }); setOpen(false); } }} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-[#005e79] disabled:cursor-not-allowed disabled:opacity-40">Usar esta pose</button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    </>;
}
