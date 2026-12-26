"use client";

import useSWR from "swr";
import type { ImageDetails } from "@/lib/image-details";
import { ImageDetailsPanel } from "./ImageDetailsPanel";
import { ModelDialog, namedModels } from "@/components/command-bar/ModelDialog";

/* eslint-disable @next/next/no-img-element -- authenticated local preview */

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Download, Eraser, Loader2, WandSparkles } from "lucide-react";
import { IMAGE_CAPABILITIES_LIST, type ImageModelCapability } from "@/models/capabilities/image";
import { imageOutputRatios } from "@/models/capabilities/image-helpers";
import { hasActiveModelApi } from "@/lib/model-availability";
import { revalidateImageTasks } from "@/hooks/useImageTasks";

export type ImagePanel = "details" | "background" | "formats";

interface ImageResizePanelProps {
  panel: ImagePanel | null;
  sourceTaskId: string;
  sourceIndex: number;
  sourceModelId?: string;
  prompt?: string;
}

function supportedFormats(model: ImageModelCapability) {
  return imageOutputRatios(model).filter(([ratio]) => /^\d+:\d+$/.test(ratio));
}

function FormatIcon({ ratio }: { ratio: string }) {
  const [width, height] = ratio.split(":").map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const scale = Math.min(18 / width, 16 / height);
  return <span aria-hidden className="inline-block shrink-0 rounded-[3px] border-[1.5px] border-current" style={{ width: Math.max(6, width * scale), height: Math.max(6, height * scale) }} />;
}

function cleanSourcePrompt(value: string): string {
  const marker = "\n\nADAPTACIÓN DEL MISMO POST A ";
  const start = value.lastIndexOf(marker);
  return (start >= 0 ? value.slice(0, start) : value).trim();
}

function adaptationPrompt(sourcePrompt: string, ratio: string): string {
  return [
    sourcePrompt,
    `ADAPTACIÓN DEL MISMO POST A ${ratio}. Usa la imagen adjunta como referencia principal. Conserva el mismo contenido, texto visible, personas, producto, colores e identidad visual. Recompón y extiende la escena para el nuevo formato; no estires ni recortes elementos importantes. Mantén márgenes seguros y legibilidad. Genera una sola imagen en ${ratio}.`,
  ].filter(Boolean).join("\n\n");
}

