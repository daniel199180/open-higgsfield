"use client";

/* eslint-disable @next/next/no-img-element -- private media requires the admin session */
import { useEffect, useState } from "react";
import { Check, Copy, Download, ImageOff, Maximize2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ImageDetails } from "@/lib/image-details";

export function PhotoPreview({ url, title, size = "thumb" }: { url: string; title: string; size?: "thumb" | "gallery" }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="grid place-items-center text-center text-xs text-white/55"><ImageOff size={18} />No disponible</span>;
  return <Dialog>
    <DialogTrigger title={title} aria-label={`Ampliar ${title}`} className="group relative grid size-full min-h-0 place-items-center overflow-hidden rounded-lg bg-black/40 hover:bg-white/10">
      <img loading="lazy" decoding="async" className="absolute size-full object-contain" alt={title}
        src={url + (url.includes("?") ? "&" : "?") + "preview=" + size} onError={() => setFailed(true)} />
      <Maximize2 size={21} className="absolute right-1 bottom-1 rounded bg-black/65 p-1 text-white" />
    </DialogTrigger>
    <DialogContent className="border border-white/15 bg-[#101010] text-white sm:max-w-5xl" overlayClassName="bg-black/85">
      <DialogTitle className="truncate pr-9 text-sm">{title}</DialogTitle>
      <img src={url} className="h-[min(70dvh,75vw)] w-full object-contain max-sm:h-[65dvh]" alt={title} onError={() => setFailed(true)} />
      <a href={url} download className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary p-3 text-sm font-semibold"><Download size={16} />Descargar</a>
    </DialogContent>
  </Dialog>;
}

function PromptBlock({ label, value, empty }: { label: string; value?: string | null; empty: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 2800);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch { setStatus("error"); }
  }
  const action = "Copiar " + label.toLowerCase();
  return <section className="mt-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">{label}</h2>
      <button type="button" disabled={!value} aria-label={action} title={action} onClick={copy}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-brand hover:bg-white/10 disabled:opacity-40">
        {status === "copied" ? <Check size={16} /> : <Copy size={16} />}
        <span aria-live="polite">{status === "copied" ? "Copiado" : "Copiar"}</span>
      </button>
    </div>
    {value ? <p className="model-scrollbar max-h-48 overflow-y-auto rounded-xl border border-white/10 bg-white/[.04] p-3 text-sm leading-relaxed whitespace-pre-wrap text-white/85">{value}</p>
      : <p className="text-xs text-white/55">{empty}</p>}
    {status === "error" && <p role="alert" className="mt-2 text-xs text-amber-200">No se pudo copiar. Selecciona el texto para copiarlo manualmente.</p>}
  </section>;
}

export function ImageDetailsPanel({ data, error, prompt }: { data?: ImageDetails; error?: Error; prompt?: string }) {
  return <>
    <PromptBlock label="Prompt del usuario" value={data?.original}
      empty={error ? "No se pudo consultar el original." : !data ? "Cargando…" : "No se guardó un texto de usuario por separado."} />
    <PromptBlock label="Prompt completo" value={data?.full ?? prompt} empty="No hay un prompt completo guardado." />
    <h2 className="mt-5 mb-2 text-sm font-semibold">Referencias{data?.references.length ? ` (${data.references.length})` : ""}</h2>
    {error ? <p role="alert" className="text-xs text-amber-200">No se pudieron cargar las referencias.</p>
      : !data ? <p className="text-xs text-white/55">Cargando…</p>
      : data.references.length ? <div className="grid grid-cols-3 gap-2">
        {data.references.map((url, index) => <div className="grid aspect-square overflow-hidden rounded-lg border border-white/15" key={url + index}>
          <PhotoPreview url={url} title={`Referencia ${index + 1}`} />
        </div>)}
      </div> : !data.missingReference && <p className="text-xs text-white/55">Sin referencias guardadas.</p>}
    {data?.missingReference && <p className="mt-2 text-xs text-white/60">Hay referencias de las que no se guardó una copia local.</p>}
  </>;
}
