"use client";
/* eslint-disable @next/next/no-img-element -- private previews use authenticated media URLs */

import { PhotoOriginFilter, photoStats } from "./PhotoOrigin";
import { OPEN_UNCENSORED } from "@/lib/media-folder";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Check, ChevronLeft, ChevronRight, ImageOff, Images, Loader2, Music2, RefreshCw, Search } from "lucide-react";
import { MediaFolderButton } from "@/components/ui/MediaFolderButton";
import type { GalleryResource, GalleryResourceKind } from "@/app/api/gallery/resources/route";

const pageSize = 12;

export async function loadResources(url: string): Promise<{ resources: GalleryResource[]; total: number }> {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo cargar la galería.");
    return response.json();
}

export function thumbnailUrl(url: string) {
    return `${url}${url.includes("?") ? "&" : "?"}preview=thumb`;
}

function GalleryTile({ resource }: { resource: GalleryResource }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <span className="flex h-full flex-col items-center justify-center gap-1 text-[11px] text-white/55"><ImageOff size={18} />Sin vista previa</span>;
    if (resource.kind === "image") return <img src={thumbnailUrl(resource.url)} alt="" loading="lazy" decoding="async"
        onError={() => setFailed(true)} className="h-full w-full object-cover transition group-hover:scale-105" />;
    if (resource.kind === "video") return <video src={resource.url} muted preload="metadata" onError={() => setFailed(true)} className="h-full w-full object-cover" />;
    return <span className="flex h-full flex-col items-center justify-center gap-2 p-2 text-white/75"><Music2 size={22} /><span className="w-full truncate text-xs">{resource.title}</span></span>;
}

interface GalleryResourcePickerProps {
    kind: GalleryResourceKind;
    onPick: (resource: GalleryResource) => void;
    disabled: boolean;
    selected: string[];
}

export function GalleryResourcePicker({ kind, onPick, disabled, selected }: GalleryResourcePickerProps) {
    const [photos, setPhotos] = useState(false);
    const [origin, setOrigin] = useState("");
    const [special, setSpecial] = useState(false);
    const [input, setInput] = useState("");
    const [query, setQuery] = useState("");
    const [offset, setOffset] = useState(0);
    const params = new URLSearchParams({ kind, q: query, limit: String(pageSize), offset: String(offset) });
    if (photos && kind === "image") params.set("source", "uploads");
    if (photos && kind === "image" && origin) params.set("origin", origin);
    if (special) params.set("folder", OPEN_UNCENSORED);
    const { data, isLoading, error, mutate } = useSWR(`/api/gallery/resources?${params}`, loadResources, {
        revalidateOnFocus: false, shouldRetryOnError: false,
    });

    useEffect(() => {
        if (input.trim() === query) return;
        const timer = window.setTimeout(() => { setOffset(0); setQuery(input.trim()); }, 250);
        return () => window.clearTimeout(timer);
    }, [input, query]);

    useEffect(() => {
        const refresh = () => void mutate();
        window.addEventListener("open-higgsfield:gallery-updated", refresh);
        return () => window.removeEventListener("open-higgsfield:gallery-updated", refresh);
    }, [mutate]);

    const total = data?.total ?? 0;
    const navButton = "grid size-8 place-items-center rounded-lg border border-white/10 hover:bg-white/10 disabled:opacity-30";
    return (
        <section aria-label="Galería" className="min-w-0 flex-1 p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 font-semibold"><Images size={17} className="text-white/65" />Galería</h3>
                <label className="flex min-w-0 max-w-52 items-center gap-2 rounded-xl border border-white/10 bg-black/25 px-3 focus-within:border-white/40">
                    <Search size={15} className="shrink-0 text-white/45" />
                    <input type="search" maxLength={160} value={input} onChange={event => setInput(event.target.value)} aria-label="Buscar en galería"
                        placeholder="Buscar…" className="min-w-0 bg-transparent py-2 text-xs outline-none placeholder:text-white/45" />
                </label>
            </div>
            <div className="mb-3 flex flex-wrap gap-2">
                {kind === "image" && <button type="button" aria-pressed={photos} onClick={() => { setPhotos(!photos); setOffset(0); }}
                    className="min-h-10 rounded-xl border border-white/10 px-3 text-xs font-semibold text-white/75 aria-pressed:border-brand/50 aria-pressed:bg-brand/10 aria-pressed:text-brand">Fotos subidas</button>}
                {kind === "image" && photos && <PhotoOriginFilter value={origin} onChange={value => { setOrigin(value); setOffset(0); }} />}
                <MediaFolderButton open={special} onChange={open => { setSpecial(open); setOffset(0); }} /></div>
            {isLoading ? <div role="status" className="grid min-h-44 place-items-center text-white/50"><Loader2 size={22} className="animate-spin" /><span className="sr-only">Cargando galería</span></div>
                : error ? <button type="button" onClick={() => void mutate()} className="flex min-h-44 w-full items-center justify-center gap-2 text-xs text-amber-200"><RefreshCw size={15} />No se pudo cargar. Reintentar</button>
                : !data?.resources.length ? <p className="grid min-h-44 place-items-center text-center text-sm text-white/50">{query || (photos && origin) ? "Sin resultados para esta búsqueda." : "Todavía no hay archivos de este tipo."}</p>
                : <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {data.resources.map(resource => {
                        const picked = selected.includes(resource.url);
                        const label = photos && resource.uses !== undefined ? resource.title + " · " + photoStats(resource) : resource.title;
                        return <button key={resource.id} type="button" title={label} aria-label={label} disabled={disabled || picked}
                            onClick={() => onPick(resource)}
                            className={`group relative aspect-square w-full overflow-hidden rounded-xl bg-white/5 outline-offset-2 hover:ring-2 hover:ring-white/60 focus-visible:outline-2 focus-visible:outline-white ${picked ? "ring-2 ring-brand" : ""}`}>
                            <GalleryTile resource={resource} />
                            {photos && resource.uses !== undefined && <span className="absolute right-1 top-1 rounded-md bg-black/80 px-1.5 py-1 text-[11px] text-white">
                                {resource.uses} {resource.uses === 1 ? "uso" : "usos"}
                            </span>}
                            {picked && <span className="absolute bottom-2 left-2 rounded-full bg-primary p-1 text-white"><Check size={14} /><span className="sr-only">Adjuntada</span></span>}
                        </button>;
                    })}
                </div>}
            {total > 0 && <div className="mt-3 flex items-center justify-between text-xs text-white/60">
                <span aria-live="polite">{offset + 1}–{Math.min(offset + pageSize, total)} de {total}</span>
                {total > pageSize && <div className="flex gap-2">
                    <button type="button" className={navButton} aria-label="Página anterior" disabled={!offset || disabled} onClick={() => setOffset(offset - pageSize)}><ChevronLeft size={15} /></button>
                    <button type="button" className={navButton} aria-label="Página siguiente" disabled={offset + pageSize >= total || disabled} onClick={() => setOffset(offset + pageSize)}><ChevronRight size={15} /></button>
                </div>}
            </div>}
        </section>
    );
}
