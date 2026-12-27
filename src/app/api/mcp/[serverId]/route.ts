import { NextRequest, NextResponse } from "next/server";
import { McpUploadError, requireUpload } from "@/lib/mcp-upload";
import { referenceValue } from "@/workflows/assets";
import { z } from "zod";
import { authenticateMcpServer, touchMcpServer, type McpServerConfig } from "@/lib/mcp-server-store";
import { bearerToken, imagePreviewContent, signedMediaUrl, taskBelongsToServer, taskMediaPaths } from "@/lib/mcp-runtime";
import { improvePrompt, ImprovementError } from "@/prompts/improve-server";
import { promptProfile, profiles } from "@/prompts/improvement";
import { applyLibrary, callLibrary, libraryTools } from "@/lib/mcp-library";
import { describeModel, mcpModels, supportsMedia } from "@/lib/mcp-models";
import { submitGeneration } from "@/lib/generation-service";
import { getTask, initStore } from "@/lib/task-store";
import { assertSafeRemoteUrl } from "@/lib/safe-url";
import { limitRequest, readLimitedBody } from "@/lib/api-security";
import { publicErrorMessage } from "@/lib/public-error";
import type { CanonicalMediaInputs, CanonicalParams } from "@/models/canonical";
import type { ModelCapabilities } from "@/models/capabilities/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type RpcId = string | number | null;
type RpcRequest = { jsonrpc?: string; id?: RpcId; method?: string; params?: unknown };

const rewriteSchema = z.strictObject({ prompt: z.string().trim().min(1).max(20000), profile: z.enum(profiles).optional() });
const generationSchema = z.object({
    improve_prompt: z.boolean().optional(),
    character_id: z.uuid().optional(),
    design_system_id: z.uuid().optional(),
    model: z.string().trim().min(1).max(2000).optional(),
    prompt: z.string().trim().min(1).max(20000),
    negative_prompt: z.string().max(10000).optional(),
    aspect_ratio: z.string().max(30).optional(),
    resolution: z.string().max(30).optional(),
    duration: z.union([z.string(), z.number()]).optional(),
    seed: z.number().int().min(0).max(2147483647).optional(),
    input_image_id: z.uuid().optional(),
    reference_image_ids: z.array(z.uuid()).max(10).optional(),
    input_image_url: z.string().url().max(2000).optional(),
    reference_image_urls: z.array(z.string().url().max(2000)).max(10).optional(),
    generate_audio: z.boolean().optional(),
    parameters: z.record(z.string().max(100), z.union([z.string(), z.number(), z.boolean()])).optional(),
}).strict();

function response(id: RpcId | undefined, result: unknown, status = 200) {
    return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result }, { status, headers: { "Cache-Control": "no-store" } });
}

function rpcError(id: RpcId | undefined, code: number, message: string, status = 200) {
    return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

function textResult(value: unknown, isError = false) {
    return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }], ...(isError ? { isError: true } : {}) };
}

const listSchema = z.strictObject({
    type: z.enum(["image", "video"]).optional(),
    query: z.string().trim().max(120).optional(),
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(50).optional(),
});

async function listModels(server: McpServerConfig, raw: unknown) {
    const parsed = listSchema.safeParse(raw ?? {});
    if (!parsed.success) return textResult("Usa type image o video, query opcional y limit entre 1 y 50.", true);
    const { type, query, offset = 0, limit = 20 } = parsed.data;
    const types = type ? [type] : ["image", "video"] as const;
    const groups = await Promise.all(types.map(async kind =>
        (await mcpModels(server, kind)).map(model => describeModel(model, kind))));
    const search = query?.toLowerCase();
    const matches = groups.flat().filter(item => !search ||
        [item.id, item.name, item.provider, item.alias].some(value => value?.toLowerCase().includes(search)));
    return textResult({ total: matches.length, models: matches.slice(offset, offset + limit),
        next_offset: offset + limit < matches.length ? offset + limit : null });
}