export function ImageResizePanel({ panel, sourceTaskId, sourceIndex, sourceModelId, prompt }: ImageResizePanelProps) {
  const { data: details, error: detailsError } = useSWR<ImageDetails, Error>(
    panel === "details" || panel === "formats" ? `/api/image-tasks/${encodeURIComponent(sourceTaskId)}` : null,
    async (url: string) => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("No se pudo cargar el detalle.");
      return response.json();
    }, { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  const [backgroundModels, setBackgroundModels] = useState<Array<{ id: string; name: string }>>([]);
  const [backgroundModelId, setBackgroundModelId] = useState("");
  const [backgroundMessage, setBackgroundMessage] = useState("");
  const [backgroundResult, setBackgroundResult] = useState("");
  const [backgroundError, setBackgroundError] = useState("");
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const backgroundInFlight = useRef(false);

  useEffect(() => {
    let active = true;
    fetch("/api/images/remove-background", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { models?: Array<{ id: string; name: string }>; defaultModelId?: string; message?: string }) => {
        if (!active) return;
        setBackgroundModels(data.models ?? []);
        setBackgroundModelId(data.defaultModelId ?? "");
        setBackgroundMessage(data.message ?? "");
      })
      .catch(() => { if (active) setBackgroundMessage("No se pudo consultar los modelos de OpenRouter."); });
    return () => { active = false; };
  }, []);

  async function removeBackground() {
    if (backgroundInFlight.current || !backgroundModelId) return;
    backgroundInFlight.current = true;
    setBackgroundBusy(true);
    setBackgroundError("");
    try {
      const response = await fetch("/api/images/remove-background", {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ source: { type: "task", taskId: sourceTaskId, index: sourceIndex }, modelId: backgroundModelId }),
      });
      const data = await response.json() as { imageUrl?: string; error?: string };
      if (!response.ok || !data.imageUrl) throw new Error(data.error || "No se pudo quitar el fondo.");
      setBackgroundResult(data.imageUrl);
      await revalidateImageTasks();
    } catch (cause) {
      setBackgroundError(cause instanceof Error ? cause.message : "No se pudo quitar el fondo.");
    } finally { backgroundInFlight.current = false; setBackgroundBusy(false); }
  }

  const compatibleModels = IMAGE_CAPABILITIES_LIST.filter((model) =>
    hasActiveModelApi(model) && model.media_slots.some((slot) => slot.kind === "image") && supportedFormats(model).length > 0
  );
  const [modelId, setModelId] = useState(() =>
    compatibleModels.some((model) => model.id === sourceModelId) ? sourceModelId! : compatibleModels[0]?.id ?? ""
  );
  const [formats, setFormats] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const model = compatibleModels.find((item) => item.id === modelId) ?? (!modelId ? compatibleModels[0] : undefined);
  const modelFormats = model ? supportedFormats(model) : [];
  const remaining = formats.filter((format) => !submitted[format]);
  const sourceModelName = IMAGE_CAPABILITIES_LIST.find((item) => item.id === sourceModelId)?.label ?? sourceModelId ?? "No disponible";

  function changeModel(id: string) {
    setModelId(id);
    setFormats([]);
    setSubmitted({});
    setError("");
  }

  function toggleFormat(format: string) {
    if (busy) return;
    setFormats((current) => current.includes(format) ? current.filter((value) => value !== format) : [...current, format]);
    setError("");
  }

  async function resize() {
    if (inFlight.current || !model || !remaining.length) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const failures: string[] = [];
    try {
      const slot = model.media_slots.find((item) => item.kind === "image" && item.required)
        ?? model.media_slots.find((item) => item.kind === "image");
      if (!slot) throw new Error("Este modelo no admite imágenes de referencia.");
      const sourcePrompt = cleanSourcePrompt(prompt ?? "");
      const prompts = remaining.map((ratio) => [ratio, adaptationPrompt(sourcePrompt, ratio)] as const);
      if (prompts.some(([, text]) => text.length > (model.prompt_max ?? 10000))) {
        throw new Error("El prompt original supera el límite del modelo elegido. Prueba otro modelo.");
      }
      setProgress("Preparando imagen de referencia…");
      const imageResponse = await fetch(`/api/download/${encodeURIComponent(sourceTaskId)}?index=${sourceIndex}`, { cache: "no-store" });
      if (!imageResponse.ok) throw new Error("No se pudo cargar la imagen original.");
      const image = await imageResponse.blob();
      if (!image.type.startsWith("image/") || image.size > 20 * 1024 * 1024) throw new Error("La imagen original no tiene un formato o tamaño válido.");

      for (const [position, [ratio, text]] of prompts.entries()) {
        setProgress(`Enviando ${ratio} (${position + 1}/${prompts.length})…`);
        const body = new FormData();
        body.append("prompt", text);
        body.append("original_prompt", details?.original ?? "");
        body.append("model_id", model.id);
        body.append("size_aspect", ratio);
        body.append("size_resolution", model.size_ui?.default_resolution
          ?? String(model.custom_fields.find((field) => field.id === "resolution")?.default ?? ""));
        body.append("field_values", "{}");
        body.append(`slot_${slot.id}`, image, "imagen-original.png");
        try {
          const response = await fetch("/api/generate-image", {
            method: "POST",
            headers: { "Idempotency-Key": crypto.randomUUID() },
            body,
          });
          const result = await response.json().catch(() => ({})) as { task_id?: string; error?: string };
          if (!response.ok || !result.task_id) throw new Error(result.error || `No se pudo enviar ${ratio}.`);
          setSubmitted((current) => ({ ...current, [ratio]: result.task_id! }));
          await revalidateImageTasks();
        } catch (cause) {
          failures.push(`${ratio}: ${cause instanceof Error ? cause.message : "No se pudo enviar."}`);
        }
      }
      if (failures.length) setError(`Algunos formatos no se enviaron. ${failures.join(" · ")}`);
      else setProgress("Formatos enviados. Puedes seguir el resultado en la galería.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron crear las adaptaciones.");
      setProgress("");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 text-white">
      {panel === "details" && <section>
        <h2 className="text-xs font-semibold text-white/65">Modelo usado</h2>
        <p className="mt-1 text-sm font-semibold">{sourceModelName}</p>
        <ImageDetailsPanel data={details} error={detailsError} prompt={prompt} />
      </section>}

      {panel === "background" && <section>
        <div className="flex items-center gap-2 text-brand"><Eraser className="h-4 w-4" /><h2 className="text-base font-bold">Quitar fondo</h2></div>
        <p className="mt-2 text-xs leading-relaxed text-white/55">GPT Image de OpenRouter creará una copia PNG transparente. Se conserva el original y la edición puede tener costo.</p>
        {backgroundModels.length > 0 ? <>
          <label htmlFor="background-model" className="mt-4 block text-xs font-semibold text-white/75">Modelo de OpenRouter</label>
          <ModelDialog id="background-model" media="imagen" label="Modelo para quitar fondo" className="mt-2 h-11 w-full"
            models={namedModels(backgroundModels, "openrouter")} selectedId={backgroundModelId} disabled={backgroundBusy}
            onSelect={setBackgroundModelId} hint="Modelos compatibles con la eliminación de fondos." />
          <button type="button" disabled={backgroundBusy} onClick={() => void removeBackground()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
            {backgroundBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eraser className="h-4 w-4" />}{backgroundBusy ? "Quitando fondo…" : "Quitar fondo con GPT"}
          </button>
        </> : <p className="mt-3 text-xs leading-relaxed text-white/50">{backgroundMessage || "Buscando modelos GPT compatibles…"}</p>}
        {backgroundError && <p role="alert" className="mt-3 text-xs leading-relaxed text-amber-300">{backgroundError}</p>}
        {backgroundResult && <div className="mt-4 overflow-hidden rounded-xl border border-white/15"><div className="grid min-h-44 place-items-center bg-[linear-gradient(45deg,#242424_25%,transparent_25%,transparent_75%,#242424_75%),linear-gradient(45deg,#242424_25%,transparent_25%,transparent_75%,#242424_75%)] bg-[length:24px_24px] bg-[position:0_0,12px_12px] p-3"><img src={backgroundResult} alt="Imagen con fondo transparente" className="max-h-52 object-contain" /></div><a href={backgroundResult} download="imagen-sin-fondo.png" className="flex items-center justify-center gap-2 border-t border-white/15 px-3 py-2.5 text-xs text-white/80 hover:bg-white/5"><Download className="h-3.5 w-3.5" />Descargar PNG</a></div>}
      </section>}

      {panel === "formats" && <section>
        <div className="flex items-center gap-2 text-brand"><WandSparkles className="h-4 w-4" /><h2 className="text-base font-bold">Adaptar a otros formatos</h2></div>
        <p className="mt-2 text-xs leading-relaxed text-white/55">Se creará una copia por cada formato elegido. Cada copia puede tener costo en la API seleccionada.</p>

        <label htmlFor="resize-model" className="mt-4 block text-xs font-semibold text-white/75">Modelo para adaptar</label>
        <ModelDialog id="resize-model" media="imagen" label="Modelo para adaptar" className="mt-2 h-11 w-full"
          models={compatibleModels} selectedId={model?.id ?? ""} onSelect={changeModel} disabled={busy}
          placeholder="Sin modelos compatibles" hint="Modelos que admiten una imagen de referencia para adaptar el formato." />
        <p className="mt-2 text-[11px] text-white/45">Solo aparecen modelos que admiten una imagen de referencia y proporciones definidas.</p>
        {model && !["openrouter", "google-ai-studio", "google-vertex"].includes(model.provider ?? "freepik") && <p className="mt-2 text-[11px] leading-relaxed text-white/45">Si este modelo exige una URL, la referencia se enviará mediante un enlace temporal protegido del servidor.</p>}

        <p className="mt-4 text-xs font-semibold text-white/75">Formatos de salida</p>
        <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(85px,1fr))] gap-2" role="group" aria-label="Formatos de salida">
          {modelFormats.map(([format, label]) => {
            const selected = formats.includes(format);
            return <button
              key={format}
              type="button"
              aria-label={`Formato ${label}`}
              aria-pressed={selected}
              disabled={busy}
              onClick={() => toggleFormat(format)}
              className={`flex min-h-11 flex-wrap items-center justify-center gap-1 rounded-xl border px-1 py-1 text-xs transition-colors disabled:opacity-50 ${selected ? "border-brand bg-brand/10 text-brand" : "border-white/15 bg-white/[.03] text-white/75 hover:border-white/35"}`}
            >
              {selected && <Check className="h-3.5 w-3.5" />}<FormatIcon ratio={format} /><span>{label}</span>
            </button>;
          })}
        </div>

        <button
          type="button"
          disabled={busy || remaining.length === 0 || !model}
          onClick={() => void resize()}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? "Enviando formatos…" : remaining.length ? `Generar ${remaining.length} ${remaining.length === 1 ? "formato" : "formatos"}` : formats.length ? "Formatos enviados" : "Elige formatos"}
        </button>
        {progress && <p role="status" className="mt-3 text-xs text-brand">{progress}</p>}
        {error && <p role="alert" className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-amber-300"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</p>}
      </section>}
    </div>
  );
}
