"use client";

import { useState } from "react";
import { Loader2, Search, Upload } from "lucide-react";
import useSWR from "swr";
import { PhotoOriginFilter, photoStats } from "./PhotoOrigin";
import { OPEN_UNCENSORED } from "@/lib/media-folder";
import { MediaFolderButton } from "@/components/ui/MediaFolderButton";
import { PhotoPreview } from "@/components/tasks/ImageDetailsPanel";
import { loadResources } from "./GalleryResourcePicker";

const pageSize = 16;
const button = "rounded-xl border border-white/15 px-4 py-2 text-sm disabled:opacity-40 hover:bg-white/5";

export function UploadedPhotos() {
    const [origin, setOrigin] = useState("");
    const [special, setSpecial] = useState(false);
    const [offset, setOffset] = useState(0);
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");
    const params = new URLSearchParams({ kind: "image", source: "uploads", q: query, limit: String(pageSize), offset: String(offset) });
    if (origin) params.set("origin", origin);
    if (special) params.set("folder", OPEN_UNCENSORED);
    const { data, error, isLoading, mutate } = useSWR(`/api/gallery/resources?${params}`, loadResources, { shouldRetryOnError: false });

    async function upload(file: File) {
        setBusy(true);
        setNotice("");
        try {
            const response = await fetch("/api/gallery/images", { method: "POST", headers: { "Content-Type": file.type }, body: file });
            if (!response.ok) throw new Error();
            setOffset(0);
            setQuery("");
            setSpecial(false);
            setOrigin("");
            setNotice("Foto guardada en la biblioteca.");
            window.dispatchEvent(new Event("open-higgsfield:gallery-updated"));
            void mutate();
        } catch { setNotice("No se pudo subir la foto. Usa PNG, JPEG, WebP o AVIF de hasta 20 MB."); }
        finally { setBusy(false); }
    }

    return <section aria-label="Fotos subidas">
        <p className="mb-4 text-sm text-white/65">Cada tarea cuenta como un uso. Las referencias de personajes y sistemas de diseño se marcan como automáticas. Puedes reutilizarlas desde Adjuntar → Galería → Fotos subidas.</p>
        <div className="mb-5 flex flex-wrap items-center gap-3">
            <label className="flex min-w-44 basis-full sm:flex-1 items-center gap-2 rounded-xl border border-white/15 bg-[#111] px-3">
                <Search size={16} className="text-white/45" />
                <input aria-label="Buscar fotos subidas" type="search" maxLength={160} value={query} onChange={e => { setQuery(e.target.value); setOffset(0); }}
                    placeholder="Buscar por prompt…" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none" />
            </label>
            <PhotoOriginFilter value={origin} onChange={value => { setOrigin(value); setOffset(0); }} />
            <MediaFolderButton open={special} onChange={open => { setSpecial(open); setOffset(0); setNotice(""); }} />
            {!special && <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold focus-within:ring-2">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} Subir foto
                <input className="sr-only" type="file" disabled={busy} accept="image/png,image/jpeg,image/webp,image/avif"
                    onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} />
            </label>}
        </div>
        {notice && <p role="status" className="mb-4 text-sm">{notice}</p>}
        {error ? <button className={button} onClick={() => void mutate()}>No se pudo cargar. Reintentar</button>
            : isLoading ? <p role="status">Cargando fotos…</p>
            : !data?.total ? <p className="py-12 text-center text-sm text-white/60">{query || origin ? "No hay coincidencias." : "Todavía no hay fotos en esta carpeta."}</p>
            : <>
                <p className="mb-4 text-xs text-white/55">{offset + 1}–{offset + data.resources.length} de {data.total}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {data.resources.map(item => <article key={item.id} className="overflow-hidden rounded-xl border border-white/10 bg-[#111]">
                        <div className="grid aspect-square"><PhotoPreview url={item.url} title={item.title} size="gallery" /></div>
                        <div className="p-3"><h2 className="truncate text-sm">{item.title}</h2>
                            <p className="my-1 text-xs text-brand">{photoStats(item)}</p>
                            {(item.copies ?? 0) > 1 && <p className="text-xs text-white/60">{item.copies} archivos agrupados</p>}
                            <time className="text-xs text-white/55">{new Date(item.createdAt).toLocaleDateString("es")}</time></div>
                    </article>)}
                </div>
                {data.total > pageSize && <nav className="mt-6 flex justify-center gap-3" aria-label="Paginación de fotos">
                    <button className={button} disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Anterior</button>
                    <button className={button} disabled={offset + pageSize >= data.total} onClick={() => setOffset(offset + pageSize)}>Siguiente</button>
                </nav>}
            </>}
    </section>;
}