function generationTool(server: McpServerConfig, mediaType: "image" | "video") {
    const ids = mediaType === "image" ? server.imageModelIds : server.videoModelIds;
    const automatic = server.modelAccess === "all";
    const properties: Record<string, unknown> = {
        ...(server.promptModelId ? { improve_prompt: { type: "boolean", description: "Opcional. Mejora solo prompt antes de adjuntar la marca y el personaje. Consume créditos de texto." } } : {}),
        character_id: { type: "string", format: "uuid", description: "Personaje de list_characters." },
        design_system_id: { type: "string", format: "uuid", description: "Marca de list_design_systems." },
        prompt: { type: "string", description: "Descripción de lo que se debe generar." },
        model: { type: "string", ...(!automatic ? { enum: ids } : {}),
            description: automatic
                ? "Usa el id de list_models o el alias si es único. Al omitirlo se usa el primer modelo compatible del catálogo autorizado."
                : "Usa el id autorizado que entrega list_models." },
        negative_prompt: { type: "string", description: "Elementos que deben evitarse." },
        aspect_ratio: { type: "string", description: "Relación de aspecto, por ejemplo 1:1, 16:9 o 9:16." },
        resolution: { type: "string", description: "Resolución admitida por el modelo." },
        seed: { type: "integer", minimum: 0 },
        input_image_id: { type: "string", format: "uuid", description: "image_id de upload_image como entrada o fotograma inicial. Excluye input_image_url." },
        reference_image_ids: { type: "array", maxItems: 10, items: { type: "string", format: "uuid" }, description: "IDs de upload_image de este MCP. Hasta 10 referencias entre IDs y URLs, según el modelo." },
        input_image_url: { type: "string", format: "uri", description: "Imagen HTTPS de entrada o fotograma inicial." },
        reference_image_urls: { type: "array", maxItems: 10, items: { type: "string", format: "uri" } },
        parameters: { type: "object", additionalProperties: { type: ["string", "number", "boolean"] }, description: "Parámetros avanzados admitidos por el proveedor." },
    };
    if (mediaType === "video") {
        properties.duration = { oneOf: [{ type: "string" }, { type: "number" }], description: "Duración en segundos." };
        properties.generate_audio = { type: "boolean", description: "Generar audio cuando el modelo lo admita." };
    }
    return {
        name: mediaType === "image" ? "generate_image" : "generate_video",
        description: `Crea ${mediaType === "image" ? "una imagen" : "un video"} con uno de los modelos autorizados en ${server.name}. Devuelve un task_id para consultar con get_generation.`,
        inputSchema: { type: "object", properties, required: automatic || ids.length === 1 ? ["prompt"] : ["prompt", "model"], additionalProperties: false },
    };
}

function listTools(server: McpServerConfig) {
    const tools: unknown[] = [{
        name: "list_models",
        description: "Consulta los modelos autorizados sin generar ni cobrar. Filtra por type (image o video) y query. Usa next_offset como offset para ver más resultados.",
        annotations: { readOnlyHint: true },
        inputSchema: z.toJSONSchema(listSchema, { target: "draft-7" }),
    }];
    if (supportsMedia(server, "image")) tools.push(generationTool(server, "image"));
    if (supportsMedia(server, "video")) tools.push(generationTool(server, "video"));
    tools.push({
        name: "get_generation",
        description: "Consulta el estado y obtiene los archivos de una generación iniciada por este MCP.",
        inputSchema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"], additionalProperties: false },
    });
    if (server.promptModelId) tools.push({
        name: "improve_prompt", description: "Mejora únicamente el texto indicado y devuelve una propuesta sin generar medios. Consume créditos de texto.",
        inputSchema: z.toJSONSchema(rewriteSchema, {target:"draft-7"}),
    });
    return [...tools,...libraryTools];
}

async function validateRemoteUrls(values: Array<string | undefined>) {
    for (const value of values) {
        if (!value) continue;
        const url = await assertSafeRemoteUrl(value);
        if (url.protocol !== "https:") throw new Error("Las referencias deben usar URLs HTTPS públicas.");
    }
}

