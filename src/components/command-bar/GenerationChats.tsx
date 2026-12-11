"use client";

import { useState } from "react";
import useSWR from "swr";
import type { ChatSummary, ChatTurn } from "@/lib/generation-chats";
import type { MediaType } from "@/types";

export interface ChatReference { turn: ChatTurn; index: number }
export type ChatView = "compose" | "chats" | "legacy" | "conversation";
const button = "rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/85 hover:bg-white/10 disabled:opacity-40";

export async function chatCommand(body: object) {
    const res = await fetch("/api/generation-chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error("No se pudo guardar el chat. Intenta de nuevo.");
}

async function read<T>(url: string): Promise<T> {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("No se pudo cargar el historial.");
    return res.json();
}

interface Props {
    view: ChatView; id: string; setView: (v: ChatView) => void;
    onOpen: (c: ChatSummary) => void; onTitle: (title: string) => void;
    onSeed: (t: ChatTurn) => Promise<void>; onReuse: (t: ChatTurn) => void;
    onReference: (r: ChatReference, mode: MediaType) => void;
}

export function GenerationChats({ view, id, setView, onOpen, onTitle, onSeed, onReuse, onReference }: Props) {
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [renaming, setRenaming] = useState(false);
    const [title, setTitle] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const detail = view === "conversation";
    const legacy = view === "legacy";
    const params = new URLSearchParams({ q: search, page: String(page), legacy: legacy ? "1" : "0" });
    const list = useSWR(detail ? null : "/api/generation-chats?" + params, read<{ items: (ChatSummary | ChatTurn)[]; page: number; pages: number }>, { dedupingInterval: 0 });
    const thread = useSWR(detail && id ? "/api/generation-chats?id=" + id : null, read<{ chat: ChatSummary; turns: ChatTurn[] }>, {
        dedupingInterval: 0, refreshInterval: data => data?.turns.some(t => !["COMPLETED", "FAILED", "CANCELLED", "ERROR"].includes(t.status)) ? 3500 : 0,
    });
    async function save(fn: () => Promise<void>) {
        setBusy(true); setError("");
        try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); }
        finally { setBusy(false); }
    }
    const source = detail ? thread : list;
    const turns = detail ? thread.data?.turns : legacy ? list.data?.items as ChatTurn[] | undefined : undefined;
    return <section aria-label={detail ? "Conversación" : "Historial de chats"} className="min-h-0 flex-1 space-y-3 overflow-auto px-4 py-3 text-sm">
        {detail ? <>
            <button className={button} onClick={() => setView("chats")}>Volver a chats</button>
            {thread.data && <div className="flex flex-wrap items-center gap-2">{renaming ?
                <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void save(async () => {
                    await chatCommand({ action: "rename", id, title: title.trim() }); onTitle(title.trim()); setRenaming(false); await thread.mutate();
                }); }}>
                    <input autoFocus aria-label="Nombre del chat" maxLength={80} className="min-w-0 rounded bg-white/10 px-2" value={title} onChange={e => setTitle(e.target.value)} />
                    <button disabled={busy || !title.trim()} className={button}>Guardar</button><button type="button" className={button} onClick={() => setRenaming(false)}>Cancelar</button>
                </form> : <><h3 className="break-words font-semibold">{thread.data.chat.title}</h3><button className={button} onClick={() => { setTitle(thread.data!.chat.title); setRenaming(true); }}>Renombrar</button></>}</div>}
        </> : <>
            <div className="flex flex-wrap gap-2">{(["chats","legacy"] as const).map(v => <button className={button + " aria-pressed:bg-white/15"} aria-pressed={view === v} key={v} onClick={() => { setPage(1); setView(v); }}>{v === "chats" ? "Chats" : "Generaciones anteriores"}</button>)}</div>
            <input type="search" aria-label="Buscar en el historial" placeholder={legacy ? "Buscar un prompt…" : "Buscar por título o prompt…"} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2" />
        </>}
        {error && <p role="alert">{error}</p>}
        {source.error ? <p role="alert">No se pudo cargar el historial. <button className={button} onClick={() => void source.mutate()}>Reintentar</button></p> : !source.data ? <p role="status">Cargando…</p> : <>
            {!detail && !list.data?.items.length && <p className="text-white/55">{search ? "Sin coincidencias." : legacy ? "No hay generaciones anteriores." : "Aún no hay chats."}</p>}
            {!detail && !legacy && (list.data?.items as ChatSummary[])?.map(chat => <button key={chat.id} onClick={() => onOpen(chat)} className="block w-full rounded-lg border border-white/10 px-3 py-2 text-left hover:bg-white/5">
                <span className="block break-words font-medium">{chat.title}</span><small className="text-white/55">{chat.count} generaciones · {new Date(chat.updatedAt).toLocaleDateString("es")}</small>
            </button>)}
            {detail && !turns?.length && <p className="text-white/55">Escribe el primer prompt de este chat.</p>}
            {turns?.map(turn => <article key={turn.id} className="space-y-2 rounded-xl border border-white/10 p-3">
                <div className="flex justify-between gap-2 text-xs text-white/55"><span>{turn.mediaType === "image" ? "Imagen" : "Video"}</span><time dateTime={turn.createdAt}>{new Date(turn.createdAt).toLocaleString("es")}</time></div>
                <p className="max-h-44 overflow-auto whitespace-pre-wrap break-words">{turn.prompt || "Generación sin texto"}</p>
                {turn.reference && turns.some(t => t.results.some((url, i) => url && t.id + "#" + i === turn.reference)) && <button className="text-xs text-white/65 underline" onClick={() => document.getElementById("chat-result-" + turn.reference)?.scrollIntoView({ block: "center" })}>Ver resultado de referencia</button>}
                {turn.results.map((url, index) => url && <div key={index} id={`chat-result-${turn.id}#${index}`} className="space-y-2">
                    {turn.mediaType === "image" ? /* eslint-disable-next-line @next/next/no-img-element */
                        <img loading="lazy" className="max-h-48 rounded-lg object-contain" src={url} alt={`Resultado ${index+1}`} /> : <video className="max-h-48 rounded-lg" controls preload="metadata" src={url} />}
                    {detail && <div className="flex flex-wrap gap-2">{turn.mediaType === "image" && <button className={button} onClick={() => onReference({ turn, index }, "image")}>Continuar en imagen</button>}
                        <button className={button} onClick={() => onReference({ turn, index }, "video")}>Continuar en video</button></div>}
                </div>)}
                {!turn.results.some(Boolean) && <p className="text-xs text-white/55">{{FAILED:"Generación fallida",ERROR:"Error de generación",CANCELLED:"Cancelada",COMPLETED:"Resultado no disponible"}[turn.status] ?? "En proceso"}</p>}
                {legacy ? <button disabled={busy} className={button} onClick={() => void save(() => onSeed(turn))}>Iniciar chat con esta generación</button> :
                    turn.prompt && <button className={button} onClick={() => onReuse(turn)}>Reutilizar texto</button>}
            </article>)}
            {detail && <button className={button} onClick={() => setView("compose")}>Escribir en este chat</button>}
            {!detail && list.data && list.data.pages > 1 && <nav className="flex items-center justify-between"><button className={button} disabled={list.data.page===1} onClick={() => setPage(list.data!.page-1)}>Anterior</button>{list.data.page} / {list.data.pages}<button className={button} disabled={list.data.page===list.data.pages} onClick={() => setPage(list.data!.page+1)}>Siguiente</button></nav>}
        </>}
    </section>;
}
