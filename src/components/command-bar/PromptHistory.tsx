"use client";

import { useState } from "react";
import useSWR from "swr";
import { Search } from "lucide-react";
import type { PromptHistoryEntry } from "@/lib/prompt-history";

type Page = { entries: PromptHistoryEntry[]; page: number; pages: number };
const filters = [["", "Todos"], ["image", "Imágenes"], ["video", "Videos"]] as const;

async function fetchPage(url: string): Promise<Page> {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo cargar el historial.");
    return response.json();
}

export function PromptHistory({ onReuse, disabled }: { onReuse: (entry: PromptHistoryEntry) => void; disabled: boolean }) {
    const [filter, setFilter] = useState("");
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);
    const params = new URLSearchParams({ type: filter, q: query.trim(), page: String(page) });
    const { data, error, mutate } = useSWR(`/api/prompts/history?${params}`, fetchPage, { dedupingInterval: 0 });

    return <section aria-label="Historial de prompts" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 text-sm">
        <label className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 focus-within:border-white/40">
            <Search size={15} className="shrink-0 text-white/50" />
            <input type="search" aria-label="Buscar en el historial" placeholder="Buscar un prompt…" value={query}
                onChange={event => { setQuery(event.target.value); setPage(1); }}
                className="min-w-0 flex-1 bg-transparent py-2.5 outline-none" />
        </label>
        <div role="group" aria-label="Tipo de prompt" className="flex flex-wrap gap-1">
            {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value}
                onClick={() => { setFilter(value); setPage(1); }}
                className="rounded-lg px-3 py-1.5 text-xs text-white/65 aria-pressed:bg-white/10 aria-pressed:text-white">{label}</button>)}
        </div>
        {error ? <div role="alert">No se pudo cargar el historial. <button type="button" className="underline" onClick={() => void mutate()}>Reintentar</button></div>
            : !data ? <p role="status" className="text-white/50">Cargando prompts…</p>
            : !data.entries.length ? <p role="status" className="text-white/50">{query.trim() ? "No se encontraron coincidencias." : "Todavía no hay prompts en este historial."}</p>
            : <>
                <ul className="divide-y divide-white/10">{data.entries.map(entry => <li key={entry.id} className="py-3">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs text-white/55">
                        <span>{entry.mediaType === "image" ? "Imagen" : "Video"}</span>
                        <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString("es", { dateStyle: "short", timeStyle: "short" })}</time>
                    </div>
                    <p className="max-h-36 overflow-auto whitespace-pre-wrap break-words text-white/85">{entry.prompt}</p>
                    <button type="button" disabled={disabled} onClick={() => onReuse(entry)}
                        className="mt-2 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/10 disabled:opacity-50">Usar prompt</button>
                </li>)}</ul>
                {data.pages > 1 && <nav aria-label="Páginas del historial" className="flex items-center justify-between gap-2 text-xs">
                    <button type="button" disabled={data.page === 1} onClick={() => setPage(data.page - 1)} className="p-2 disabled:opacity-35">Anterior</button>
                    <span>{data.page} / {data.pages}</span>
                    <button type="button" disabled={data.page === data.pages} onClick={() => setPage(data.page + 1)} className="p-2 disabled:opacity-35">Siguiente</button>
                </nav>}
            </>}
    </section>;
}
