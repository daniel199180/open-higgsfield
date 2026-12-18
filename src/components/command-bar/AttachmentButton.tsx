"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ImagePlus, Link2, Loader2, Music2, Paperclip, Video, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { MediaSlotCapability } from "@/models/capabilities/types";
import type { AttachmentItem } from "@/components/studio/AttachmentZone";
import { GalleryResourcePicker, thumbnailUrl } from "@/components/studio/GalleryResourcePicker";
import type { GalleryResource } from "@/app/api/gallery/resources/route";

interface AttachmentButtonProps {
    slots: MediaSlotCapability[];
    attachments: AttachmentItem[];
    onAttachmentsChange: (items: AttachmentItem[]) => void;
    filesOnly?: boolean;
}

const labels = { image: "imagen", video: "video", audio: "audio" };
const formats = {
    image: { accept: "image/png,image/jpeg,image/webp,image/avif,image/gif", names: "PNG, JPEG, WebP, AVIF o GIF", mb: 20 },
    video: { accept: "video/mp4,video/quicktime,video/webm", names: "MP4, MOV o WebM", mb: 30 },
    audio: { accept: "audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/webm", names: "MP3, WAV, M4A o WebM", mb: 30 },
};
const gallerySources = new WeakMap<File, GalleryResource>();

export function FilePreview({ file, className }: { file: File; className: string }) {
    const ref = useRef<HTMLImageElement>(null);
    useEffect(() => {
        const url = URL.createObjectURL(file);
        if (ref.current) ref.current.src = url;
        return () => URL.revokeObjectURL(url);
    }, [file]);
    // eslint-disable-next-line @next/next/no-img-element -- local file, released on change and unmount
    return <img ref={ref} alt={file.name} className={className} />;
}

async function loadImage(url: string, signal: AbortSignal, resource?: GalleryResource): Promise<File> {
    const response = resource ? await fetch(resource.url, { cache: "no-store", signal }) : await fetch("/api/gallery/from-url", {
        signal, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }),
    });
    if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(resource ? "Esta imagen ya no está disponible." : result?.error || "No se pudo abrir la imagen.");
    }
    const blob = await response.blob();
    if (!blob.size || !blob.type.startsWith("image/")) throw new Error("Selecciona una imagen válida.");
    const name = resource?.id.replace(/[^a-z0-9_-]/gi, "-") ?? "imagen-url";
    const file = new File([blob], `${name}.${blob.type.slice(6)}`, { type: blob.type });
    if (resource) gallerySources.set(file, resource);
    return file;
}

function attachmentSource(item: AttachmentItem) {
    return item.file ? gallerySources.get(item.file)?.url : item.url;
}

export function AttachmentButton(props: AttachmentButtonProps) {
    const { attachments, slots } = props;
    const pending = useRef<AbortController | null>(null);
    const [savedIds, setSavedIds] = useState<string[]>([]);
    const [open, setOpen] = useState(false);
    if (!slots.length) return null;
    return (
        <Dialog open={open} onOpenChange={value => {
            if (!value) pending.current?.abort();
            setOpen(value);
        }}>
            <DialogTrigger type="button" aria-label="Adjuntar" title="Adjuntar"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[14px] border border-white/10 bg-white/[.04] px-3 text-foreground transition-colors hover:bg-white/10">
                <Paperclip size={16} />
                {attachments.length > 0 && <span className="grid size-4 place-items-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">{attachments.length}</span>}
            </DialogTrigger>
            <DialogContent showCloseButton={false} initialFocus={false}
                className="flex max-h-[92dvh] max-w-[calc(100%-1.25rem)] flex-col gap-0 overflow-hidden rounded-3xl border border-white/10 bg-[#131313] p-0 text-white shadow-2xl sm:max-w-[min(920px,94vw)]">
                <header className="flex items-center gap-3 border-b border-white/10 px-4 py-4 sm:px-6 sm:py-5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Paperclip size={20} /></span>
                    <div className="flex-1">
                        <DialogTitle className="text-lg font-semibold">{props.filesOnly ? "Adjuntar imágenes" : "Adjuntar archivos"}</DialogTitle>
                        <DialogDescription className="mt-1 text-xs text-white/55">Puedes subir un archivo, pegar un enlace o elegir de la galería.</DialogDescription>
                    </div>
                    <DialogClose type="button" aria-label="Cerrar" className="grid size-9 shrink-0 place-items-center rounded-full bg-white/5 text-white/70 hover:bg-white/10"><X size={18} /></DialogClose>
                </header>
                <AttachmentForm {...props} pending={pending} savedIds={savedIds} onSaved={id => setSavedIds(ids => [...ids, id])} />
            </DialogContent>
        </Dialog>
    );
}

