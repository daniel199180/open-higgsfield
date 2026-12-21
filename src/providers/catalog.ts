import { IMAGE_CAPABILITIES_LIST } from "@/models/capabilities/image";
import { VIDEO_CAPABILITIES } from "@/models/capabilities/video";
import type { CustomFieldCapability, MediaSlotCapability, ModelCapabilities } from "@/models/capabilities/types";
import { expandApiMarketConnections, getConnectionForProvider, getStoredConnections, type ProviderConnection } from "@/lib/connection-store";
import { listApiMarketTools } from "@/providers/api-market-client";
import { OPENAI_EDIT_MODELS, OPENAI_IMAGE_SIZES } from "@/lib/openai-edit-models";
import { openAIModelIds } from "./openai-models";
import { providerFetch } from "./secure-fetch";
import { isCarouselProviderModel } from "@/social/carousel-models";
import type { ProviderId } from "./types";
import { createHash } from "node:crypto";
import { referenceProfile } from "@/models/video-references";

type MediaType = "image" | "video";

type CatalogCacheEntry = { value?: ModelCapabilities[]; expires: number; staleUntil: number; pending?: Promise<ModelCapabilities[]> };
const catalogGlobal = globalThis as typeof globalThis & { __providerCatalogCache?: Map<string, CatalogCacheEntry> };
const catalogCache = catalogGlobal.__providerCatalogCache ??= new Map<string, CatalogCacheEntry>();
const CATALOG_TTL = 60_000;
const CATALOG_STALE_TTL = 10 * 60_000;

async function cachedCatalog(connection: ProviderConnection, mediaType: MediaType, load: () => Promise<ModelCapabilities[]>): Promise<ModelCapabilities[]> {
    // A digest prevents credentials from being retained in the cache key and changes whenever a connection is edited.
    const signature = createHash("sha256").update(JSON.stringify([connection.id, connection.provider, connection.config, connection.credentials, mediaType])).digest("hex");
    const now = Date.now();
    let entry = catalogCache.get(signature);
    if (entry?.value && now < entry.expires) return entry.value;
    if (!entry) {
        if (catalogCache.size >= 256) catalogCache.delete(catalogCache.keys().next().value!);
        entry = { expires: 0, staleUntil: 0 };
        catalogCache.set(signature, entry);
    }
    const current = entry;
    if (!current.pending) {
        current.pending = load().then(models => {
            if (models.length) { current.value = models; current.expires = Date.now() + CATALOG_TTL; current.staleUntil = Date.now() + CATALOG_STALE_TTL; }
            return models.length ? models : (Date.now() < current.staleUntil ? current.value ?? [] : []);
        }).catch(() => Date.now() < current.staleUntil ? current.value ?? [] : []).finally(() => { current.pending = undefined; });
    }
    if (current.value && now < current.staleUntil) return current.value;
    return current.pending;
}

function runtimeId(provider: string, mediaType: MediaType, connectionId: string, upstreamId: string): string {
    return `${provider}:${mediaType}:${encodeURIComponent(connectionId)}:${encodeURIComponent(upstreamId)}`;
}

function baseCapability(input: Partial<ModelCapabilities> & Pick<ModelCapabilities, "id" | "label" | "group">): ModelCapabilities {
    return {
        id: input.id,
        label: input.label,
        family: input.family ?? input.group,
        variant: input.variant ?? "",
        group: input.group,
        category: input.category,
        provider: input.provider,
        provider_model_id: input.provider_model_id,
        provider_connection_id: input.provider_connection_id,
        provider_mode: input.provider_mode,
        prompt_required: input.prompt_required ?? true,
        prompt_supported: input.prompt_supported ?? true,
        prompt_max: input.prompt_max,
        duration: input.duration ?? false,
        aspect_ratio: input.aspect_ratio ?? false,
        size: input.size ?? false,
        resolution_variant: input.resolution_variant ?? false,
        variant_overrides: input.variant_overrides,
        negative_prompt: input.negative_prompt ?? false,
        cfg_scale: input.cfg_scale ?? false,
        style: input.style ?? false,
        shot_type: input.shot_type ?? false,
        prompt_expansion: input.prompt_expansion ?? false,
        elements: input.elements ?? false,
        media_slots: input.media_slots ?? [],
        custom_fields: input.custom_fields ?? [],
        sort_key: input.sort_key ?? 1000,
    };
}

