import "server-only";
import { getStoredConnection } from "./connection-store";
import type { PublicMcpServerConfig } from "./mcp-server-store";
import { getDynamicCatalog } from "@/providers/catalog";
import type { ModelCapabilities } from "@/models/capabilities/types";
import { hasActiveModelApi } from "./model-availability";

type Scope = Pick<PublicMcpServerConfig, "connectionId" | "modelAccess" | "imageModelIds" | "videoModelIds">;
export type MediaType = "image" | "video";

export function supportsMedia(server: Scope, type: MediaType) {
    return server.modelAccess === "all" || (type === "image" ? server.imageModelIds : server.videoModelIds).length > 0;
}

// Re-read the enabled connections for discovery AND execution. Never trust a client-supplied model prefix.
export async function mcpModels(server: Scope, type: MediaType) {
    if (!supportsMedia(server, type)) return [];
    const all = server.connectionId === "all" && server.modelAccess === "all";
    const connection = all ? undefined : await getStoredConnection(server.connectionId);
    if (!all && !connection?.enabled) return [];
    const models = (await getDynamicCatalog(type, connection?.provider, connection?.id)).filter(hasActiveModelApi);
    if (server.modelAccess === "all") return models;
    const byId = new Map(models.map((model) => [model.id, model]));
    const ids = type === "image" ? server.imageModelIds : server.videoModelIds;
    return ids.map((id) => byId.get(id)).filter((model): model is ModelCapabilities => !!model);
}

export function describeModel(model: ModelCapabilities, type: MediaType) {
    return {
        type,
        id: model.id,
        name: model.label,
        provider: model.provider,
        alias: model.provider_model_id,
        aspect_ratios: model.aspect_ratio ? model.aspect_ratio.options?.map((pair) => pair[1]) : undefined,
        durations: model.duration ? model.duration.options : undefined,
        resolutions: model.resolution_variant ? model.resolution_variant.options : undefined,
        inputs: model.media_slots.map(({ kind, required, maxItems }) => ({ kind, required: !!required, maxItems })),
        parameters: model.custom_fields?.map(({ id, options, minimum, maximum }) => ({
            id,
            options,
            minimum,
            maximum,
        })),
    };
}