interface AttachmentFormProps extends AttachmentButtonProps {
    pending: React.RefObject<AbortController | null>;
    savedIds: string[];
    onSaved: (id: string) => void;
}

function AttachmentForm({ slots, attachments, onAttachmentsChange, filesOnly, pending, savedIds, onSaved }: AttachmentFormProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [slotId, setSlotId] = useState(() => slots.find(s => !attachments.some(item => item.roleId === s.id))?.id ?? slots[0].id);
    const [url, setUrl] = useState("");
    const [error, setError] = useState("");
    const slot = slots.find(s => s.id === slotId) ?? slots[0];
    const kind = slot.kind;
    const format = formats[kind];
    const KindIcon = kind === "image" ? ImagePlus : kind === "video" ? Video : Music2;
    const current = attachments.filter(item => item.roleId === slot.id);
    const capacity = (slot.multiple ? slot.maxItems ?? Infinity : 1) - current.length;
    const disabled = busy || capacity <= 0;

    function add(items: AttachmentItem[]) {
        if (!items.length || disabled) return;
        if (items.length > capacity) return setError(`Solo puedes añadir ${capacity} más en esta entrada.`);
        const next = [...attachments, ...items];
        onAttachmentsChange(next);
        setUrl("");
        setError("");
        if (items.length === capacity) {
            const empty = slots.find(s => s.kind === kind && !next.some(item => item.roleId === s.id));
            if (empty) setSlotId(empty.id);
        }
    }

    async function addFiles(files: File[]) {
        if (files.some(file => !file.size || !file.type.startsWith(`${kind}/`))) return setError(`Elige un archivo de ${labels[kind]} válido.`);
        if (files.some(file => !format.accept.split(",").includes(file.type))) return setError(`Usa un archivo ${format.names}.`);
        if (files.some(file => file.size > format.mb * 1024 * 1024)) return setError(`Cada archivo debe pesar como máximo ${format.mb} MB.`);
        if (!filesOnly && [...attachments.map(item => item.file), ...files].reduce((sum, file) => sum + (file?.size ?? 0), 0) >= 32 * 1024 * 1024) {
            return setError("Los archivos juntos deben pesar menos de 32 MB. Usa un enlace HTTPS para los archivos más grandes.");
        }
        if (kind === "video") {
            // Read picker-backed files before resetting the input or unmounting the dialog.
            await run(async signal => {
                const copies: File[] = [];
                for (const file of files) {
                    if (signal.aborted) return;
                    const bytes = await file.arrayBuffer().catch(() => null);
                    if (!bytes || bytes.byteLength !== file.size) throw new Error("No se pudo leer el video completo. Guárdalo en el dispositivo y vuelve a adjuntarlo.");
                    copies.push(new File([bytes], file.name, { type: file.type, lastModified: file.lastModified }));
                }
                if (!signal.aborted) add(copies.map(file => ({ id: crypto.randomUUID(), roleId: slot.id, type: "file", file, kind })));
            });
        } else {
            add(files.map(file => ({ id: crypto.randomUUID(), roleId: slot.id, type: "file", file, kind })));
        }
    }

    async function run(action: (signal: AbortSignal) => Promise<void>) {
        const controller = new AbortController();
        pending.current = controller;
        setBusy(true);
        setError("");
        try { await action(controller.signal); }
        catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : "No se pudo cargar el archivo. Inténtalo de nuevo."); }
        finally { if (pending.current === controller) pending.current = null; setBusy(false); }
    }

    function addUrl(resource?: GalleryResource) {
        const value = resource?.url ?? url.trim();
        if (!resource && !/^https:\/\/[^\s]+$/i.test(value)) return setError("Introduce un enlace HTTPS válido.");
        if (filesOnly) return void run(async signal => {
            const file = await loadImage(value, signal, resource);
            if (!signal.aborted) addFiles([file]);
        });
        add([{ id: crypto.randomUUID(), roleId: slot.id, kind, type: "url", url: value,
            previewUrl: resource && kind === "image" ? thumbnailUrl(value) : undefined }]);
    }

    function saveImage(item: AttachmentItem) {
        const file = item.file;
        if (!file) return;
        void run(async signal => {
            const response = await fetch("/api/gallery/images", { signal, method: "POST", headers: { "Content-Type": file.type }, body: file });
            if (!response.ok) throw new Error("No se pudo guardar la imagen en la galería.");
            onSaved(item.id);
            window.dispatchEvent(new Event("open-higgsfield:gallery-updated"));
        });
    }

    return <>
        <div className="min-h-0 overflow-y-auto overscroll-contain md:flex">
            <section className="space-y-4 border-b border-white/10 bg-white/[.015] p-4 sm:p-6 md:w-[39%] md:shrink-0 md:border-r md:border-b-0">
                <div>
                    {slots.length > 1 ? <select aria-label="Destino del adjunto" disabled={busy} value={slot.id}
                        onChange={event => { setSlotId(event.target.value); setUrl(""); setError(""); }}
                        className="h-10 w-full rounded-xl border border-white/15 bg-[#202020] px-3 text-sm font-medium">
                        {slots.map(s => <option key={s.id} value={s.id}>{s.label}{s.required ? " *" : ""}{attachments.some(item => item.roleId === s.id) ? " ✓" : ""}</option>)}
                    </select> : <h3 className="font-semibold">{slot.label}</h3>}
                    {(slot.description || slot.required) && <p className="mt-1.5 text-xs leading-5 text-white/55">
                        {slot.required && <span className="mr-2 text-brand">Obligatorio</span>}{slot.description}
                    </p>}
                </div>
                {capacity > 0 ? <>
                    <input ref={inputRef} type="file" hidden accept={format.accept} multiple={slot.multiple} disabled={disabled}
                        onChange={async event => {
                            const input = event.currentTarget;
                            await addFiles(Array.from(input.files ?? []));
                            input.value = "";
                        }} />
                    <button type="button" disabled={disabled} onClick={() => inputRef.current?.click()}
                        className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/25 bg-white/[.025] py-4 transition hover:border-brand hover:bg-brand/5 disabled:opacity-50 md:py-7">
                        <KindIcon size={26} className="text-brand" />
                        <span className="font-semibold">Subir {labels[kind]}</span>
                        <span className="text-xs text-white/50">{format.names} · Hasta {format.mb} MB</span>
                    </button>
                    <div>
                        <label className="mb-2 flex items-center gap-2 text-xs font-medium text-white/75" htmlFor="attachment-url"><Link2 size={15} />Desde una URL</label>
                        <div className="flex gap-2">
                            <input id="attachment-url" type="url" placeholder="https://…" value={url} disabled={disabled}
                                onChange={event => { setUrl(event.target.value); setError(""); }}
                                onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addUrl(); } }}
                                className="h-10 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/25 px-3 text-sm outline-none focus:border-white/40" />
                            <button type="button" onClick={() => addUrl()} disabled={disabled || !url.trim()} className="rounded-xl border border-white/10 bg-white/10 px-3 text-xs font-semibold hover:bg-white/15 disabled:opacity-40">Añadir</button>
                        </div>
                    </div>
                </> : <p className="text-xs text-white/65">Quita el adjunto de esta entrada para reemplazarlo.</p>}
                {attachments.length > 0 && <div className="max-h-44 space-y-2 overflow-y-auto border-t border-white/10 pt-3">
                    {attachments.map(item => {
                        const label = slots.find(s => s.id === item.roleId)?.label;
                        return <div key={item.id} className="flex items-center gap-2">
                            {item.kind === "image" && item.file ? <FilePreview file={item.file} className="size-10 rounded-lg object-cover" />
                                : item.previewUrl ? /* eslint-disable-next-line @next/next/no-img-element */
                                    <img src={item.previewUrl} alt="" className="size-10 rounded-lg object-cover" /> : <Paperclip size={16} />}
                            <div className="min-w-0 flex-1 text-xs"><p className="truncate font-medium">{label}</p>
                                <p className="truncate text-white/55">{item.file?.name ?? item.url}</p></div>
                            {!filesOnly && item.kind === "image" && item.file && <button type="button" disabled={busy || savedIds.includes(item.id)} onClick={() => saveImage(item)} className="text-xs text-brand disabled:text-white/50">{savedIds.includes(item.id) ? "Guardada" : "Guardar"}</button>}
                            <button type="button" disabled={busy} aria-label={`Quitar ${label}`} className="grid size-8 place-items-center rounded-lg hover:bg-white/10"
                                onClick={() => { onAttachmentsChange(attachments.filter(a => a.id !== item.id)); setSlotId(item.roleId); setError(""); }}><X size={16} /></button>
                        </div>;
                    })}
                </div>}
            </section>
            <GalleryResourcePicker key={kind} kind={kind} disabled={disabled} onPick={addUrl} selected={current.map(attachmentSource).filter(Boolean)} />
        </div>
        <footer className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-3 sm:px-6 sm:py-4">
            {error ? <p role="alert" className="text-xs text-amber-300">{error}</p> :
                <span role="status" className="flex items-center gap-2 text-xs text-white/60">
                    {busy ? <><Loader2 size={16} className="animate-spin" />Cargando…</> :
                        attachments.length ? <><Check size={15} />{attachments.length} {attachments.length === 1 ? "archivo adjunto" : "archivos adjuntos"}</> : "Sin archivos adjuntos"}
                </span>}
            <DialogClose type="button" disabled={busy} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-semibold transition hover:bg-[#005e79] disabled:opacity-50">Listo</DialogClose>
        </footer>
    </>;
}