function fieldOptions(value: unknown): string[] {
    if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
    if (!value || typeof value !== "object") return [];
    const descriptor = value as { values?: unknown[]; options?: unknown[] };
    const options = descriptor.values ?? descriptor.options;
    return Array.isArray(options) ? options.filter((item): item is string => typeof item === "string") : [];
}

function numericField(value: unknown): number | undefined {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (!value || typeof value !== "object") return undefined;
    const record = value as Record<string, unknown>;
    for (const key of ["max", "maximum", "max_length", "maxLength"]) {
        if (typeof record[key] === "number" && Number.isFinite(record[key])) return record[key] as number;
    }
    return undefined;
}

function numericBounds(value: unknown, fallbackMin: number, fallbackMax: number): { min: number; max: number } {
    if (!value || typeof value !== "object") return { min: fallbackMin, max: fallbackMax };
    const record = value as Record<string, unknown>;
    const min = typeof record.min === "number" && Number.isFinite(record.min) ? record.min : fallbackMin;
    const max = typeof record.max === "number" && Number.isFinite(record.max) ? record.max : fallbackMax;
    return { min: Math.min(min, max), max: Math.max(min, max) };
}

function hasParameter(parameters: Record<string, unknown>, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(parameters, key);
}

function appendImageParameterFields(fields: CustomFieldCapability[], supported: Record<string, unknown>): void {
    const selects: Array<[string, string]> = [
        ["quality", "Calidad"],
        ["complexity", "Complejidad"],
        ["output_format", "Formato de salida"],
        ["background", "Fondo"],
    ];
    for (const [id, label] of selects) {
        const options = fieldOptions(supported[id]);
        if (options.length) fields.push({ id, label, type: "select", options, default: options[0] });
    }
    if (hasParameter(supported, "n")) {
        const bounds = numericBounds(supported.n, 1, 1);
        fields.push({ id: "n", label: "Imágenes", type: "number", default: bounds.min, minimum: bounds.min, maximum: bounds.max });
    }
    if (hasParameter(supported, "output_compression")) {
        const bounds = numericBounds(supported.output_compression, 0, 100);
        fields.push({ id: "output_compression", label: "Compresión", type: "number", default: bounds.max, minimum: bounds.min, maximum: bounds.max });
    }
    if (hasParameter(supported, "frame_count")) {
        const bounds = numericBounds(supported.frame_count, 2, 64);
        fields.push({ id: "frame_count", label: "Fotogramas del GIF", type: "number", default: bounds.min, minimum: bounds.min, maximum: bounds.max });
    }
    if (hasParameter(supported, "frame_duration_ms")) {
        const bounds = numericBounds(supported.frame_duration_ms, 20, 2000);
        fields.push({ id: "frame_duration_ms", label: "Duración del fotograma GIF (ms)", type: "number", default: bounds.min, minimum: bounds.min, maximum: bounds.max });
    }
}

function openRouterHeaders(connection: ProviderConnection): Record<string, string> {
    const headers: Record<string, string> = { Authorization: `Bearer ${connection.credentials.apiKey}` };
    if (connection.config.httpReferer) headers["HTTP-Referer"] = connection.config.httpReferer;
    if (connection.config.appTitle) headers["X-OpenRouter-Title"] = connection.config.appTitle;
    return headers;
}

// OpenRouter Models V2 uses { type, supported_inputs } alongside legacy strings.
function modalityTypes(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap(item => {
        const type = typeof item === "string" ? item : item?.type;
        return typeof type === "string" ? [type.trim().toLowerCase()] : [];
    });
}

