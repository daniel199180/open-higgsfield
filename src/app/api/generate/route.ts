import { photoHash } from "@/lib/photo-storage";
import { OpenRouterBudgetError, OpenRouterInputError } from "@/providers/openrouter-errors";
import { requireAdminRequest } from "@/lib/api-security";
import { generationChatInput } from "@/lib/generation-chat-input";
import { originalGenerationPrompt } from "@/lib/prompt-history";
import { generationEndpoint, generationReceipt } from "@/lib/generation-request";
import { NextRequest, NextResponse } from "next/server";
import { getVideoAdapter } from "@/models/adapters/video";
import { findCapability } from "@/providers/catalog";
import { submitGeneration } from "@/lib/generation-service";
import { requireCompany } from "@/library/server";
import { WorkflowError } from "@/workflows/types";
import { processImageUpload, processFileUpload, resolveUrl } from "@/lib/media-upload";
import { publicErrorMessage } from "@/lib/public-error";
import type { CanonicalParams, CanonicalMediaInputs } from "@/models/canonical";
import { workflowStore } from "@/workflows/store";
import { readAsset } from "@/workflows/assets";
import type { Character } from "@/social/types";
import { characterIdentityPrompt, characterSnapshot } from "@/social/characters";
import { referenceDirections, referenceProfile } from "@/models/video-references";
import { characterPhoto, prepareVideoReference, videoReferenceData, VideoReferenceError } from "@/lib/video-reference";
import { publishProviderInput } from "@/lib/provider-input";

export const runtime = "nodejs";
export const maxDuration = 180;

export async function GET(req: NextRequest) {
  return generationReceipt(req);
}

