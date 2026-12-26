"use client";

/* eslint-disable @next/next/no-img-element -- authenticated generated media previews */
import { UploadedPhotos } from "./UploadedPhotos";
import { Lightbox } from "@/components/tasks/Lightbox";
import { OPEN_UNCENSORED, OPEN_UNCENSORED_LABEL } from "@/lib/media-folder";
import { useCallback, useEffect, useRef, useState } from "react";
import { Folder, FolderPlus, Search, ArrowLeft, Download, Pencil, Image as ImageIcon, Video } from "lucide-react";
import type { CompanyFolder, CompanyLibraryItem, CompanyLibraryPage, LibraryKind } from "@/library/types";

type Catalog = { companies: CompanyFolder[]; items: CompanyLibraryItem[]; page: CompanyLibraryPage; counts: Record<string, number> };
const labels: Record<LibraryKind, string> = { image: "Imagen", video: "Video", carousel: "Carrusel", logo: "Logo", audio: "Audio", workflow: "Workflow" };
const empty: Catalog = { companies: [], items: [], page: { page: 1, pageSize: 15, total: 0, totalPages: 1 }, counts: { all: 0, unassigned: 0 } };

export function CompanyLibrary({ onBack }: { onBack: () => void }) {
    const [photos, setPhotos] = useState(false);
    const [selected, setSelected] = useState<CompanyLibraryItem>();
    const [catalog, setCatalog] = useState<Catalog>(empty);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [folder, setFolder] = useState("all");
    const [kind, setKind] = useState<LibraryKind | "all">("all");
    const [query, setQuery] = useState("");
    const [name, setName] = useState("");
    const [page, setPage] = useState(1);
    const requestId = useRef(0);
    const refresh = useCallback(async () => {
        const current = ++requestId.current;
        try {
            const params = new URLSearchParams({ page: String(page), folder, kind, query });
            const response = await fetch(`/api/library?${params.toString()}`, { cache: "no-store" });
            const data = await response.json() as Catalog & { error?: string };
            if (!response.ok) throw new Error(data.error || "No se pudo cargar la biblioteca.");
            if (current !== requestId.current) return;
            setCatalog(data);
            setError("");
        } catch (cause) { if (current === requestId.current) setError(cause instanceof Error ? cause.message : "No se pudo cargar la biblioteca."); }
        finally { if (current === requestId.current) setLoading(false); }
    }, [folder, kind, page, query]);
    useEffect(() => { void refresh(); }, [refresh]);

    function selectFolder(id: string) {
        if (folder === id) return;
        requestId.current++;
        setLoading(true);
        setCatalog(previous => ({ ...previous, items: [], page: empty.page }));
        setFolder(id);
        setPage(1);
    }

    async function createCompany(event: React.FormEvent) {
        event.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true); setError("");
        try {
            const response = await fetch("/api/companies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create", name: name.trim() }) });
            const data = await response.json() as { company?: CompanyFolder; error?: string };
            if (!response.ok || !data.company) throw new Error(data.error || "No se pudo crear la empresa.");
            setName(""); selectFolder(data.company.id); window.localStorage.setItem("open-higgsfield:selected-company", data.company.id);
            window.dispatchEvent(new Event("open-higgsfield:companies-updated"));
        } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo crear la empresa."); }
        finally { setBusy(false); }
    }
    async function renameCompany(company: CompanyFolder) {
        const nextName = window.prompt("Nuevo nombre de la empresa", company.name)?.trim();
        if (!nextName || nextName === company.name || busy) return;
        setBusy(true); setError("");
        try {
            const response = await fetch("/api/companies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "rename", id: company.id, name: nextName }) });
            const data = await response.json() as { error?: string };
            if (!response.ok) throw new Error(data.error || "No se pudo renombrar la empresa.");
            await refresh(); window.dispatchEvent(new Event("open-higgsfield:companies-updated"));
        } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo renombrar la empresa."); }
        finally { setBusy(false); }
    }
    return <main className="min-h-screen bg-black px-4 pb-20 pt-20 text-white sm:px-8">
        <div className="mx-auto max-w-7xl">
            <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white"><ArrowLeft size={16} /> Volver al estudio</button>
            <nav aria-label="Secciones de biblioteca" className="mb-6 flex gap-1 rounded-xl border border-white/10 bg-white/[.03] p-1 sm:w-fit">
                {["Generaciones", "Fotos subidas"].map((label, i) => <button key={label} type="button" aria-pressed={photos === (i === 1)}
                    onClick={() => setPhotos(i === 1)} className="min-h-10 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-semibold text-white/65 aria-pressed:bg-brand/15 aria-pressed:text-brand">{label}</button>)}
            </nav>
            {photos ? <UploadedPhotos /> : <>
            <header className="mb-8 flex flex-wrap items-end justify-between gap-5"><div><div className="mb-2 flex items-center gap-3 text-brand"><Folder size={25} /><span className="text-xs font-bold uppercase tracking-[.18em]">Biblioteca</span></div><h1 className="text-3xl font-semibold">Carpetas por empresa</h1><p className="mt-2 text-sm text-white/50">Busca y organiza imágenes, videos, carruseles, logos, audios y workflows anteriores.</p></div><form onSubmit={createCompany} className="flex w-full gap-2 sm:w-auto"><input aria-label="Nombre de la nueva empresa" value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Nombre de la empresa" className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#161616] px-3 py-2 text-sm outline-none focus:border-brand" /><button type="submit" disabled={!name.trim() || busy} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><FolderPlus size={16} /> Crear carpeta</button></form></header>
            {error && <p role="alert" className="mb-5 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">{error}</p>}
            <nav aria-label="Carpetas de empresas" className="mb-7 flex gap-2 overflow-x-auto pb-2">{[{ id: "all", name: "Todas" }, { id: OPEN_UNCENSORED, name: OPEN_UNCENSORED_LABEL }, ...catalog.companies.map(item => ({ id: item.id, name: item.name })), { id: "unassigned", name: "Sin empresa" }].map(entry => <div key={entry.id} className={`flex shrink-0 items-center rounded-xl border ${folder === entry.id ? "border-brand/65 bg-brand/15" : "border-white/10 bg-[#111]"}`}><button type="button" disabled={busy} aria-pressed={folder === entry.id} onClick={() => selectFolder(entry.id)} className="inline-flex items-center gap-2 px-3 py-2 text-sm"><Folder size={15} className="text-brand" />{entry.name}<span className="text-xs text-white/45">{catalog.counts[entry.id] ?? 0}</span></button>{catalog.companies.some(item => item.id === entry.id) && <button type="button" aria-label={`Renombrar ${entry.name}`} title="Renombrar" onClick={() => void renameCompany(catalog.companies.find(item => item.id === entry.id)!)} className="pr-3 text-white/45 hover:text-white"><Pencil size={13} /></button>}</div>)}</nav>
            <div className="mb-5 flex flex-wrap gap-3"><label className="flex min-w-56 flex-1 items-center gap-2 rounded-xl border border-white/15 bg-[#111] px-3"><Search size={16} className="text-white/45" /><input aria-label="Buscar generaciones" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="Buscar por descripción, modelo o ID…" className="w-full bg-transparent py-3 text-sm outline-none placeholder:text-white/35" /></label><select aria-label="Filtrar por tipo" value={kind} onChange={event => { setKind(event.target.value as LibraryKind | "all"); setPage(1); }} className="rounded-xl border border-white/15 bg-[#111] px-3 py-2 text-sm"><option value="all">Todos los tipos</option>{(Object.keys(labels) as LibraryKind[]).map(key => <option key={key} value={key}>{labels[key]}</option>)}</select></div>
            <p className="mb-4 text-xs text-white/45">{catalog.page.total} resultado{catalog.page.total === 1 ? "" : "s"}{busy ? " · Guardando…" : ""}</p>
            {loading ? <p className="py-20 text-center text-sm text-white/50">Cargando generaciones…</p> : catalog.items.length === 0 ? <p className="rounded-2xl border border-dashed border-white/15 p-12 text-center text-sm text-white/50">No hay generaciones con estos filtros.</p> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{catalog.items.map((item, index) => {
                const isVideo = item.kind === "video" || item.videoPreview;
                const mediaLabel = isVideo ? "Video" : item.kind === "image" ? "Imagen" : labels[item.kind];
                const MediaIcon = isVideo ? Video : ImageIcon;
                return <article key={`${item.kind}:${item.id}:${index}`} className="overflow-hidden rounded-2xl border border-white/10 bg-[#111]">
                    <div className="relative grid aspect-[4/3] place-items-center overflow-hidden bg-[#080808]">
                        {isVideo && item.preview ? <video src={item.preview} muted playsInline preload="metadata" aria-label={item.title} className="h-full w-full object-contain" /> : item.preview ? <img loading="lazy" decoding="async" src={item.preview} alt={item.title} className="h-full w-full object-contain" /> : <Folder size={34} className="text-white/20" />}
                        {item.kind === "image" && item.preview && <button type="button" aria-label="Ver detalles de la imagen" onClick={() => setSelected(item)}
                            className="absolute inset-0 cursor-zoom-in rounded-xl hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" />}
                        <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm"><MediaIcon size={13} />{mediaLabel}</span>
                    </div>
                    <div className="space-y-3 p-4">
                        <p className="line-clamp-3 min-h-[3.75rem] text-sm leading-5 text-white/85">{item.title}</p>
                        {item.href && <a href={item.href} download target="_blank" rel="noreferrer" aria-label={`Descargar ${mediaLabel.toLowerCase()}`} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-white/75 transition hover:border-white/35 hover:text-white"><Download size={14} />Descargar</a>}
                    </div>
                </article>;
            })}</div>}
            {catalog.page.totalPages > 1 && <nav aria-label="Paginación de archivos" className="mt-8 flex items-center justify-center gap-3"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage(current => current - 1)} className="rounded-xl border border-white/20 px-4 py-2 text-sm text-white disabled:opacity-40">Anterior</button><span className="text-xs text-white/55">Página {catalog.page.page} de {catalog.page.totalPages} · 15 por página</span><button type="button" disabled={page >= catalog.page.totalPages || loading} onClick={() => setPage(current => current + 1)} className="rounded-xl border border-white/20 px-4 py-2 text-sm text-white disabled:opacity-40">Siguiente</button></nav>}
            {selected?.preview && <Lightbox images={[`/api/download/${encodeURIComponent(selected.id)}?index=${selected.imageIndex ?? 0}`]} index={0} sourceTaskId={selected.id}
                sourceIndex={selected.imageIndex} prompt={selected.title} modelId={selected.detail}
                onClose={() => setSelected(undefined)} onNext={() => {}} onPrev={() => {}} />}
            </>}
        </div>
    </main>;
}