function openRouterVideoSlots(id: string, model: Record<string, unknown>, inputs: Set<string>, required: string[], supported: Record<string, unknown>) {
    const slots: MediaSlotCapability[] = [];
    const profile = referenceProfile({ provider: "openrouter", provider_model_id: id });
    const imageInput = Array.isArray(model.input_modalities) && model.input_modalities.find(input => input?.type === "image");
    const frameRoles = model.supported_frame_images === undefined ? imageInput?.supported_inputs?.role : model.supported_frame_images;
    const frames = fieldOptions(frameRoles).filter(role => role === "first_frame" || role === "last_frame");
    // Older catalogs omit the modalities for Seedance. Prefer explicit data when available.
    const seedance = /seedance[-_.]?2(?:[.-]|$)/i.test(id) && !["image", "video", "audio"].some(kind => inputs.has(kind));
    const video = inputs.has("video") || supported.reference_videos === true || seedance;
    const audio = inputs.has("audio") || supported.reference_audio === true || seedance;
    // A first/last frame by itself does not imply support for free reference images.
    const imageLimit = numericField(supported.reference_images) ?? numericField(supported.input_references);
    const image = supported.input_references === true || supported.reference_images === true || (imageLimit ?? 0) > 0 || seedance ||
        (inputs.has("image") && (!frames.length || video || audio || /^(google\/veo-3\.1|alibaba\/happyhorse-1\.[01])$/.test(id)));
    if (image) {
        const maxItems = imageLimit ?? profile?.images;
        slots.push({ id: "input_references", label: "Imágenes de referencia", kind: "image", multiple: true, type: "reference",
            required: required.includes("image") && !frames.length, maxItems,
            description: maxItems ? `Hasta ${maxItems} imágenes de referencia.` : undefined });
    }
    if (video) slots.push({ id: "reference_video", label: "Videos de referencia", kind: "video", multiple: true, type: "reference", required: required.includes("video"),
        maxItems: profile?.videos, description: profile ? `Mínimo ${profile.min} s por clip y máximo ${profile.total} s en total. Adaptamos el formato automáticamente. Usa @Video1 para indicar qué movimiento seguir.` : undefined });
    if (audio) slots.push({ id: "reference_audio", label: "Audio de referencia", kind: "audio", multiple: true, type: "reference", required: required.includes("audio"), maxItems: profile?.audios });
    for (const role of new Set(frames)) {
        slots.push({
            id: role === "last_frame" ? "end_image" : "start_image",
            label: role === "last_frame" ? "Último fotograma" : "Primer fotograma",
            kind: "image", required: required.includes("image") && !image && frames.length === 1,
        });
    }
    return slots;
}