export async function POST(req: NextRequest) {
  return generationEndpoint(req, generate);
}
async function generate(req: NextRequest) {
    const denied = await requireAdminRequest(); if (denied) return denied;
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "No se pudo leer la carga. Vuelve a adjuntar el archivo. No se solicitó la generación." }, { status: 400 });
  let companyId: string | undefined;
  try { companyId = await requireCompany(String(form.get("company_id") ?? "") || undefined); }
  catch (error) { return NextResponse.json({ error: error instanceof WorkflowError ? error.message : "Carpeta inválida." }, { status: error instanceof WorkflowError ? error.status : 400 }); }

  // ── Parse canonical params from FormData ─────────────────────────────────
  const modelId = String(form.get("model_id") ?? "").trim();
  const caps = await findCapability("video", modelId);
  if (!caps) {
    return NextResponse.json({ error: `ERR_UNKNOWN_MODEL: ${modelId}` }, { status: 400 });
  }
  const adapter = (caps.provider ?? "freepik") === "freepik" ? getVideoAdapter(modelId) : undefined;
  if ((caps.provider ?? "freepik") === "freepik" && !adapter) {
    return NextResponse.json({ error: `ERR_NO_ADAPTER: ${modelId}` }, { status: 400 });
  }

  const settingsRaw = String(form.get("settings") ?? "{}");
  let settings: Record<string, unknown> = {};
  try { settings = JSON.parse(settingsRaw); } catch { }

  let prompt = String(form.get("prompt") ?? "").trim();
  const chat = await generationChatInput(form, "video", caps.media_slots);
  if (chat instanceof NextResponse) return chat;
  const originalPrompt = originalGenerationPrompt(prompt, form.get("original_prompt"), form.get("before_improvement"));
  const profile = referenceProfile(caps);
  const manualInputs = new Set(form.values());
  const photoReferences = [];
  const characterImages: string[] = [];
  let character: Character | undefined;
  if (form.has("character_id")) {
    const id = String(form.get("character_id") ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Identificador de personaje inválido." }, { status: 400 });
    character = await workflowStore().read<Character>(`character:${id}`);
    if (!character || character.archivedAt) return NextResponse.json({ error: "El personaje ya no está disponible." }, { status: 404 });
    if (profile && caps.media_slots.some(slot => slot.id === "input_references")) {
      characterImages.push(...new Set([character.coverAssetId, ...character.referenceAssetIds]));
    } else if (!caps.elements) {
      const slot = caps.media_slots.find(item => item.kind === "image" &&
        form.getAll(`file_${item.id}`).length + form.getAll(`url_${item.id}`).length < (item.multiple ? item.maxItems ?? Infinity : 1));
      if (!slot) return NextResponse.json({ error: "Este modelo no dispone de una entrada libre para el personaje. Elige otro modelo o quita la imagen que ocupa esa entrada." }, { status: 400 });
      const { asset, data } = await readAsset(character.coverAssetId);
      form.append(`file_${slot.id}`, new File([new Uint8Array(data)], "character-cover.png", { type: asset.mime }));
    }
    prompt = [prompt, characterIdentityPrompt(characterSnapshot(character))].filter(Boolean).join("\n\n");
  }
  if (caps.prompt_required && !prompt) {
    return NextResponse.json({ error: "ERR_PROMPT_REQUIRED" }, { status: 400 });
  }
  const promptMax = caps.prompt_max ?? 2500;
  if (prompt && prompt.length > promptMax) {
    return NextResponse.json({ error: "ERR_PROMPT_TOO_LONG" }, { status: 400 });
  }

  // Build canonical params from settings
  const fieldValues = (settings.fieldValues as Record<string, unknown>) ?? {};
  const variant = form.get("variant_id");
  const selectedVariant = profile && variant === "" ? null : variant;
  const canonicalParams: CanonicalParams = {
    model_id: modelId,
    prompt,
    negative_prompt: caps.negative_prompt ? String(settings.negativePrompt ?? "").trim() || undefined : undefined,
    duration: caps.duration ? String(settings.duration ?? (caps.duration as { default?: string }).default ?? "") : undefined,
    aspect_ratio: caps.aspect_ratio ? String(settings.aspectRatio ?? "") || undefined : undefined,
    resolution: caps.resolution_variant ? String(selectedVariant ?? caps.resolution_variant.default ?? "") || undefined : undefined,
    size: String(settings.size ?? "") || undefined,
    cfg_scale: caps.cfg_scale ? Number(settings.cfgScale ?? 0.5) : undefined,
    seed: (() => { const s = parseInt(String(settings.seed ?? "-1"), 10); return !isNaN(s) && s !== -1 ? s : undefined; })(),
    style: caps.style ? String(settings.style ?? "") || undefined : undefined,
    expand_prompt: caps.prompt_expansion ? Boolean(settings.expandPrompt) : undefined,
    shot_type: caps.shot_type ? String(settings.shotType ?? "") || undefined : undefined,
    field_values: fieldValues,
  };

  // ── Validate params against capabilities ─────────────────────────────────
  const validationErrors = adapter?.validate(modelId, canonicalParams, caps) ?? [];
  if (validationErrors.length > 0) {
    return NextResponse.json({ error: validationErrors[0] }, { status: 400 });
  }

  // ── Process media uploads ────────────────────────────────────────────────
  const images: Record<string, string> = {};
  const slotLocalUrls: Record<string, string[]> = {};
  const referenceImageUrls: string[] = [];
  let videoUrl: string | undefined;
  let audioUrl: string | undefined;
  const referenceVideoUrls: string[] = [];
  const referenceAudioUrls: string[] = [];
  let videoSeconds = 0;

  if (caps.provider === "openrouter" || caps.provider === "apimart") {
    const used = caps.media_slots.filter(slot => form.has(`file_${slot.id}`) || form.has(`url_${slot.id}`));
    if ((characterImages.length || used.some(slot => slot.type === "reference")) && used.some(slot => slot.id === "start_image" || slot.id === "end_image")) {
      return NextResponse.json({ error: "Elige fotogramas o archivos de referencia por separado para que el modelo use todos los adjuntos." }, { status: 400 });
    }
  }

  for (const slot of caps.media_slots) {
    const files = form.getAll(`file_${slot.id}`).filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
    const urls = form.getAll(`url_${slot.id}`).filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
    const entries: Array<{ file?: File; url?: string }> = [...files.map((file) => ({ file })), ...urls.map((url) => ({ url: url.trim() }))];
    const extraImages = slot.id === "input_references" ? characterImages.length : 0;
    if (slot.maxItems !== undefined && entries.length + extraImages > slot.maxItems) {
      return NextResponse.json({ error: `El límite de «${slot.label}» es de ${slot.maxItems} archivos.` }, { status: 400 });
    }
    if (files.some(file => file.type && !file.type.startsWith(`${slot.kind}/`))) {
      return NextResponse.json({ error: `El tipo de archivo no corresponde a «${slot.label}».` }, { status: 400 });
    }
    const selectedEntries = slot.multiple ? entries : entries.slice(0, 1);
    const resolvedUrls: string[] = [];

    for (const entry of selectedEntries) {
      let url = "";
      try {
        if (profile && slot.kind === "video" && slot.type === "reference") {
          const source = entry.file ? Buffer.from(await entry.file.arrayBuffer()) : await videoReferenceData(entry.url!);
          const clip = await prepareVideoReference(source, profile, videoSeconds);
          videoSeconds += clip.seconds;
          url = await publishProviderInput(clip.data, "video/mp4");
        } else if (entry.file) {
          const buf = Buffer.from(await entry.file.arrayBuffer());
          if (slot.kind === "image") {
            const result = await processImageUpload(buf);
            (slotLocalUrls[slot.id] ??= []).push(result.localUrl);
            photoReferences.push({ url: result.localUrl, automatic: !manualInputs.has(entry.file) ||
              (slot.id === form.get("brand_logo_slot") && entry.file === files.at(-1)), originalHash: photoHash(buf) });
            url = result.remoteUrl;
          } else {
            const mimeType = entry.file.type || (slot.kind === "video" ? "video/mp4" : "application/octet-stream");
            const result = await processFileUpload(buf, entry.file.name, mimeType);
            url = result.remoteUrl;
          }
        } else if (entry.url) {
          url = (await resolveUrl(entry.url)).remoteUrl;
          if (slot.kind === "image" && /^\/api\/(uploaded|workflows\/assets|download)\//.test(entry.url)) {
            photoReferences.push({ url: entry.url, automatic: form.getAll("brand_logo_url").includes(entry.url) });
            if (entry.url.startsWith("/api/uploaded/")) (slotLocalUrls[slot.id] ??= []).push(entry.url);
          }
        }
      } catch (error) {
        if (error instanceof VideoReferenceError) return NextResponse.json({ error: error.message }, { status: 400 });
        if (error instanceof Error && error.message === "ERR_PUBLIC_REFERENCE_ORIGIN_REQUIRED") throw error;
        return NextResponse.json({ error: entry.file ? "No se pudo procesar el archivo de referencia." : "La URL de referencia no es válida o no está disponible." }, { status: 400 });
      }
      if (url) resolvedUrls.push(url);
    }

    if (profile && extraImages) {
      try {
        for (const id of characterImages) {
          const { data } = await readAsset(id);
          photoReferences.push({ url: `/api/workflows/assets/${id}`, automatic: true });
          resolvedUrls.push(await publishProviderInput(await characterPhoto(data, profile), "image/jpeg"));
        }
      } catch {
        return NextResponse.json({ error: "No se pudo preparar una foto del personaje. Revisa sus referencias guardadas." }, { status: 400 });
      }
    }
    if (resolvedUrls.length > 0) {
      if (slot.kind === "video") {
        if (slot.type === "reference" || slot.multiple) referenceVideoUrls.push(...resolvedUrls);
        else videoUrl = resolvedUrls[0];
      } else if (slot.kind === "audio") {
        if (slot.type === "reference" || slot.multiple) referenceAudioUrls.push(...resolvedUrls);
        else audioUrl = resolvedUrls[0];
      } else {
        if (slot.type === "reference" || slot.multiple) referenceImageUrls.push(...resolvedUrls);
        else images[slot.id] = resolvedUrls[0];
      }
    } else if (slot.required) {
      return NextResponse.json({ error: `Falta el adjunto obligatorio «${slot.label}».` }, { status: 400 });
    }
  }

  if (profile) {
    const directions = referenceDirections(referenceImageUrls.length, characterImages.length, referenceVideoUrls.length, referenceAudioUrls.length, prompt);
    const combined = [prompt, directions].filter(Boolean).join("\n\n");
    const counts = { Image: referenceImageUrls.length, Video: referenceVideoUrls.length, Audio: referenceAudioUrls.length };
    for (const [tag, kind, number] of combined.matchAll(/@(Image|Video|Audio)(\d+)\b/g)) {
      if (Number(number) < 1 || Number(number) > counts[kind as keyof typeof counts]) {
        return NextResponse.json({ error: `Falta el archivo para ${tag}. Revisa los adjuntos o corrige la etiqueta en el prompt.` }, { status: 400 });
      }
    }
    if (combined.length > promptMax) return NextResponse.json({ error: `El texto con las indicaciones del personaje y las referencias supera los ${promptMax} caracteres. Acorta el prompt.` }, { status: 400 });
    canonicalParams.prompt = combined;
  }

  // ── Handle elements ──────────────────────────────────────────────────────
  const elementsPayload: Array<{ frontal_image_url?: string; reference_image_urls?: string[] }> = [];
  if (caps.elements) {
    if (character) {
      try {
        const urls = await Promise.all(character.referenceAssetIds.map(async id => {
          const { data } = await readAsset(id);
          return (await processImageUpload(data)).remoteUrl;
        }));
        elementsPayload.push({ frontal_image_url: urls[0], reference_image_urls: urls.slice(1) });
      } catch { return NextResponse.json({ error: "No se pudieron preparar las referencias del personaje." }, { status: 400 }); }
    }
    const elemCount = parseInt(String(form.get("elem_count") ?? "0"), 10);
    for (let i = 0; i < elemCount; i++) {
      const frontalFile = form.get(`file_elem_${i}_frontal`) as File | null;
      let frontalUrl = String(form.get(`url_elem_${i}_frontal`) ?? "").trim();

      if (frontalFile && frontalFile.size > 0) {
        const buf = Buffer.from(await frontalFile.arrayBuffer());
        const result = await processImageUpload(buf);
        frontalUrl = result.remoteUrl;
      } else if (frontalUrl.startsWith("/api/uploaded/")) {
        try { frontalUrl = (await resolveUrl(frontalUrl)).remoteUrl; } catch { frontalUrl = ""; }
      }

      const refCount = parseInt(String(form.get(`elem_${i}_ref_count`) ?? "0"), 10);
      const refUrls: string[] = [];
      for (let j = 0; j < refCount; j++) {
        const refFile = form.get(`file_elem_${i}_ref_${j}`) as File | null;
        let refUrl = String(form.get(`url_elem_${i}_ref_${j}`) ?? "").trim();
        if (refFile && refFile.size > 0) {
          const buf = Buffer.from(await refFile.arrayBuffer());
          const result = await processImageUpload(buf);
          refUrl = result.remoteUrl;
        } else if (refUrl.startsWith("/api/uploaded/")) {
          try { refUrl = (await resolveUrl(refUrl)).remoteUrl; } catch { refUrl = ""; }
        }
        if (refUrl) refUrls.push(refUrl);
      }

      const elem: { frontal_image_url?: string; reference_image_urls?: string[] } = {};
      if (frontalUrl) elem.frontal_image_url = frontalUrl;
      if (refUrls.length > 0) elem.reference_image_urls = refUrls;
      if (frontalUrl || refUrls.length > 0) elementsPayload.push(elem);
    }
  }

  const media: CanonicalMediaInputs = {
    images: Object.keys(images).length > 0 ? images : undefined,
    reference_images: referenceImageUrls.length > 0 ? referenceImageUrls : undefined,
    video: videoUrl,
    audio: audioUrl,
    reference_videos: referenceVideoUrls.length > 0 ? referenceVideoUrls : undefined,
    reference_audios: referenceAudioUrls.length > 0 ? referenceAudioUrls : undefined,
    elements: elementsPayload.length > 0 ? elementsPayload : undefined,
  };

  // ── Submit through the selected provider ─────────────────────────────────
  try {
    const taskId = await submitGeneration({
      mediaType: "video",
      companyId,
      modelId,
      capabilities: caps,
      params: canonicalParams,
      media,
      reuseState: { ...chat, settings, slotLocalUrls, photoReferences, original_prompt: originalPrompt },
    });
    return NextResponse.json({ task_id: taskId });
  } catch (err) {
    if (err instanceof OpenRouterBudgetError) return NextResponse.json(err.body, { status: err.status });
    if (err instanceof OpenRouterInputError) return NextResponse.json(err.body, { status: 400 });
    const msg = publicErrorMessage(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