function compatible(model: ModelCapabilities, input: z.infer<typeof generationSchema>, mediaType: "image" | "video") {
    const references = Number(!!(input.input_image_id || input.input_image_url)) + (input.reference_image_urls?.length ?? 0) + (input.reference_image_ids?.length ?? 0);
    const images = model.media_slots.filter(slot => slot.kind === "image");
    const needsReferences = references - Number(!!(input.input_image_id || input.input_image_url) && images.some(slot => !slot.multiple && slot.type !== "reference"));
    if (needsReferences > 0 && !images.some(slot => (slot.multiple || slot.type === "reference") &&
        (slot.maxItems ?? (slot.multiple ? Infinity : 1)) >= needsReferences)) return false;
    if (input.character_id && !images.some(slot => mediaType === "image" || slot.multiple || slot.type === "reference")) return false;
    if (model.media_slots.some(slot => slot.required && (slot.kind !== "image" || (!references && !input.character_id)))) return false;
    if (input.prompt.length > (model.prompt_max ?? 20000)) return false;
    const fields = model.custom_fields ?? [];
    const ratios = model.aspect_ratio && model.aspect_ratio.options?.map(pair => pair[1]);
    const resolutions = model.resolution_variant && model.resolution_variant.options;
    const durations = model.duration && model.duration.options;
    const options = (key: string) => fields.find(field => field.id === key)?.options;
    const accepts = (values: string[] | undefined, value: string | number | undefined) =>
        value === undefined || !values?.length || values.includes(String(value));
    return accepts(ratios || options("aspect_ratio"), input.aspect_ratio)
        && accepts(resolutions || options("resolution"), input.resolution)
        && accepts(durations || undefined, input.duration)
        && (!input.generate_audio || fields.some(field => field.id === "generate_audio"))
        && Object.entries(input.parameters ?? {}).every(([key, value]) => {
            const field = fields.find(field => field.id === key);
            if (!field) return model.provider === "api-market";
            if (typeof value === "number" && (value < (field.minimum ?? -Infinity) || value > (field.maximum ?? Infinity))) return false;
            return accepts(field.options, String(value));
        });
}

