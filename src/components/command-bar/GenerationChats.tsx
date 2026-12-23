"use client";

import { OPEN_UNCENSORED } from "@/lib/media-folder";
import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { MediaFolderButton } from "@/components/ui/MediaFolderButton";
import { Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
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
    onDeleted: (id: string | null) => void;
    onSeed: (t: ChatTurn) => Promise<void>; onReuse: (t: ChatTurn) => void;
    onReference: (r: ChatReference, mode: MediaType) => void;
}

export function GenerationChats(props: Props) {
    const [special, setSpecial] = useState(false);
    return <ChatFolder key={props.view + props.id} {...props} special={special} setSpecial={setSpecial} />;
}

function ChatFolder({ view, id, setView, onOpen, onTitle, onDeleted, onSeed, onReuse, onReference, special, setSpecial }:
    Props & { special: boolean; setSpecial: (open: boolean) => void }) {
    const { mutate } = useSWRConfig();
    const [deletion, setDeletion] = useState<ChatSummary | "all" | null>(null);
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [renaming, setRenaming] = useState(false);
    const [title, setTitle] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const detail = view === "conversation";
    const legacy = view === "legacy";
    const params = new URLSearchParams({ q: search, page: String(page), legacy: legacy ? "1" : "0" });
    if (special) params.set("folder", OPEN_UNCENSORED);
    const list = useSWR(detail ? null : "/api/generation-chats?" + params, read<{ items: (ChatSummary | ChatTurn)[]; page: number; pages: number }>, { dedupingInterval: 0 });
    const thread = useSWR(detail && id ? "/api/generation-chats?id=" + id + (special ? `&folder=${OPEN_UNCENSORED}` : "") : null, read<{ chat: ChatSummary; turns: ChatTurn[] }>, {
        dedupingInterval: 0, refreshInterval: data => data?.turns.some(t => !["COMPLETED", "FAILED", "CANCELLED", "ERROR"].includes(t.status)) ? 3500 : 0,
    });
    async function save(fn: () => Promise<void>) {
        setBusy(true); setError("");
        try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); }
        finally { setBusy(false); }
    }
    async function removeChats() {
        if (!deletion || busy) return;
        const target = deletion === "all" ? null : deletion.id;
        await save(async () => {
            await chatCommand(target ? { action: "delete", id: target } : { action: "clear", confirm: true });
            await mutate(key => typeof key === "string" && key.startsWith("/api/generation-chats?"), undefined, { revalidate: false });
            setDeletion(null);
            onDeleted(target);
            if (!detail) await list.mutate();
        });
    }
    const source = detail ? thread : list;
    const turns = detail ? thread.data?.turns : legacy ? list.data?.items as ChatTurn[] | undefined : undefined;
    return <section aria-label={detail ? "Conversación" : "Historial de chats"} className="min-h-0 flex-1 space-y-3 overflow-auto px-4 py-3 text-sm">
        {detail ? <>
            <div className="flex items-center justify-between gap-2">
                <button className={button} onClick={() => setView("chats")}>Volver a chats</button>
                {thread.data && <button type="button" className="flex items-center gap-2 rounded-lg p-2 text-xs text-amber-300 hover:bg-amber-400/10" onClick={() => { setError(""); setDeletion(thread.data!.chat); }}><Trash2 size={15} />Eliminar chat</button>}
            </div>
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
        <MediaFolderButton open={special} onChange={open => { setPage(1); setSpecial(open); }} />
        {error && !deletion && <p role="alert">{error}</p>}
        <Dialog open={!!deletion} onOpenChange={open => { if (!open && !busy) { setDeletion(null); setError(""); } }}>
            <DialogContent showCloseButton={false} className="rounded-2xl border border-white/10 bg-[#161616] p-6 text-white sm:max-w-md">
                <DialogTitle>{deletion === "all" ? "¿Vaciar el historial de chats?" : "¿Eliminar este chat?"}</DialogTitle>
                <DialogDescription className="leading-6 text-white/70 [overflow-wrap:anywhere]">
                    {deletion === "all" ? "Se eliminarán todos los chats de generación." : `Se eliminará «${deletion?.title}».`} Esta acción no se puede deshacer. Las imágenes y los videos seguirán en la galería.
                </DialogDescription>
                {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
                <div className="flex justify-end gap-2">
                    <button type="button" className={button} disabled={busy} onClick={() => { setDeletion(null); setError(""); }}>Cancelar</button>
                    <button type="button" className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold disabled:opacity-50" disabled={busy}
                        onClick={() => void removeChats()}>{busy ? "Eliminando…" : deletion === "all" ? "Eliminar todos" : "Eliminar"}</button>
                </div>
            </DialogContent>
        </Dialog>
        {source.error ? <p role="alert">No se pudo cargar el historial. <button className={button} onClick={() => void source.mutate()}>Reintentar</button></p> : !source.data ? <p role="status">Cargando…</p> : <>
            {!detail && !list.data?.items.length && <p className="text-white/55">{search ? "Sin coincidencias." : legacy ? "No hay generaciones anteriores." : "Aún no hay chats."}</p>}
            {!detail && !legacy && !!list.data?.items.length && !search.trim() &&
                <div className="flex justify-end"><button type="button" className="flex items-center gap-2 rounded-lg p-2 text-xs text-amber-300 hover:bg-amber-400/10"
                    onClick={() => { setError(""); setDeletion("all"); }}><Trash2 size={14} />Vaciar historial</button></div>}
            {!detail && !legacy && (list.data?.items as ChatSummary[])?.map(chat =>
                <div key={chat.id} className="flex items-center rounded-xl border border-white/10 hover:bg-white/5">
                    <button type="button" onClick={() => onOpen(chat)} className="min-w-0 flex-1 px-3 py-3 text-left">
                        <span className="block font-medium [overflow-wrap:anywhere]">{chat.title}</span>
                        <small className="text-white/55">{chat.count} {chat.count === 1 ? "generación" : "generaciones"} · {new Date(chat.updatedAt).toLocaleDateString("es")}</small>
                    </button>
                    <button type="button" aria-label={`Eliminar chat ${chat.title}`} title="Eliminar chat" onClick={() => { setError(""); setDeletion(chat); }}
                        className="mr-1 grid size-11 shrink-0 place-items-center rounded-xl text-white/55 hover:bg-amber-400/10 hover:text-amber-300"><Trash2 size={17} /></button>
                </div>)}
            {detail && !turns?.length && <p className="text-white/55">No hay generaciones en esta carpeta del chat.</p>}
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
