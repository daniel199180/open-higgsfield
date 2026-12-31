import { photoHash } from "@/lib/photo-storage";
import { OpenRouterBudgetError, OpenRouterInputError } from "@/providers/openrouter-errors";
import { requireAdminRequest } from "@/lib/api-security";
import { generationChatInput } from "@/lib/generation-chat-input";
import { originalGenerationPrompt } from "@/lib/prompt-history";
import { generationEndpoint } from "@/lib/generation-request";
import { normalizeImageReference } from "@/lib/media-upload";
import { NextRequest, NextResponse } from "next/server";
import { getImageAdapter } from "@/models/adapters/image";
import { getEditVariant, imageOutputRatios, providerImageAspect, requiresImageAspectRatio, withImageQuality } from "@/models/capabilities/image-helpers";
import { findCapability } from "@/providers/catalog";
import type { ImageModelCapability } from "@/models/capabilities/image";
import { saveInputLocally } from "@/lib/upload";
import { providerImageReference } from "@/lib/image-reference";
import { submitGeneration } from "@/lib/generation-service";
import { publicErrorMessage } from "@/lib/public-error";
import type { CanonicalParams, CanonicalMediaInputs } from "@/models/canonical";
import { attachCarouselTask, prepareCarouselSlide } from "@/social/carousel-server";
import { brandForGeneration, purposeSchema } from "@/social/visual-references";
import { brandIdentityPrompt } from "@/social/brand";
import { attachBrandImageReferences, attachCharacterImageReferences } from "@/social/references";
import { characterIdentityPrompt, characterSnapshot } from "@/social/characters";
import type { BrandSystem, Character, CharacterSnapshot } from "@/social/types";
import { workflowStore } from "@/workflows/store";
import { WorkflowError } from "@/workflows/types";
import { requireCompany } from "@/library/server";
import { isCarouselModel } from "@/social/carousel-models";
import { attachPoseImageReference, resolvePoseSelection } from "@/poses/server";
import { poseDirections } from "@/poses/types";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  return generationEndpoint(req, generate);
}
async function generate(req: NextRequest) {
    const denied = await requireAdminRequest(); if (denied) return denied;
  const form = await req.formData();

  // ── Model lookup ──────────────────────────────────────────────────────────
  const modelId = String(form.get("model_id") ?? "").trim();
  const caps = await findCapability("image", modelId);
  if (!caps) {
    return NextResponse.json({ error: `ERR_UNKNOWN_IMAGE_MODEL: ${modelId}` }, { status: 400 });
  }
  const imageCaps = caps as ImageModelCapability;
  let selectedPose: ReturnType<typeof resolvePoseSelection>;
  try { selectedPose = resolvePoseSelection(form.get("pose")); }
  catch (error) { return NextResponse.json({ error: error instanceof WorkflowError ? error.message : "Pose inválida." }, { status: 400 }); }

  const adapter = (caps.provider ?? "freepik") === "freepik" ? getImageAdapter(modelId) : undefined;
  if ((caps.provider ?? "freepik") === "freepik" && !adapter) {
    return NextResponse.json({ error: `ERR_NO_ADAPTER: ${modelId}` }, { status: 400 });
  }

  // ── Build canonical params ────────────────────────────────────────────────
  const requestedAspect = String(form.get("size_aspect") ?? "").trim();
  const upstreamAspect = providerImageAspect(imageCaps, requestedAspect);
  const carouselProjectId = String(form.get("social_project_id") ?? "");
  const carouselSlideId = String(form.get("social_slide_id") ?? "");
  if (Boolean(carouselProjectId) !== Boolean(carouselSlideId)) return NextResponse.json({ error: "Indica el carrusel y su diapositiva." }, { status: 400 });
  if (carouselProjectId && !isCarouselModel(imageCaps)) {
    return NextResponse.json({ error: "Para carruseles selecciona GPT Image de OpenAI, GPT Image o Nano Banana de OpenRouter, o un modelo de imagen de APIMart." }, { status: 400 });
  }
  let prompt = String(form.get("prompt") ?? "").trim();
  const chat = await generationChatInput(form, "image", [...imageCaps.media_slots, ...(getEditVariant(imageCaps)?.slots ?? [])]);
  if (chat instanceof NextResponse) return chat;
  const brief = form.get("post_brief");
  const originalPrompt = form.get("post_background") === "1" && typeof brief === "string"
    ? brief.trim().slice(0, 10000) : originalGenerationPrompt(prompt, form.get("original_prompt"), form.get("before_improvement"));
  let brand: BrandSystem | undefined;
  let character: CharacterSnapshot | undefined;
  let companyId: string | undefined;
  if (carouselProjectId) {
    if (!/^[0-9a-f-]{36}$/i.test(carouselProjectId) || !/^[0-9a-f-]{36}$/i.test(carouselSlideId)) return NextResponse.json({ error: "Identificador de carrusel inválido." }, { status: 400 });
    try {
      const slide = await prepareCarouselSlide(carouselProjectId, carouselSlideId, modelId, requestedAspect, String(form.get("size_resolution") ?? ""), imageCaps);
      prompt = slide.prompt;
      brand = slide.brand;
      character = slide.character;
      companyId = slide.companyId;
    } catch (error) {
      return NextResponse.json({ error: error instanceof WorkflowError ? error.message : "No se pudo preparar la diapositiva." }, { status: error instanceof WorkflowError ? error.status : 500 });
    }
  } else if (form.has("brand_id")) {
    const brandId = String(form.get("brand_id") ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(brandId)) return NextResponse.json({ error: "Identificador de sistema de diseño inválido." }, { status: 400 });
    brand = await workflowStore().read<BrandSystem>(`brand:${brandId}`);
    if (!brand) return NextResponse.json({ error: "El sistema de diseño ya no está disponible." }, { status: 404 });
    const purpose = purposeSchema.safeParse(form.get("reference_purpose") ?? "general");
    if (!purpose.success) return NextResponse.json({ error: "Tipo de publicación inválido." }, { status: 400 });
    brand = brandForGeneration(brand, "post", purpose.data);
    // Post backgrounds receive the real logo as a separate layer during export.
    if (form.get("post_background") === "1") {
      brand = { ...brand, logoAssetIds: [], logoAssetId: undefined, logoVectorAssetId: undefined };
    }
    prompt = [prompt, brandIdentityPrompt(brand, requestedAspect, upstreamAspect)].filter(Boolean).join("\n\n");
  }
  if (!carouselProjectId) {
    try { companyId = await requireCompany(String(form.get("company_id") ?? "") || undefined); }
    catch (error) { return NextResponse.json({ error: error instanceof WorkflowError ? error.message : "Carpeta inválida." }, { status: error instanceof WorkflowError ? error.status : 400 }); }
  }
  if (!carouselProjectId && form.has("character_id")) {
    const characterId = String(form.get("character_id") ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(characterId)) return NextResponse.json({ error: "Identificador de personaje inválido." }, { status: 400 });
    const saved = await workflowStore().read<Character>(`character:${characterId}`);
    if (!saved || saved.archivedAt) return NextResponse.json({ error: "El personaje ya no está disponible." }, { status: 404 });
    character = characterSnapshot(saved);
  }
  if (character && !carouselProjectId) prompt = [prompt, characterIdentityPrompt(character)].filter(Boolean).join("\n\n");
  if (selectedPose) prompt = [prompt, poseDirections(selectedPose)].filter(Boolean).join("\n\n");
  if (caps.prompt_required && !prompt) {
    return NextResponse.json({ error: "ERR_PROMPT_REQUIRED" }, { status: 400 });
  }
  if (prompt.length > (caps.prompt_max ?? 10000)) return NextResponse.json({ error: "ERR_PROMPT_TOO_LONG" }, { status: 400 });

  let fieldValues: Record<string, unknown> = {};
  try { fieldValues = JSON.parse(String(form.get("field_values") ?? "{}")); } catch { }
  // Saved carousel settings can outlive a provider catalog change. Do not send
  // stale controls (for example APIMart quality/resolution) to a new endpoint.
  if (carouselProjectId) {
    const allowed = new Set(["n", "seed", ...imageCaps.custom_fields.map(field => field.id)]);
    fieldValues = Object.fromEntries(Object.entries(fieldValues).filter(([key]) => allowed.has(key)));
    // A carousel is a sequence of distinct pages. A batch here would create
    // competing variants of one page and break the cover-reference chain.
    fieldValues.n = 1;
  }

  fieldValues = withImageQuality(imageCaps, fieldValues);

  const supportedAspects = imageOutputRatios(imageCaps).map(([value]) => value);
  if (requiresImageAspectRatio(imageCaps) && !requestedAspect) {
    return NextResponse.json({ error: "ERR_IMAGE_ASPECT_RATIO_REQUIRED" }, { status: 400 });
  }
  if (requestedAspect && requiresImageAspectRatio(imageCaps) && !supportedAspects.includes(requestedAspect)) {
    return NextResponse.json({ error: "ERR_INVALID_IMAGE_ASPECT_RATIO" }, { status: 400 });
  }

  if (requestedAspect === "4:5" && upstreamAspect !== requestedAspect) delete fieldValues.aspect_ratio;
  const params: CanonicalParams = {
    model_id: modelId,
    prompt,
    aspect_ratio: upstreamAspect,
    resolution: String(form.get("size_resolution") ?? imageCaps.size_ui?.default_resolution ?? ""),
    seed: Number.isFinite(Number(fieldValues.seed)) ? Number(fieldValues.seed) : undefined,
    field_values: fieldValues,
  };

  const manualInputs = new Set(form.values());
  const photoReferences = [];
  try {
    await attachBrandImageReferences(form, imageCaps, brand);
    if (character) {
      // Character identity is provider-neutral. Always send the saved visual
      // references; a provider-specific identifier must never be required to
      // generate a character.
      await attachCharacterImageReferences(form, imageCaps, character);
    }
    if (selectedPose) await attachPoseImageReference(form, imageCaps, selectedPose);
  } catch (error) {
    return NextResponse.json({ error: error instanceof WorkflowError ? error.message : "No se pudieron preparar las referencias visuales." }, { status: error instanceof WorkflowError ? error.status : 500 });
  }

  // ── Slot processing ───────────────────────────────────────────────────────
  const media: CanonicalMediaInputs = {};
  const slotLocalUrls: Record<string, string[]> = {};

  // Determine active slots — check both base media_slots and edit_variant slots
  const allSlotIds = [
    ...caps.media_slots.map((s) => s.id),
    ...(imageCaps.has_edit_variant ? ["reference_images"] : []),
  ];

  try {
  for (const slotId of new Set(allSlotIds)) {
    const files: File[] = [];
    const formEntries = form.getAll(`slot_${slotId}`);
    for (const entry of formEntries) {
      if (entry instanceof File && entry.size > 0) files.push(entry);
    }
    if (files.length === 0) continue;

    const slot = caps.media_slots.find((s) => s.id === slotId);
    const converted: string[] = [];
    for (const file of slot && !slot.multiple ? files.slice(0, 1) : files) {
      const original = Buffer.from(await file.arrayBuffer());
      const normalized = await normalizeImageReference(original);
      const localUrl = await saveInputLocally(normalized.data, normalized.extension);
      photoReferences.push({ url: localUrl, automatic: !manualInputs.has(file), originalHash: photoHash(original) });
      slotLocalUrls[slotId] = [...(slotLocalUrls[slotId] ?? []), localUrl];
      const remoteUrl = await providerImageReference(caps.provider, normalized.data, normalized.mimeType, caps.provider_model_id);
      converted.push(remoteUrl);
    }

    media.images = {
      ...media.images,
      [slotId]: (slot?.multiple || (!slot && converted.length > 1))
        ? converted as unknown as string
        : converted[0],
    };
  }
  } catch (error) {
    const code = publicErrorMessage(error);
    const messages: Record<string, [number, string]> = {
      ERR_PUBLIC_REFERENCE_ORIGIN_REQUIRED: [503, "Este modelo necesita una URL HTTPS pública para leer las imágenes de referencia. Configura OPEN_HIGGSFIELD_APP_ORIGIN con el dominio accesible del servicio o elige un modelo que admita imágenes directas."],
      ERR_MEDIA_TOO_LARGE: [413, "Una imagen de referencia supera el tamaño permitido."],
      ERR_INVALID_MEDIA_TYPE: [400, "Una imagen de referencia tiene un formato no admitido."],
    };
    const [status, message] = messages[code] ?? ((error as NodeJS.ErrnoException).code === "ENOSPC"
      ? [507, "No hay espacio para preparar las referencias. No se envió la generación al proveedor."]
      : [500, "No se pudieron preparar las referencias. No se envió la generación al proveedor."]);
    return NextResponse.json({ error: message }, { status });
  }

  // Validate required slots
  for (const slot of caps.media_slots) {
    if (slot.required && (!media.images || !media.images[slot.id])) {
      return NextResponse.json({ error: `ERR_SLOT_REQUIRED: ${slot.label}` }, { status: 400 });
    }
  }

  // ── Submit ────────────────────────────────────────────────────────────────
  try {
    const taskId = await submitGeneration({
      mediaType: "image",
      companyId,
      modelId,
      capabilities: caps,
      params,
      media,
      reuseState: { ...chat, ...(requestedAspect === "4:5" ? { output_aspect_ratio: requestedAspect } : {}), fieldValues, slotLocalUrls, photoReferences, original_prompt: originalPrompt,
        ...(selectedPose ? { pose: { id: selectedPose.id, style: selectedPose.style, angle: selectedPose.angle } } : {}),
      },
    });
    if (carouselProjectId) await attachCarouselTask(carouselProjectId, carouselSlideId, taskId);
    return NextResponse.json({ task_id: taskId });
  } catch (err) {
    if (err instanceof OpenRouterBudgetError) return NextResponse.json(err.body, { status: err.status });
    if (err instanceof OpenRouterInputError) return NextResponse.json(err.body, { status: 400 });
    if (err instanceof WorkflowError) return NextResponse.json({ error: err.message }, { status: err.status });
    const msg = publicErrorMessage(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