async function submit(server: McpServerConfig, mediaType: "image" | "video", raw: unknown) {
    const parsed = generationSchema.safeParse(raw);
    if (!parsed.success) return textResult("Parámetros inválidos: revisa prompt, modelo y URLs.", true);
    const input = parsed.data;
    if (input.input_image_id && input.input_image_url) return textResult("Elige input_image_id o input_image_url.", true);
    const ids = input.reference_image_ids ?? [];
    const referenceCount = ids.length + (input.reference_image_urls?.length ?? 0);
    if (referenceCount > 10) return textResult("Máximo 10 referencias entre IDs y URLs.", true);
    const models = await mcpModels(server, mediaType);
    if (!models.length) return textResult("No hay modelos disponibles de este tipo. Revisa las conexiones activas del MCP.", true);
    const exact = models.find(item => item.id === input.model);
    let capability: ModelCapabilities | undefined = exact;
    if (input.model && !exact) {
        const matches = models.filter(item => item.provider_model_id === input.model);
        if (matches.length > 1) return textResult("Varias conexiones ofrecen ese modelo. Usa el id completo de list_models.", true);
        capability = matches[0];
        if (!capability) return textResult("Modelo no autorizado o no disponible. Consulta list_models.", true);
    }
    if (!input.model) {
        if (server.modelAccess !== "all" && (mediaType === "image" ? server.imageModelIds : server.videoModelIds).length !== 1)
            return textResult("Usa list_models para elegir uno de los modelos de este MCP restringido.", true);
        capability = server.modelAccess === "all" ? models.find(model => compatible(model, input, mediaType)) : models[0];
    }
    if (!capability) return textResult("No hay un modelo compatible con estas opciones. Consulta list_models.", true);
    const modelId = capability.id;
    if (input.prompt.length > (capability.prompt_max ?? 20000)) return textResult("El prompt supera el límite del modelo.", true);
    try { await validateRemoteUrls([input.input_image_url, ...(input.reference_image_urls ?? [])]); }
    catch (error) { return textResult(error instanceof Error ? error.message : "URL de referencia inválida.", true); }

    const firstImageSlot = capability.media_slots.find(slot => slot.kind === "image" && !slot.multiple && slot.type !== "reference");
    const refSlot = capability.media_slots.find(slot => slot.kind === "image" && (slot.multiple || slot.type === "reference"));
    const uploaded = [...(input.input_image_id ? [input.input_image_id] : []), ...ids];
    const refsNeeded = referenceCount + Number(!firstImageSlot && !!(input.input_image_id || input.input_image_url));
    if (uploaded.length && refsNeeded && (!refSlot || refsNeeded > (refSlot.maxItems ?? (refSlot.multiple ? 10 : 1))))
        return textResult("El modelo no admite esas referencias. Revisa list_models o usa input_image_id para el fotograma inicial.", true);
    const values = new Map<string, string>();
    try {
        for (const id of uploaded) await requireUpload(server.id, id);
        for (const id of new Set(uploaded)) {
            const slot = id === input.input_image_id ? firstImageSlot ?? refSlot : refSlot;
            values.set(id, await referenceValue(id, capability.provider ?? "", slot?.accept, capability.provider_model_id));
        }
    } catch (error) {
        return textResult(error instanceof McpUploadError ? error.message : "No se pudo preparar la imagen para este proveedor.", true);
    }
    let userText = input.prompt;
    if (input.improve_prompt) {
        if (!server.promptModelId) return textResult("El mejorador no está habilitado para este MCP.", true);
        try {
            userText = await improvePrompt({prompt:input.prompt,modelId:server.promptModelId,
                profile:promptProfile(mediaType,capability.provider_model_id),limit:Math.min(20000,capability.prompt_max ?? 20000)});
        } catch (error) { return textResult(error instanceof ImprovementError ? error.message : "No se pudo mejorar el prompt.", true); }
    }
    const params: CanonicalParams = {
        model_id: modelId,
        prompt: userText,
        negative_prompt: input.negative_prompt,
        aspect_ratio: input.aspect_ratio,
        resolution: input.resolution,
        duration: input.duration === undefined ? undefined : String(input.duration),
        seed: input.seed,
        generate_audio: input.generate_audio,
        field_values: { ...input.parameters, ...(input.improve_prompt && capability.custom_fields.some(field => field.id === "prompt_optimizer") ? {prompt_optimizer:false} : {}), ...(input.generate_audio === undefined ? {} : { generate_audio: input.generate_audio }) },
    };
    const initial = input.input_image_id ? values.get(input.input_image_id) : input.input_image_url;
    const media: CanonicalMediaInputs = {
        images: initial && firstImageSlot ? { [firstImageSlot.id]: initial } : undefined,
        reference_images: [...(!firstImageSlot && initial ? [initial] : []), ...ids.map(id => values.get(id)!), ...(input.reference_image_urls ?? [])],
    };
    const slotLocalUrls: Record<string, string[]> = {};
    try { await applyLibrary(server, input, capability, params, media, mediaType === "video", slotLocalUrls); }
    catch { return textResult("Revisa los identificadores, el límite de texto y las referencias admitidas por el modelo. No se solicitó la generación.",true); }
    try {
        const taskId = await submitGeneration({ mediaType, modelId, capabilities: capability, params, media, reuseState: {
            mcpServerId: server.id, character_id: input.character_id, brand_id: input.design_system_id,
            original_prompt: input.prompt, slotLocalUrls,
            photoReferences: [
                ...Object.values(slotLocalUrls).flat().map(url => ({ url, automatic: true })),
                ...uploaded.map(id => ({ url: `/api/workflows/assets/${id}`, automatic: false })),
            ],
            external_references: !!(input.input_image_url || input.reference_image_urls?.length),
        } });
        return textResult({ task_id: taskId, model: modelId, status: "submitted", next: "Call get_generation with this task_id until status is completed or failed." });
    } catch (error) { return textResult(publicErrorMessage(error), true); }
}

