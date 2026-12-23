"use client";

import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Grid2X2, Grid3X3, Inbox, Download, Trash2, Clock, AlertCircle, Volume2, VolumeX, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { IMAGE_CAPABILITIES } from "@/models/capabilities/image";
import { VIDEO_CAPABILITIES } from "@/models/capabilities/video";
import { Lightbox } from "@/components/tasks/Lightbox";
import { useVideoTasks, revalidateVideoTasks } from "@/hooks/useVideoTasks";
import { useImageDeletion } from "./useImageDeletion";
import { useImageTasks } from "@/hooks/useImageTasks";
import type { VideoTask, ImageTask, TaskEvent } from "@/types";
import { isLayerTask } from "@/lib/image-layer-task";
import { OPEN_UNCENSORED } from "@/lib/media-folder";
import { MediaFolderButton } from "@/components/ui/MediaFolderButton";

interface ResultsGridProps {
    mode: "video" | "image";
}

const HISTORY_PAGE_SIZE = 24;
const VIEW_KEY = "open-higgsfield:image-view";
const imageViews = [
    { id: "gallery", label: "Galería", icon: Grid2X2 },
    { id: "thumb", label: "Miniaturas", icon: Grid3X3 },
] as const;
type ImageView = typeof imageViews[number]["id"];

function formatFailureMessage(rawMessage: string | undefined, status: string | undefined): string {
    const raw = (rawMessage ?? "").trim();
    const normalized = raw.toLowerCase();
    const generic = new Set([
        "failed",
        "error",
        "cancelled",
        "canceled",
        "task failed with status failed",
        "task failed with status error",
        "task failed with status cancelled",
    ]);

    if (!raw || generic.has(normalized)) {
        const currentStatus = (status ?? "FAILED").toUpperCase();
        return `La tarea terminó con el estado ${currentStatus}. La API no devolvió más detalles.`;
    }
    return raw;
}