async function openRouterModels(connection: ProviderConnection, mediaType: MediaType): Promise<ModelCapabilities[]> {
    const base = (connection.config.baseUrl || "https://openrouter.ai/api/v1").replace(/\/$/, "");
    const path = mediaType === "image" ? "/images/models" : "/videos/models";
    const response = await providerFetch("openrouter", `${base}${path}`, { headers: openRouterHeaders(connection), signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return [];
    const payload = await response.json().catch(() => ({})) as { data?: Array<Record<string, unknown>> };
    return (payload.data ?? []).map((model, index) => {
        const id = String(model.id ?? model.canonical_slug ?? `model-${index}`);
        const label = String(model.name ?? id);
        const supported = (model.supported_parameters ?? {}) as Record<string, unknown>;
        const architecture = (model.architecture ?? {}) as { input_modalities?: unknown[] };
        const required = modalityTypes(model.required_input_modalities);
        const inputs = new Set([...modalityTypes(architecture.input_modalities), ...modalityTypes(model.input_modalities), ...required]);
        if (mediaType === "image") {
            const customFields: CustomFieldCapability[] = [];
            const ratios = fieldOptions(supported.aspect_ratio);
            const resolutions = fieldOptions(supported.resolution);
            if (ratios.length) customFields.push({ id: "aspect_ratio", label: "Relación de aspecto", type: "select", options: ratios, default: ratios[0] });
            if (resolutions.length) customFields.push({ id: "resolution", label: "Resolución", type: "select", options: resolutions, default: resolutions[0] });
            if (supported.seed) customFields.push({ id: "seed", label: "Semilla", type: "number" });
            appendImageParameterFields(customFields, supported);
            return baseCapability({
                id: runtimeId("openrouter", "image", connection.id, id),
                label,
                family: "OpenRouter",
                variant: id,
                group: "OpenRouter",
                category: "Generate",
                provider: "openrouter",
                provider_model_id: id,
                provider_connection_id: connection.id,
                provider_mode: "native-image",
                prompt_max: numericField(supported.prompt) ?? numericField(model.prompt_max),
                // GPT Image and Nano Banana accept input references even when
                // a provider catalog omits input_modalities for that endpoint.
                media_slots: inputs.has("image") || isCarouselProviderModel("openrouter", id, String(model.name ?? ""))
                    ? [{ id: "input_references", label: "Imágenes de referencia", kind: "image", multiple: true, maxItems: numericField(supported.input_references) }] : [],
                custom_fields: customFields,
                sort_key: 7000 - index,
            });
        }

        const durations = Array.isArray(model.supported_durations)
            ? model.supported_durations.filter((value): value is number => typeof value === "number").map(String)
            : [];
        const ratios = Array.isArray(model.supported_aspect_ratios)
            ? model.supported_aspect_ratios.filter((value): value is string => typeof value === "string")
            : [];
        const resolutions = Array.isArray(model.supported_resolutions)
            ? model.supported_resolutions.filter((value): value is string => typeof value === "string")
            : [];
        return baseCapability({
            id: runtimeId("openrouter", "video", connection.id, id),
            label,
            family: "OpenRouter",
            variant: id,
            group: "OpenRouter",
            category: "Generate",
            provider: "openrouter",
            provider_model_id: id,
            provider_connection_id: connection.id,
            provider_mode: "video",
            duration: durations.length ? { options: durations, default: durations[0] } : false,
            aspect_ratio: ratios.length ? { options: ratios.map((ratio) => [ratio, ratio] as [string, string]), default: [ratios[0], ratios[0]] } : false,
            resolution_variant: resolutions.length ? { options: resolutions, default: resolutions[0] } : false,
            prompt_required: !required.length || required.includes("text"),
            media_slots: openRouterVideoSlots(id, model, inputs, required, supported),
            custom_fields: model.generate_audio && id !== "meta/muse-video-2" ? [{ id: "generate_audio", label: "Generar audio", type: "checkbox", default: true }] : [],
            sort_key: 7000 - index,
        });
    });
}

function higgsfieldCatalog(connection: ProviderConnection, mediaType: MediaType): ModelCapabilities[] {
    const imageModels = [
        { id: "higgsfield-ai/soul/v2/standard", label: "Soul 2", group: "Higgsfield Images", ratios: ["9:16", "16:9", "4:3", "3:4", "1:1", "2:3", "3:2"], resolutions: ["720p", "1080p"] },
        { id: "z-image/turbo", label: "Z-Image Turbo", group: "Higgsfield Images", ratios: [], resolutions: ["1k", "2k"] },
        { id: "marketing-studio/image", label: "Marketing Studio Image", group: "Higgsfield Images", ratios: ["auto", "1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"], resolutions: ["1k", "2k", "4k"] },
    ];
    const videoModels = [
        { id: "bytedance/seedance-2.0/text-to-video", label: "Seedance 2.0", group: "Higgsfield Video", ratios: ["16:9", "9:16", "1:1"], durations: ["5", "10", "15"], resolutions: ["720p", "1080p"] },
        { id: "kling-video/v3.0/std/text-to-video", label: "Kling 3.0 Standard", group: "Higgsfield Video", ratios: ["16:9", "9:16", "1:1"], durations: ["3", "5", "8", "10", "12", "15"], resolutions: ["720p", "1080p"] },
        { id: "wan/v2.7/text-to-video", label: "Wan 2.7", group: "Higgsfield Video", ratios: ["16:9", "9:16", "1:1", "4:3", "3:4"], durations: ["5", "10", "15"], resolutions: ["720p", "1080p"] },
    ];
    const source = mediaType === "image" ? imageModels : videoModels;
    return source.map((model, index) => baseCapability({
        id: runtimeId("higgsfield", mediaType, connection.id, model.id),
        label: model.label,
        family: model.group,
        variant: "",
        group: model.group,
        category: "Generate",
        provider: "higgsfield",
        provider_model_id: model.id,
        provider_connection_id: connection.id,
        provider_mode: mediaType === "image" ? "native-image" : "video",
        duration: mediaType === "video" ? { options: (model as { durations?: string[] }).durations ?? [], default: (model as { durations?: string[] }).durations?.[0] } : false,
        aspect_ratio: model.ratios.length ? { options: model.ratios.map((ratio) => [ratio, ratio] as [string, string]), default: [model.ratios[0], model.ratios[0]] } : false,
        resolution_variant: model.resolutions.length ? { options: model.resolutions, default: model.resolutions[0] } : false,
        media_slots: mediaType === "video" ? [{ id: "start_image", label: "Fotograma inicial", kind: "image" }, { id: "end_image", label: "Fotograma final", kind: "image" }] : [],
        custom_fields: mediaType === "video" ? [{ id: "generate_audio", label: "Generar audio", type: "checkbox", default: true }] : [],
        sort_key: 6000 - index,
    }));
}

async function apiMarketCatalog(connection: ProviderConnection, mediaType: MediaType): Promise<ModelCapabilities[]> {
    const configuredType = connection.config.mediaType || "image";
    if (configuredType !== "both" && configuredType !== mediaType) return [];
    const tools = await listApiMarketTools(connection.config, connection.credentials.apiKey).catch(() => []);
    return tools
        .filter((tool) => !/^(get|list|status|delete|cancel)/i.test(tool.name))
        .filter((tool) => {
            const text = `${tool.name} ${tool.description ?? ""}`.toLowerCase();
            return text.includes(mediaType) || /generate|create|predict|submit/.test(text);
        })
        .map((tool, index) => baseCapability({
            id: runtimeId("api-market", mediaType, connection.id, tool.name),
            label: tool.description?.slice(0, 80) || tool.name,
            family: connection.name,
            variant: tool.name,
            group: `API.market · ${connection.name}`,
            category: "Generate",
            provider: "api-market",
            provider_model_id: tool.name,
            provider_connection_id: connection.id,
            provider_mode: mediaType === "image" ? "native-image" : "video",
            duration: mediaType === "video" ? { options: ["5", "10"], default: "5" } : false,
            aspect_ratio: { options: [["16:9", "16:9"], ["9:16", "9:16"], ["1:1", "1:1"]], default: ["16:9", "16:9"] },
            resolution_variant: mediaType === "video" ? { options: ["720p", "1080p"], default: "720p" } : false,
            media_slots: mediaType === "video" ? [{ id: "start_image", label: "Fotograma inicial", kind: "image" }] : [],
            custom_fields: [],
            sort_key: 5000 - index,
        }));
}

const APIMART_VIDEO_MODEL = /(?:video|seedance|kling|wan[-_.]?2|veo|sora|hunyuan|runway|luma|pika|mochi|cogvideo)/i;
const APIMART_IMAGE_MODEL = /(?:image|imagen|banana|seedream|flux|ideogram|midjourney|recraft|qwen[-_.]?image|z[-_.]?image|grok[-_.]?imagine|stable[-_.]?diffusion|sdxl|gpt[-_.]?image|openai[-_.]?gpt|gemini[-_.]?(?:2\.5|3))/i;
const APIMART_GPT_IMAGE_2 = /gpt[-_.]?image[-_.]?2(?:[.-]\d+)?(?:[-_.]|$)/i;
const APIMART_GPT_IMAGE_2_RATIOS = ["1:1", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "16:9", "9:16", "2:1", "1:2", "21:9", "9:21", "3:1", "1:3"];
const APIMART_GPT_IMAGE_2_RESOLUTIONS = ["1k", "2k", "4k"];

function apimartModelMediaType(model: Record<string, unknown>): MediaType | undefined {
    const id = String(model.id ?? model.model ?? "");
    const text = `${id} ${String(model.type ?? "")} ${String(model.modality ?? "")}`;
    if (APIMART_VIDEO_MODEL.test(text)) return "video";
    if (APIMART_IMAGE_MODEL.test(text)) return "image";
    return undefined;
}

function apimartCapabilities(connection: ProviderConnection, mediaType: MediaType, model: Record<string, unknown>, index: number): ModelCapabilities {
    const id = String(model.id ?? model.model);
    const label = String(model.name ?? model.display_name ?? id);
    const image = mediaType === "image";
    // APIMart's model list is not a universal schema. Only advertise options
    // declared for this model; sending invented quality/reference fields makes
    // otherwise valid carousel requests fail with an opaque 400.
    const supported = (model.supported_parameters ?? model.parameters ?? {}) as Record<string, unknown>;
    const declaredSizes = fieldOptions(supported.size ?? model.sizes);
    const ratios = fieldOptions(supported.aspect_ratio ?? model.aspect_ratios ?? declaredSizes)
        .filter(value => /^\d{1,2}:\d{1,2}$/.test(value));
    const resolutions = fieldOptions(supported.resolution ?? model.resolutions);
    const modalities = supported.input_modalities ?? model.input_modalities;
    const inputModes = modalityTypes(Array.isArray(modalities) ? modalities : fieldOptions(modalities));
    const modelText = `${id} ${label}`.toLowerCase();
    const isGptImage2 = APIMART_GPT_IMAGE_2.test(modelText);
    // APIMart's model list is inconsistent across versions. Keep explicit
    // metadata checks plus the documented multimodal families so the UI does
    // not hide reference inputs when a catalog response omits those flags.
    const multimodalReferences = /seedance[-_.]?2(?:[.-]|$)|wan[-_.]?3(?:[.-]|$)|minimax[-_.]?h3|vidu[-_.]?q4/i.test(modelText);
    const nano = image && id === "gemini-nano-banana-3";
    const acceptsReferences = nano || inputModes.includes("image") || supported.image_urls === true || supported.reference_images === true || multimodalReferences || isCarouselProviderModel("apimart", id, label);
    const acceptsReferenceVideo = inputModes.includes("video") || supported.video_urls === true || multimodalReferences;
    const acceptsReferenceAudio = inputModes.includes("audio") || supported.audio_urls === true || supported.reference_audio === true || multimodalReferences;
    const displayRatios = nano ? ["1:1","1:4","1:8","2:3","3:2","3:4","4:1","4:3","4:5","5:4","8:1","9:16","16:9","21:9"] : ratios.length ? ratios : image ? (isGptImage2 ? APIMART_GPT_IMAGE_2_RATIOS : ["1:1"]) : ["16:9", "9:16", "1:1"];
    const displayResolutions = nano ? ["1K","2K","4K","8K"] : resolutions.length ? resolutions : image && isGptImage2 ? APIMART_GPT_IMAGE_2_RESOLUTIONS : [];
    return baseCapability({
        id: runtimeId("apimart", mediaType, connection.id, id),
        label,
        family: "APIMart",
        variant: id,
        group: "APIMart",
        category: "Generate",
        provider: "apimart",
        provider_model_id: id,
        provider_connection_id: connection.id,
        provider_mode: image ? "native-image" : "video",
        prompt_max: numericField(supported.prompt) ?? numericField(model.prompt_max),
        duration: image ? false : { options: ["3", "5", "8", "10", "15"], default: "5" },
        // APIMart occasionally omits parameter metadata. GPT Image 2.x has a
        // documented stable size contract; unknown families remain conservative.
        aspect_ratio: { options: displayRatios.map((ratio) => [ratio, ratio] as [string, string]), default: [displayRatios[0], displayRatios[0]] },
        resolution_variant: image ? (displayResolutions.length ? { options: displayResolutions, default: displayResolutions[0] } : false) : { options: resolutions.length ? resolutions : ["480p", "720p", "1080p"], default: (resolutions.length ? resolutions : ["480p", "720p", "1080p"])[0] },
        media_slots: image
            ? (acceptsReferences ? [{ id: "input_references", label: "Imágenes de referencia", kind: "image", multiple: true, type: "reference" }] : [])
            : [
                { id: "start_image", label: "Primer fotograma", kind: "image" },
                { id: "end_image", label: "Último fotograma", kind: "image" },
                ...(acceptsReferences ? [{ id: "input_references", label: "Imágenes de referencia", kind: "image" as const, multiple: true, type: "reference" }] : []),
                ...(acceptsReferenceVideo ? [{ id: "reference_video", label: "Videos de referencia", kind: "video" as const, multiple: true, type: "reference" }] : []),
                ...(acceptsReferenceAudio ? [{ id: "reference_audio", label: "Audio de referencia", kind: "audio" as const, multiple: true, type: "reference" }] : []),
            ],
        custom_fields: image
            ? (() => {
                const fields: CustomFieldCapability[] = [];
                if (displayResolutions.length) fields.push({ id: "resolution", label: "Resolución", type: "select", options: displayResolutions, default: displayResolutions[0] });
                if (nano) {
                    fields.push({id:"background", label:"Fondo",type:"select",options:["auto","transparent","opaque"],default:"auto"});
                    fields.push({id:"thinking_level", label:"Razonamiento",type:"select",options:["minimal","medium","high"],default:"high"});
                    fields.push({id:"search", label:"Búsqueda de Google",type:"select",options:["Sin búsqueda","Web","Web e imágenes"],default:"Sin búsqueda"});
                } else appendImageParameterFields(fields, supported);
                return fields;
            })()
            : [{ id: "generate_audio", label: "Generar audio", type: "checkbox", default: false }],
        sort_key: 5500 - index,
    });
}

async function apimartCatalog(connection: ProviderConnection, mediaType: MediaType): Promise<ModelCapabilities[]> {
    const response = await providerFetch("apimart", "/v1/models", {
        headers: { Authorization: `Bearer ${connection.credentials.apiKey}` },
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return [];
    const payload = await response.json().catch(() => ({})) as { data?: unknown };
    if (!Array.isArray(payload.data)) return [];
    return payload.data
        .filter((model): model is Record<string, unknown> => !!model && typeof model === "object" && !Array.isArray(model))
        .filter((model) => apimartModelMediaType(model) === mediaType)
        .map((model, index) => apimartCapabilities(connection, mediaType, model, index));
}

function openUncensoredHeaders(connection: ProviderConnection): Record<string, string> {
    return { Authorization: `Bearer ${connection.credentials.apiKey}` };
}

function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

async function openUncensoredCatalog(connection: ProviderConnection, mediaType: MediaType): Promise<ModelCapabilities[]> {
    const path = mediaType === "image" ? "/v1/images/models" : "/v1/videos/models";
    const response = await providerFetch("openuncensored", path, {
        headers: openUncensoredHeaders(connection), signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return [];
    const payload = await response.json().catch(() => ({})) as { data?: unknown };
    const models = Array.isArray(payload.data) ? payload.data : Array.isArray(payload) ? payload : [];
    return models.filter((model): model is Record<string, unknown> => !!model && typeof model === "object" && !Array.isArray(model)).map((model, index) => {
        const id = String(model.id ?? model.model ?? "").trim();
        if (!id) return undefined;
        const label = String(model.name ?? model.display_name ?? id);
        if (mediaType === "image") {
            const operations = stringList(model.operations).map((value) => value.toLowerCase());
            const sizes = stringList(model.sizes ?? model.size_options);
            const fields: CustomFieldCapability[] = [
                { id: "n", label: "Imágenes", type: "number", default: 1, minimum: 1, maximum: 4 },
            ];
            if (sizes.length) fields.push({ id: "size", label: "Tamaño", type: "select", options: sizes, default: sizes[0] });
            return baseCapability({
                id: runtimeId("openuncensored", "image", connection.id, id), label,
                family: "OpenUncensored", variant: id, group: "OpenUncensored Images", category: operations.includes("edit") ? "Generate / Edit" : "Generate",
                provider: "openuncensored", provider_model_id: id, provider_connection_id: connection.id, provider_mode: "native-image",
                size: false, negative_prompt: true,
                media_slots: operations.includes("edit") ? [{ id: "reference_images", label: "Imágenes de referencia", kind: "image", multiple: true }] : [],
                custom_fields: fields, sort_key: 6500 - index,
            });
        }
        const rawSeconds = model.seconds ?? model.durations;
        const seconds = Array.isArray(rawSeconds) ? rawSeconds.filter((value) => typeof value === "string" || typeof value === "number").map(String) : [];
        const resolutions = stringList(model.resolutions);
        return baseCapability({
            id: runtimeId("openuncensored", "video", connection.id, id), label,
            family: "OpenUncensored", variant: id, group: "OpenUncensored Video", category: "Image to video",
            provider: "openuncensored", provider_model_id: id, provider_connection_id: connection.id, provider_mode: "video",
            duration: seconds.length ? { options: seconds, default: String(model.default_seconds ?? seconds[0]) } : false,
            resolution_variant: resolutions.length ? { options: resolutions, default: String(model.default_resolution ?? resolutions[0]) } : false,
            media_slots: [{ id: "start_image", label: "Fotograma inicial", kind: "image", required: true }],
            custom_fields: typeof model.audio === "boolean" ? [{ id: "generate_audio", label: "Generar audio", type: "checkbox", default: Boolean(model.audio) }] : [],
            sort_key: 6500 - index,
        });
    }).filter((model): model is ModelCapabilities => Boolean(model));
}

async function openAICatalog(connection: ProviderConnection): Promise<ModelCapabilities[]> {
    if (!connection.credentials.apiKey) return [];
    return openAIImageCapabilities(connection, await openAIModelIds(connection.credentials.apiKey));
}

export function openAIImageCapabilities(connection: ProviderConnection, ids: string[]): ModelCapabilities[] {
    const available = new Set(ids);
    return OPENAI_EDIT_MODELS.filter(model => available.has(model.id)).map(model => baseCapability({
        id: runtimeId("openai", "image", connection.id, model.id),
        label: model.label + " · " + connection.name,
        group: "OpenAI Images", family: "OpenAI", variant: model.id, category: "Generate / Edit",
        provider: "openai", provider_model_id: model.id, provider_connection_id: connection.id,
        provider_mode: "native-image",
        aspect_ratio: {
            options: Object.keys(OPENAI_IMAGE_SIZES).filter(ratio => ratio !== "auto").map(ratio => [ratio, ratio]),
            default: ["1:1", "1:1"],
        },
        media_slots: [{ id: "reference_images", label: "Imágenes de referencia", kind: "image", multiple: true, maxItems: 16 }],
        custom_fields: [{ id: "quality", type: "select", label: "Calidad", options: ["low", "medium", "high"], default: "medium" }],
    }));
}

async function providerConnections(provider: "openai" | "openrouter" | "higgsfield" | "api-market" | "apimart" | "openuncensored", connectionId?: string): Promise<ProviderConnection[]> {
    const stored = await getStoredConnections(provider);
    const env = await getConnectionForProvider(provider);
    if (env && !stored.some((connection) => connection.id === env.id)) stored.push(env);
    const active = stored.filter((connection) => connection.enabled && (!connectionId || connection.id === connectionId));
    return provider === "api-market" ? expandApiMarketConnections(active) : active;
}

export async function getDynamicCatalog(mediaType: MediaType, providerFilter?: ProviderId, connectionId?: string): Promise<ModelCapabilities[]> {
    const result: ModelCapabilities[] = [];
    const [openrouterConnections, higgsfieldConnections, marketConnections, apimartConnections, openUncensoredConnections, openAIConnections] = await Promise.all([
        providerFilter && providerFilter !== "openrouter" ? Promise.resolve([]) : providerConnections("openrouter", connectionId),
        providerFilter && providerFilter !== "higgsfield" ? Promise.resolve([]) : providerConnections("higgsfield", connectionId),
        providerFilter && providerFilter !== "api-market" ? Promise.resolve([]) : providerConnections("api-market", connectionId),
        providerFilter && providerFilter !== "apimart" ? Promise.resolve([]) : providerConnections("apimart", connectionId),
        providerFilter && providerFilter !== "openuncensored" ? Promise.resolve([]) : providerConnections("openuncensored", connectionId),
        mediaType !== "image" || (providerFilter && providerFilter !== "openai") ? Promise.resolve([]) : providerConnections("openai", connectionId),
    ]);
    const [openrouter, higgsfield, apiMarket, apimart, openuncensored, openai] = await Promise.all([
        Promise.all(openrouterConnections.map((connection) => cachedCatalog(connection, mediaType, () => openRouterModels(connection, mediaType)))),
        Promise.resolve(higgsfieldConnections.map((connection) => higgsfieldCatalog(connection, mediaType))),
        Promise.all(marketConnections.map((connection) => cachedCatalog(connection, mediaType, () => apiMarketCatalog(connection, mediaType)))),
        Promise.all(apimartConnections.map((connection) => cachedCatalog(connection, mediaType, () => apimartCatalog(connection, mediaType)))),
        Promise.all(openUncensoredConnections.map((connection) => cachedCatalog(connection, mediaType, () => openUncensoredCatalog(connection, mediaType)))),
        Promise.all(openAIConnections.map(connection => cachedCatalog(connection, mediaType, () => openAICatalog(connection)))),
    ]);
    result.push(...openrouter.flat(), ...higgsfield.flat(), ...apiMarket.flat(), ...apimart.flat(), ...openuncensored.flat(), ...openai.flat());
    return result;
}

export async function getCatalog(mediaType: MediaType): Promise<ModelCapabilities[]> {
    const staticModels = mediaType === "image" ? IMAGE_CAPABILITIES_LIST : Object.values(VIDEO_CAPABILITIES);
    const dynamic = await getDynamicCatalog(mediaType);
    return [...staticModels, ...dynamic];
}

export async function findCapability(mediaType: MediaType, modelId: string): Promise<ModelCapabilities | undefined> {
    const staticModel = staticCapability(mediaType, modelId);
    if (staticModel) return staticModel;
    const provider = /^(openai|openrouter|higgsfield|api-market|apimart|openuncensored):/.exec(modelId)?.[1] as ProviderId | undefined;
    if (!provider) return undefined;
    return (await getDynamicCatalog(mediaType, provider)).find((model) => model.id === modelId);
}

export function isRuntimeModel(modelId: string): boolean {
    return /^(openai|openrouter|higgsfield|api-market|apimart|openuncensored):(image|video):/.test(modelId);
}

export function runtimeProviderModelId(modelId: string): string | undefined {
    const parts = modelId.split(":");
    if (parts.length < 4) return undefined;
    try { return decodeURIComponent(parts.slice(3).join(":")); } catch { return undefined; }
}

export function runtimeConnectionId(modelId: string): string | undefined {
    const parts = modelId.split(":");
    if (parts.length < 4) return undefined;
    try { return decodeURIComponent(parts[2]); } catch { return undefined; }
}

export function staticCapability(mediaType: MediaType, modelId: string): ModelCapabilities | undefined {
    return mediaType === "image" ? IMAGE_CAPABILITIES_LIST.find((model) => model.id === modelId) : VIDEO_CAPABILITIES[modelId];
}