async function getGeneration(req: NextRequest, server: McpServerConfig, raw: unknown) {
    const parsed = z.object({ task_id: z.string().min(1).max(100) }).strict().safeParse(raw);
    if (!parsed.success) return textResult("task_id inválido.", true);
    await initStore();
    const task = getTask(parsed.data.task_id);
    if (!task || !taskBelongsToServer(task, server.id)) return textResult("Generación no encontrada en este MCP.", true);
    const status = task.status ?? task.freepik_status ?? "IN_PROGRESS";
    const paths = status === "COMPLETED" ? taskMediaPaths(task) : [];
    const files = paths.flatMap((file, index) => file ? [signedMediaUrl(req, server, task.task_id, index)] : []);
    const summary = { task_id: task.task_id, media_type: task.media_type, status: status.toLowerCase(), files, error: task.error_message };
    if (status === "COMPLETED" && task.media_type === "image") {
        const previews = await imagePreviewContent(paths);
        if (previews.length) return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }, ...previews] };
    }
    return textResult(summary);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ serverId: string }> }) {
    const { serverId } = await params;
    const server = await authenticateMcpServer(serverId, bearerToken(req));
    if (!server) return rpcError(null, -32001, "MCP no autorizado o desactivado.", 401);
    const limited = await limitRequest(`mcp:${serverId}`, 60); if (limited) return limited;
    let message: RpcRequest;
    try {
        const body = await readLimitedBody(req, 17 * 1024 * 1024);
        message = JSON.parse(new TextDecoder().decode(body)) as RpcRequest;
        if (body.length > 64 * 1024 && !(message?.method === "tools/call" && (message.params as { name?: string })?.name === "upload_image"))
            return rpcError(null, -32602, "Usa upload_image para archivos. Las demás solicitudes admiten hasta 64 KiB.", 413);
    }
    catch (error) {
        if (error instanceof Error && error.message === "ERR_BODY_TOO_LARGE") return rpcError(null, -32602, "Solicitud demasiado grande. Sube una imagen de hasta 12 MiB por llamada.", 413);
        return rpcError(null, -32700, "JSON inválido.");
    }
    if (message?.jsonrpc !== "2.0" || !message.method) return rpcError(message?.id, -32600, "Solicitud JSON-RPC inválida.");
    void touchMcpServer(server.id).catch(() => undefined);
    if (message.method === "initialize") return response(message.id, {
        protocolVersion: "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: server.name, version: "1.3.0", description: server.description || undefined },
    });
    if (message.method === "notifications/initialized") return new NextResponse(null, { status: 202 });
    if (message.method === "ping") return response(message.id, {});
    if (message.method === "tools/list") return response(message.id, { tools: listTools(server) });
    if (message.method === "tools/call") {
        const call = z.object({ name: z.string(), arguments: z.unknown().optional() }).safeParse(message.params);
        if (!call.success) return rpcError(message.id, -32602, "Parámetros inválidos.");
        if (call.data.name === "improve_prompt" && server.promptModelId) {
            const parsed = rewriteSchema.safeParse(call.data.arguments);
            if (!parsed.success) return response(message.id,textResult("Envía el prompt y, opcionalmente, el perfil.",true));
            try {
                const prompt = await improvePrompt({prompt:parsed.data.prompt, profile:parsed.data.profile ?? "image",modelId:server.promptModelId,limit:20000});
                return response(message.id,textResult({original:parsed.data.prompt,prompt}));
            } catch (error) { return response(message.id,textResult(error instanceof ImprovementError ? error.message : "No se pudo mejorar el prompt.",true)); }
        }
        if (call.data.name === "list_models") return response(message.id, await listModels(server, call.data.arguments));
        if (libraryTools.some(tool=>tool.name===call.data.name)) {
            try { return response(message.id,textResult(await callLibrary(server,call.data.name,call.data.arguments))); }
            catch (error) { return response(message.id,textResult(error instanceof McpUploadError ? error.message : error instanceof z.ZodError ? "Datos inválidos. Revisa los campos de la herramienta." : "No se pudo acceder a la biblioteca. Verifica permisos, referencias y límites.",true)); }
        }
        if (call.data.name === "generate_image" && supportsMedia(server, "image")) return response(message.id, await submit(server, "image", call.data.arguments));
        if (call.data.name === "generate_video" && supportsMedia(server, "video")) return response(message.id, await submit(server, "video", call.data.arguments));
        if (call.data.name === "get_generation") return response(message.id, await getGeneration(req, server, call.data.arguments));
        return rpcError(message.id, -32602, "Herramienta no disponible.");
    }
    if (message.id === undefined) return new NextResponse(null, { status: 202 });
    return rpcError(message.id, -32601, "Método no encontrado.");
}

export async function GET() {
    return NextResponse.json({ error: "Este MCP usa Streamable HTTP. Envía solicitudes JSON-RPC por POST." }, { status: 405, headers: { Allow: "POST" } });
}