export function ResultsGrid({ mode }: ResultsGridProps) {
    const [special, setSpecial] = useState(false);
    const [view, setView] = useState<ImageView>(() => {
        try { return window.localStorage.getItem(VIEW_KEY) === "thumb" ? "thumb" : "gallery"; }
        catch { return "gallery"; }
    });
    function chooseView(next: ImageView) {
        setView(next);
        try { window.localStorage.setItem(VIEW_KEY, next); } catch { /* Private browsing can block storage. */ }
    }
    const folder = special ? OPEN_UNCENSORED : undefined;
    return <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 sm:px-4">
            <MediaFolderButton open={special} onChange={setSpecial} />
            {mode === "image" && (
                <div role="group" aria-label="Vista de imágenes" className="flex gap-1 rounded-2xl border border-white/10 bg-[#101010] p-1">
                    {imageViews.map(({ id, label, icon: Icon }) => (
                        <button key={id} type="button" aria-pressed={view === id} onClick={() => chooseView(id)}
                            className="flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold text-white/60 hover:text-white aria-pressed:bg-brand/15 aria-pressed:text-brand">
                            <Icon size={18} aria-hidden="true" /><span className="max-[460px]:sr-only">{label}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
        {/* Remount on folder changes so cached results, exit animations and the viewer never cross folders. */}
        <FolderResults key={folder ?? "main"} mode={mode} folder={folder} view={view} />
    </div>;
}

function FolderResults({ mode, folder, view }: ResultsGridProps & { folder?: string; view: ImageView }) {
    const t = useTranslations("tasks");
    const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE_SIZE);
    const { tasks: videoTasks, hasMore: hasMoreVideos, isValidating: loadingVideos, isLoading: initialVideos } = useVideoTasks(mode === "video", historyLimit, folder);
    const { tasks: imageTasks, hasMore: hasMoreImages, isValidating: loadingImages, isLoading: initialImages } = useImageTasks(mode === "image", { limit: historyLimit, gallery: true, folder });
    const [lightbox, setLightbox] = useState<{ images: string[]; index: number; modelId?: string; prompt?: string; mediaType?: "image" | "video"; sourceTaskId?: string; sourceIndex?: number } | null>(null);

    const handleDeleteVideo = useCallback(async (id: string) => {
        await fetch(`/api/tasks/${id}`, { method: "DELETE" });
        revalidateVideoTasks();
    }, []);

    const { requestDelete, confirmation } = useImageDeletion();

    const openLightbox = useCallback((images: string[], index: number, modelId?: string, prompt?: string, mediaType?: "image" | "video", sourceTaskId?: string, sourceIndex?: number) => {
        setLightbox({ images, index, modelId, prompt, mediaType, sourceTaskId, sourceIndex });
    }, []);

    // Build flat list of all completed video URLs for cross-video navigation
    const allVideoItems = useMemo(() => {
        return (videoTasks as VideoTask[])
            .filter((t) => {
                const s = t.status ?? t.freepik_status ?? "CREATED";
                return s === "COMPLETED" && (t.video_path || (t.video_urls && t.video_urls.length > 0));
            })
            .map((t) => ({
                url: t.video_path ? `/api/download/${t.task_id}?inline=1` : t.video_urls![0],
                modelLabel: VIDEO_CAPABILITIES[t.model_id]?.label ?? t.model_id,
                prompt: t.prompt,
            }));
    }, [videoTasks]);

    const openVideoLightbox = useCallback((videoUrl: string) => {
        const urls = allVideoItems.map((v) => v.url);
        const idx = urls.indexOf(videoUrl);
        const item = allVideoItems[idx >= 0 ? idx : 0];
        setLightbox({
            images: urls,
            index: idx >= 0 ? idx : 0,
            modelId: item?.modelLabel,
            prompt: item?.prompt,
            mediaType: "video",
        });
    }, [allVideoItems]);

    const tasks = mode === "video" ? videoTasks : imageTasks.filter((task) => !isLayerTask(task) && !task.reuse_state?.editor_internal);
    const isEmpty = tasks.length === 0;
    const hasMore = mode === "video" ? hasMoreVideos : hasMoreImages;
    const loadingMore = mode === "video" ? loadingVideos : loadingImages;

    return (
        <div className="min-h-0 flex-1 overflow-y-auto pb-5">
            {(mode === "video" ? initialVideos : initialImages) ? (
                <p role="status" className="py-12 text-center text-sm text-white/50">Cargando…</p>
            ) : isEmpty ? (
                <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-4">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl" style={{ background: "rgba(255,255,255,.04)" }}>
                        <Inbox className="h-8 w-8" style={{ color: "rgba(244,247,251,.24)" }} />
                    </div>
                    <div>
                        <p className="text-sm font-medium" style={{ color: "rgba(244,247,251,.44)" }}>{t("empty")}</p>
                        <p className="text-xs mt-1" style={{ color: "rgba(244,247,251,.28)" }}>
                            {folder ? "Esta carpeta está vacía." : mode === "video" ? "Genera un video para verlo aquí." : "Genera una imagen para verla aquí."}
                        </p>
                    </div>
                </div>
            ) : (
                <div className={mode === "video" ? "p-5" : "px-2 sm:px-4"}>
                    <div className={mode === "video" ? "isolate flex flex-wrap gap-[18px]" : view === "thumb"
                        ? "isolate grid grid-cols-[repeat(auto-fill,minmax(min(120px,30%),1fr))] gap-1"
                        : "isolate grid grid-cols-[repeat(auto-fill,minmax(min(228px,45%),1fr))] gap-2 md:gap-3"}>
                        <AnimatePresence mode="popLayout">
                            {mode === "video" &&
                                (videoTasks as VideoTask[]).map((task) => (
                                    <VideoResultCard
                                        key={task.task_id}
                                        task={task}
                                        onDelete={handleDeleteVideo}
                                        onLightbox={(urls) => {
                                            const url = urls[0];
                                            if (url) openVideoLightbox(url);
                                        }}
                                        t={t}
                                    />
                                ))}
                            {mode === "image" &&
                                (tasks as ImageTask[]).map((task) => (
                                    <ImageResultCard
                                        view={view}
                                        key={task.task_id}
                                        task={task}
                                        onDelete={requestDelete}
                                        onLightbox={openLightbox}
                                        t={t}
                                    />
                                ))}
                        </AnimatePresence>
                    </div>
                    {hasMore && <div className="flex justify-center pt-7">
                        <button type="button" disabled={loadingMore} onClick={() => setHistoryLimit((current) => current + HISTORY_PAGE_SIZE)} className="rounded-xl border border-white/15 bg-white/[.04] px-5 py-2.5 text-sm font-semibold text-white/75 transition hover:border-brand/60 hover:text-white disabled:cursor-wait disabled:opacity-50">
                            {loadingMore ? "Cargando…" : "Cargar más"}
                        </button>
                    </div>}
                </div>
            )}

            {confirmation}
            {lightbox && (
                <Lightbox
                    images={lightbox.images}
                    index={lightbox.index}
                    modelId={lightbox.modelId}
                    prompt={lightbox.prompt}
                    mediaType={lightbox.mediaType}
                    sourceTaskId={lightbox.sourceTaskId}
                    sourceIndex={lightbox.sourceIndex}
                    onClose={() => setLightbox(null)}
                    onNext={() => setLightbox((lb) => {
                        if (!lb) return null;
                        const nextIdx = (lb.index + 1) % lb.images.length;
                        if (lb.mediaType === "video" && allVideoItems[nextIdx]) {
                            return { ...lb, index: nextIdx, modelId: allVideoItems[nextIdx].modelLabel, prompt: allVideoItems[nextIdx].prompt };
                        }
                        return { ...lb, index: nextIdx };
                    })}
                    onPrev={() => setLightbox((lb) => {
                        if (!lb) return null;
                        const prevIdx = (lb.index - 1 + lb.images.length) % lb.images.length;
                        if (lb.mediaType === "video" && allVideoItems[prevIdx]) {
                            return { ...lb, index: prevIdx, modelId: allVideoItems[prevIdx].modelLabel, prompt: allVideoItems[prevIdx].prompt };
                        }
                        return { ...lb, index: prevIdx };
                    })}
                />
            )}
        </div>
    );
}

/* ── Video card ── */

function VideoResultCard({
    task,
    onDelete,
    onLightbox,
    t,
}: {
    task: VideoTask;
    onDelete: (id: string) => void;
    onLightbox: (urls: string[], index: number, modelId?: string, prompt?: string) => void;
    t: ReturnType<typeof useTranslations<"tasks">>;
}) {
    // useVideoTasks already refreshes all active jobs in one request. One long-lived
    // stream per card can exhaust the browser's connections and block the next upload.
    const [recovered, setRecovered] = useState(false);
    const [recoveryError, setRecoveryError] = useState("");
    const status = recovered ? "COMPLETED" : task.status ?? task.freepik_status ?? "CREATED";
    const videoUrls = task.video_urls ?? [];
    const hasDownload = recovered || Boolean(task.video_path);
    const errorMsg = recoveryError || task.error_message || task.events?.at(-1)?.message;
    const [recovering, setRecovering] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [muted, setMuted] = useState(true);
    const videoRef = useRef<HTMLVideoElement>(null);
    const modelLabel = VIDEO_CAPABILITIES[task.model_id]?.label ?? task.model_id;

    async function recoverVideo() {
        setRecovering(true);
        try {
            const response = await fetch(`/api/tasks/${task.task_id}/recover`, { method: "POST" });
            const body = await response.json();
            if (!response.ok) throw new Error(body.error ?? "No se pudo recuperar el video.");
            setRecovered(true);
            setRecoveryError("");
            void revalidateVideoTasks();
        } catch (error) {
            setRecoveryError(error instanceof Error ? error.message : "No se pudo recuperar el video.");
        } finally { setRecovering(false); }
    }

    const isProcessing = ["CREATED", "IN_PROGRESS"].includes(status);
    useEffect(() => {
        if (!isProcessing) return;
        const started = Date.parse(task.created_at) || Date.now();
        const timer = setInterval(() => setElapsed(Math.max(0, Math.floor((Date.now() - started) / 1000))), 1000);
        return () => clearInterval(timer);
    }, [isProcessing, task.created_at]);

    const isCompleted = status === "COMPLETED";
    const isFailed = ["FAILED", "ERROR", "CANCELLED"].includes(status);

    // Pending card
    if (isProcessing) {
        return (
            <motion.div
                layout
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative rounded-[18px] overflow-hidden shrink-0"
                style={{ width: 320, aspectRatio: "16/9", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.06)" }}
            >
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                    <motion.div
                        className="h-9 w-9 rounded-full"
                        style={{ border: "2.5px solid var(--brand)", borderTopColor: "transparent" }}
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                    />
                    <div className="flex items-center gap-1 text-[11px]" style={{ color: "rgba(244,247,251,.44)" }}>
                        <Clock className="h-3 w-3" />
                        {t("elapsed", { seconds: elapsed })}
                    </div>
                </div>
                {/* Model chip */}
                <div className="absolute bottom-2 left-2 text-[9px] font-bold px-2 py-0.5 rounded-md" style={{ background: "rgba(0,0,0,.5)", color: "rgba(244,247,251,.72)" }}>
                    {modelLabel}
                </div>
            </motion.div>
        );
    }

    return (
        <motion.div
            layout
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="group relative rounded-[18px] overflow-hidden shrink-0 cursor-pointer"
            style={{ height: 240 }}
            onClick={() => {
                if (isCompleted) {
                    const url = hasDownload ? `/api/download/${task.task_id}?inline=1` : videoUrls[0];
                    if (url) onLightbox([url], 0, modelLabel, task.prompt);
                }
            }}
        >
            {isCompleted && (hasDownload || videoUrls.length > 0) && (
                <video
                    ref={videoRef}
                    src={hasDownload ? `/api/download/${task.task_id}?inline=1` : videoUrls[0]}
                    className="h-full w-auto max-w-none object-cover rounded-[18px]"
                    muted={muted}
                    loop
                    autoPlay
                    playsInline
                />
            )}

            {isFailed && (
                <div className="flex items-center justify-center rounded-[18px]" style={{ width: 320, height: 240, background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.06)" }}>
                    <div className="text-center px-4">
                        <AlertCircle className="h-6 w-6 mx-auto mb-1" style={{ color: "var(--destructive)" }} />
                        <p className="text-[11px] line-clamp-2" style={{ color: "var(--destructive)" }}>{errorMsg}</p>
                        {task.provider_id === "openrouter" && task.provider_operation && <button type="button" disabled={recovering} onClick={event => { event.stopPropagation(); void recoverVideo(); }} className="relative z-10 mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/70 px-3 py-1.5 text-[11px] text-white transition hover:border-brand disabled:opacity-50"><RefreshCw className={`h-3 w-3 ${recovering ? "animate-spin" : ""}`} />{recovering ? "Recuperando…" : "Recuperar video"}</button>}
                    </div>
                    <div className="absolute bottom-2 left-2 text-[9px] font-bold px-2 py-0.5 rounded-md" style={{ background: "rgba(0,0,0,.5)", color: "rgba(244,247,251,.72)" }}>
                        {modelLabel}
                    </div>
                </div>
            )}

            {/* Hover overlay — matching image style */}
            <div
                className="absolute inset-0 rounded-[18px] opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-between p-3 overflow-hidden"
                style={{ background: "linear-gradient(to bottom, rgba(0,0,0,.6) 0%, transparent 40%, transparent 60%, rgba(0,0,0,.7) 100%)" }}
            >
                <div className="flex items-start justify-end gap-1 min-w-0">
                    <div className="flex items-center gap-1.5 shrink-0">
                        {isCompleted && (
                            <button onClick={(e) => { e.stopPropagation(); setMuted(!muted); }} className="w-[34px] h-[34px] rounded-full grid place-items-center text-white" style={{ background: "rgba(0,0,0,.5)", backdropFilter: "blur(8px)" }}>
                                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                            </button>
                        )}
                        {isCompleted && hasDownload && (
                            <a href={`/api/download/${task.task_id}`} download onClick={(e) => e.stopPropagation()} className="w-[34px] h-[34px] rounded-full grid place-items-center text-white" style={{ background: "rgba(0,0,0,.5)", backdropFilter: "blur(8px)" }}>
                                <Download className="h-3.5 w-3.5" />
                            </a>
                        )}
                        <button onClick={(e) => { e.stopPropagation(); onDelete(task.task_id); }} className="w-[34px] h-[34px] rounded-full grid place-items-center text-white hover:text-amber-400" style={{ background: "rgba(0,0,0,.5)", backdropFilter: "blur(8px)" }}>
                            <Trash2 className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
                <p className="text-[11px] line-clamp-1 leading-relaxed font-bold" style={{ color: "rgba(244,247,251,.86)" }}>{modelLabel}</p>
            </div>
        </motion.div>
    );
}

/* ── Image card ── */

function ImageResultCard({
    task,
    view,
    onDelete,
    onLightbox,
    t,
}: {
    task: ImageTask;
    view: ImageView;
    onDelete: (id: string, index?: number, onDeleted?: () => void) => void;
    onLightbox: (urls: string[], index: number, modelId?: string, prompt?: string, mediaType?: "image" | "video", sourceTaskId?: string, sourceIndex?: number) => void;
    t: ReturnType<typeof useTranslations<"tasks">>;
}) {
    const compact = view === "thumb";
    const [status, setStatus] = useState(task.status ?? task.freepik_status ?? "CREATED");
    const [images, setImages] = useState<string[]>(task.result_urls ?? []);
    const [errorMsg, setErrorMsg] = useState(task.error_message ?? "");
    const isDone = useRef(["COMPLETED", "FAILED", "ERROR", "CANCELLED"].includes(task.status ?? task.freepik_status ?? ""));
    const modelLabel = IMAGE_CAPABILITIES[task.model_id]?.label ?? task.model_id;

    useEffect(() => {
        if (isDone.current) return;
        const es = new EventSource(`/api/events/${task.task_id}`);

        es.onmessage = (e) => {
            const event: TaskEvent = JSON.parse(e.data);
            if (event.type === "status") {
                setStatus(event.status ?? "IN_PROGRESS");
            } else if (event.type === "completed") {
                setStatus("COMPLETED");
                if (event.result_urls) setImages(event.result_urls);
                isDone.current = true;
                es.close();
            } else if (event.type === "failed" || event.type === "error" || event.type === "timeout") {
                setStatus(event.status ?? "FAILED");
                if (event.message) setErrorMsg(event.message);
                isDone.current = true;
                es.close();
            }
        };

        es.onerror = () => { };

        return () => { es.close(); };
    }, [task.task_id]);

    const isProcessing = ["CREATED", "IN_PROGRESS"].includes(status);
    const isFailed = ["FAILED", "ERROR", "CANCELLED"].includes(status);

    // Pending card
    if (isProcessing) {
        return (
            <motion.div
                layout
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative aspect-square min-w-0 overflow-hidden rounded-xl"
                style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.06)" }}
            >
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                    <motion.div
                        className={compact ? "size-5 rounded-full" : "size-9 rounded-full"}
                        style={{ border: "2.5px solid var(--brand)", borderTopColor: "transparent" }}
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                    />
                    <span className="text-[11px]" style={{ color: "rgba(244,247,251,.44)" }}>{t("status.IN_PROGRESS")}</span>
                </div>
                <div hidden={compact} className="absolute bottom-2 left-2 right-2 truncate text-[9px] font-bold px-2 py-0.5 rounded-md" style={{ background: "rgba(0,0,0,.5)", color: "rgba(244,247,251,.72)" }}>
                    {modelLabel}
                </div>
            </motion.div>
        );
    }

    // Failed card
    if (isFailed) {
        return (
            <motion.div
                layout
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative aspect-square min-w-0 overflow-hidden rounded-xl"
                style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.06)" }}
            >
                <div className="absolute inset-0 flex items-center justify-center">
                    <div className="min-w-0 px-2 text-center [overflow-wrap:anywhere]">
                        <AlertCircle className={compact ? "hidden" : "mx-auto mb-1 size-6"} style={{ color: "var(--destructive)" }} />
                        <p className={compact ? "mt-8 line-clamp-2 text-[10px]" : "line-clamp-3 text-[11px]"} style={{ color: "var(--destructive)" }}>{formatFailureMessage(errorMsg, status)}</p>
                    </div>
                </div>
                <div className="absolute top-2 right-2">
                    <button aria-label="Eliminar generación fallida" onClick={() => void onDelete(task.task_id)} className="w-[34px] h-[34px] rounded-full grid place-items-center text-white hover:text-amber-400" style={{ background: "rgba(0,0,0,.5)" }}>
                        <Trash2 className="h-3.5 w-3.5" />
                    </button>
                </div>
                <div hidden={compact} className="absolute bottom-2 left-2 right-2 truncate text-[9px] font-bold px-2 py-0.5 rounded-md" style={{ background: "rgba(0,0,0,.5)", color: "rgba(244,247,251,.72)" }}>
                    {modelLabel}
                </div>
            </motion.div>
        );
    }

    return (
        <>
            {images.map((url, idx) => url && (
                <div key={`${task.task_id}-${idx}`} className={compact
                    ? "min-w-0 overflow-hidden rounded-lg bg-[#151515]"
                    : "min-w-0 overflow-hidden rounded-2xl bg-[#151515] ring-1 ring-inset ring-white/10"}>
                    <button type="button" className="block aspect-square w-full overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
                        onClick={() => onLightbox([url], 0, task.model_id, task.prompt, "image", task.task_id, idx)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={`/api/download/${encodeURIComponent(task.task_id)}?index=${idx}&preview=${view}`}
                            alt={task.prompt || `Imagen ${idx + 1}`}
                            className={compact ? "size-full object-cover" : "size-full object-contain"}
                            loading="lazy"
                            decoding="async"
                        />
                    </button>
                    {!compact && <div className="flex items-center pl-2.5">
                        <span title={modelLabel} className="min-w-0 flex-1 truncate text-[11px] font-medium text-white/65">{modelLabel}</span>
                        <a href={`/api/download/${encodeURIComponent(task.task_id)}?index=${idx}&download=1`} download aria-label="Descargar imagen original" title="Descargar imagen original" className="grid size-11 shrink-0 place-items-center text-white/80 hover:text-brand">
                            <Download size={16} />
                        </a>
                        <button type="button" aria-label="Eliminar imagen" title="Eliminar imagen"
                            onClick={() => onDelete(task.task_id, idx, () => setImages(current => current.map((item, index) => index === idx ? "" : item)))}
                            className="grid size-11 shrink-0 place-items-center text-white/55 hover:text-amber-400"><Trash2 size={16} /></button>
                    </div>}
                </div>
            ))}
        </>
    );
}
