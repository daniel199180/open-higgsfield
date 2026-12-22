"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { motion, AnimatePresence } from "framer-motion";
import { X, ChevronLeft, ChevronRight, Download, Volume2, VolumeX, Sparkles, Info, Eraser, Ratio, Maximize2, Minimize2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { SaveBrandReference } from "@/components/social/SaveBrandReference";
import { ImageResizePanel, type ImagePanel } from "@/components/tasks/ImageResizePanel";
import { ImageEditor } from "@/components/tasks/ImageEditor";

interface LightboxProps {
  images: string[];
  index: number;
  modelId?: string;
  prompt?: string;
  mediaType?: "image" | "video";
  sourceTaskId?: string;
  sourceIndex?: number;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
}

const panels = [
  { id: "details", label: "Detalles", icon: Info, hint: "Ver el prompt, el modelo y las referencias" },
  { id: "background", label: "Quitar fondo", icon: Eraser, hint: "Crear una copia con fondo transparente" },
  { id: "formats", label: "Formatos", icon: Ratio, hint: "Adaptar la imagen a otras proporciones" },
] as const;

const sideLayout = "(min-width: 900px), (min-width: 540px) and (orientation: landscape)";
function watchLayout(update: () => void) {
  const query = window.matchMedia(sideLayout);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

const headerAction = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-2 text-xs font-semibold text-white/85 hover:bg-white/10 hover:text-white sm:px-3 sm:text-sm focus-visible:outline-2 focus-visible:outline-brand";
const toolAction = "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold xl:text-xs transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand";

function ImageLightbox({ images, index, modelId, prompt, sourceTaskId, sourceIndex, onClose, onNext, onPrev }: LightboxProps) {
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<ImagePanel | null>(null);
  const [size, setSize] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const wide = useSyncExternalStore(watchLayout, () => window.matchMedia(sideLayout).matches, () => false);
  const panel = selection ?? (wide ? "details" : null);
  const originalIndex = sourceIndex ?? index;
  const download = sourceTaskId ? `/api/download/${encodeURIComponent(sourceTaskId)}?index=${originalIndex}&download=1` : images[index];
  const multiple = images.length > 1;

  useLayoutEffect(() => {
    panelRef.current?.scrollTo(0, 0);
  }, [panel, sourceTaskId, originalIndex]);

  return (
    <Dialog.Root open onOpenChange={(open, event) => {
      if (editing) event.cancel();
      else if (!open) onClose();
    }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm" />
        <Dialog.Popup
          className={`fixed inset-0 z-50 m-auto h-dvh w-full bg-[#101010] text-white shadow-2xl outline-none ${expanded ? "" : "lg:h-[calc(100dvh-2rem)] lg:w-[calc(100%-2rem)] lg:max-w-[1680px] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-white/10"}`}
          onKeyDown={event => {
            if (!multiple || editing || event.defaultPrevented || (event.target as HTMLElement).closest("input, textarea, select, [contenteditable=true], [data-slot=dialog-content]")) return;
            if (event.key === "ArrowRight") onNext();
            if (event.key === "ArrowLeft") onPrev();
          }}
        >
          <div inert={editing} className="flex h-full flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
            <header className="flex shrink-0 items-center gap-1 border-b border-white/10 px-2 py-1 sm:px-4 sm:py-2">
              <Dialog.Title className="sr-only md:not-sr-only md:mr-2 md:text-sm md:font-bold">Detalles de la imagen</Dialog.Title>
              {multiple && <div className="flex items-center">
                <button type="button" aria-label="Imagen anterior" title="Imagen anterior (←)" onClick={onPrev} className={headerAction}><ChevronLeft size={19} /></button>
                <span aria-live="polite" className="text-xs tabular-nums text-white/75">{index + 1} / {images.length}</span>
                <button type="button" aria-label="Imagen siguiente" title="Imagen siguiente (→)" onClick={onNext} className={headerAction}><ChevronRight size={19} /></button>
              </div>}
              <span className={`mr-auto text-xs tabular-nums text-white/60 ${multiple ? "max-lg:hidden" : "pl-1 max-[360px]:hidden"}`}>{size}</span>
              <div className="ml-auto flex items-center gap-1">
                <button type="button" title={expanded ? "Mostrar herramientas" : "Ocultar herramientas y ampliar la vista"}
                  onClick={() => setExpanded(!expanded)} className={headerAction}>
                  {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                  <span className={multiple ? "max-sm:sr-only" : ""}>{expanded ? "Volver" : "Solo imagen"}</span>
                </button>
                <a href={download} download aria-label="Descargar imagen" title="Descargar imagen original" className={`${headerAction} bg-primary text-white hover:bg-[#005e79]`}>
                  <Download size={18} /><span className={multiple ? "max-sm:sr-only" : ""}>Descargar</span>
                </a>
                <Dialog.Close aria-label="Cerrar vista" title="Cerrar vista (Esc)" className={headerAction}><X size={20} /></Dialog.Close>
              </div>
            </header>
            <div className={`flex min-h-0 flex-1 ${wide ? "flex-row" : "flex-col"}`}>
              <div className="relative min-h-0 min-w-0 flex-1 bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img key={images[index]} src={images[index]} alt={`Imagen ${index + 1} de ${images.length}`}
                  onLoad={({ currentTarget }) => setSize(`${currentTarget.naturalWidth} × ${currentTarget.naturalHeight}`)}
                  className={`absolute inset-0 size-full object-contain ${expanded ? "" : "lg:p-2"}`} />
              </div>
              <aside aria-label="Herramientas de imagen"
                className={`${expanded ? "hidden" : "flex"} shrink-0 bg-[#121212] ${wide ? "w-[clamp(318px,32vw,420px)] flex-col border-l" : "flex-col-reverse border-t"} border-white/10`}>
                {sourceTaskId && <div role="group" aria-label="Acciones de imagen" className="grid shrink-0 grid-cols-4 gap-1 p-2">
                  {panels.map(({ id, icon: Icon, label, hint }) => (
                    <button key={id} type="button" title={hint} aria-pressed={panel === id}
                      onClick={() => setSelection(!wide && panel === id ? null : id)}
                      className={`${toolAction} text-white/75 aria-pressed:bg-brand/15 aria-pressed:text-brand`}>
                      <Icon size={19} />{label}
                    </button>
                  ))}
                  <button type="button" title="Abrir el editor de imágenes" onClick={() => setEditing(true)} className={`${toolAction} bg-primary hover:bg-[#005e79]`}>
                    <Sparkles size={19} />Editar con IA
                  </button>
                </div>}
                <div ref={panelRef} hidden={!panel && !!sourceTaskId}
                  className={`model-scrollbar min-h-0 overflow-y-auto overscroll-contain border-white/10 p-4 [overflow-wrap:anywhere] ${wide ? "flex-1 border-t" : "max-h-[40dvh] border-b"}`}>
                  {sourceTaskId ? <>
                    <div hidden={panel !== "details"}>
                      <SaveBrandReference key={`ref-${sourceTaskId}:${originalIndex}`} taskId={sourceTaskId} index={originalIndex} />
                    </div>
                    <ImageResizePanel key={`${sourceTaskId}:${originalIndex}`} panel={panel} sourceTaskId={sourceTaskId} sourceIndex={originalIndex} sourceModelId={modelId} prompt={prompt} />
                  </> : <p className="text-sm text-white/60">No se encontraron los datos de esta imagen.</p>}
                </div>
              </aside>
            </div>
          </div>
          {editing && <ImageEditor imageUrl={images[index]} taskId={sourceTaskId} index={originalIndex} prompt={prompt} onClose={() => setEditing(false)} />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Lightbox(props: LightboxProps) {
  return props.mediaType === "video" ? <VideoLightbox {...props} /> : <ImageLightbox {...props} />;
}

function VideoLightbox({ images, index, modelId, prompt, onClose, onNext, onPrev }: LightboxProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[data-slot="dialog-content"]')) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onNext();
      if (e.key === "ArrowLeft") onPrev();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, onNext, onPrev]);

  return (
    <AnimatePresence>
      <motion.div
        key="lightbox"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm"
        onClick={onClose}
      >
        {/* Controls bar */}
        <div
          className="absolute top-4 right-4 flex gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={() => setMuted(!muted)}>
            {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </Button>
          <a
            href={images[index]}
            download
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "ghost", size: "icon" }) + " text-white hover:bg-white/10"}
          >
            <Download className="h-5 w-5" />
          </a>
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={onClose}>
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Prev */}
        {images.length > 1 && (
          <button
            className="absolute left-4 text-white hover:bg-white/10 p-2 rounded-full transition-colors"
            onClick={(e) => { e.stopPropagation(); onPrev(); }}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        {/* Media */}
        <motion.div
          key={index}
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="max-w-[90vw] max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          <video
            ref={videoRef}
            key={images[index]}
            src={images[index]}
            className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg shadow-2xl"
            autoPlay
            loop
            playsInline
            muted={muted}
            controls
          />
        </motion.div>

        {/* Next */}
        {images.length > 1 && (
          <button
            className="absolute right-4 text-white hover:bg-white/10 p-2 rounded-full transition-colors"
            onClick={(e) => { e.stopPropagation(); onNext(); }}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}

        {/* Dot pagination */}
        {images.length > 1 && (
          <div className="absolute bottom-6 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
            {images.map((_, i) => (
              <div
                key={i}
                className={`h-1.5 rounded-full transition-all duration-200 ${i === index ? "w-4 bg-white" : "w-1.5 bg-white/40"}`}
              />
            ))}
          </div>
        )}

        {/* Model info */}
        {modelId && (
          <div
            className={`absolute ${images.length > 1 ? "bottom-12" : "bottom-6"} text-xs font-medium px-3 py-1 rounded-lg`}
            style={{ background: "rgba(0,0,0,.6)", color: "rgba(244,247,251,.8)", backdropFilter: "blur(8px)" }}
            onClick={(e) => e.stopPropagation()}
          >
            {modelId}
          </div>
        )}

        {/* Prompt */}
        {prompt && (
          <div
            className="absolute top-4 left-4 max-w-[60vw] text-sm leading-relaxed px-4 py-2 rounded-xl"
            style={{ background: "rgba(0,0,0,.6)", color: "rgba(244,247,251,.85)", backdropFilter: "blur(8px)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="line-clamp-4">{prompt}</p>
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
