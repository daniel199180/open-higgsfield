import type { GeneratedAsset, GenerationProvider, ProviderGenerationRequest, ProviderPollRequest, ProviderPollResult, ProviderSubmission } from "./types";
import { getConnectionForProvider } from "@/lib/connection-store";
import { getImageUrl, getMediaUrls } from "./utils";
import { providerFetch } from "./secure-fetch";
import { readGeneratedMediaResponse } from "@/lib/media-download";

type Connection = Awaited<ReturnType<typeof getConnectionForProvider>>;

function requireConnection(connection: Connection) {
    if (!connection?.credentials.apiKey) throw new Error("ERR_OPENUNCENSORED_API_KEY_NOT_CONFIGURED");
    return connection;
}
function baseUrl(connection: NonNullable<Connection>) { return (connection.config.baseUrl || "https://api.openuncensored.com/v1").replace(/\/$/, ""); }
function headers(connection: NonNullable<Connection>) { return { Authorization: `Bearer ${connection.credentials.apiKey}`, "Content-Type": "application/json", ...(connection.config.appTitle ? { "X-Title": connection.config.appTitle } : {}) }; }
async function request<T>(url: string, connection: NonNullable<Connection>, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try { response = await providerFetch("openuncensored", url, { ...init, headers: { ...headers(connection), ...(init.headers ?? {}) } }); }
    catch (error) { throw new Error(error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "ERR_OPENUNCENSORED_TIMEOUT" : "ERR_OPENUNCENSORED_NETWORK"); }
    const payload = await response.json().catch(() => null) as { error?: unknown } | null;
    if (!response.ok || (payload?.error && !("status" in payload))) {
        if (response.status === 401) throw new Error("ERR_OPENUNCENSORED_KEY_REJECTED");
        if (response.status === 402) throw new Error("ERR_OPENUNCENSORED_CREDITS");
        if (response.status === 429) throw new Error("ERR_OPENUNCENSORED_RATE_LIMIT");
        throw new Error("ERR_OPENUNCENSORED_REQUEST_FAILED");
    }
    return payload as T;
}

export class OpenUncensoredProvider implements GenerationProvider {
    readonly id = "openuncensored" as const;
    async submit(requestInput: ProviderGenerationRequest): Promise<ProviderSubmission> {
        const connection = requireConnection(await getConnectionForProvider(this.id, requestInput.connectionId));
        const values = requestInput.params.field_values ?? {};
        if (requestInput.mediaType === "image") {
            const references = getMediaUrls(requestInput.media);
            const payload = { model: requestInput.providerModelId, prompt: requestInput.params.prompt, n: Number(values.n ?? 1), size: String(values.size ?? requestInput.params.size ?? "") || undefined, negative_prompt: requestInput.params.negative_prompt || undefined, response_format: "b64_json", ...(references.length ? { images: references } : {}) };
            const response = await request<{ data?: Array<{ b64_json?: string; url?: string }> }>(`${baseUrl(connection)}${references.length ? "/images/edits" : "/images/generations"}`, connection, { method: "POST", body: JSON.stringify(payload) });
            const assets: GeneratedAsset[] = (response.data ?? []).flatMap((item): GeneratedAsset[] => item.b64_json ? [{ data: Buffer.from(item.b64_json, "base64"), mimeType: "image/png" }] : item.url ? [{ url: item.url, mimeType: "image/png" }] : []);
            if (!assets.length) throw new Error("ERR_NO_IMAGE_GENERATED");
            return { status: "COMPLETED", assets };
        }
        const image = getImageUrl(requestInput.media, "start_image", "image", "input_image");
        if (!image) throw new Error("ERR_SLOT_REQUIRED: Start frame");
        const response = await request<{ id?: string; status?: string }>(`${baseUrl(connection)}/videos`, connection, { method: "POST", body: JSON.stringify({ model: requestInput.providerModelId, prompt: requestInput.params.prompt, image, seconds: requestInput.params.duration ? Number(requestInput.params.duration) : undefined, resolution: requestInput.params.resolution || undefined }) });
        if (!response.id) throw new Error("ERR_OPENUNCENSORED_REQUEST_FAILED");
        return { status: "CREATED", providerTaskId: response.id, operation: { connectionId: connection.id, jobId: response.id } };
    }
    async poll(requestInput: ProviderPollRequest): Promise<ProviderPollResult> {
        const operation = requestInput.operation as { connectionId?: string; jobId?: string };
        const connection = requireConnection(await getConnectionForProvider(this.id, operation?.connectionId));
        if (!operation?.jobId) return { status: "ERROR", error: "ERR_OPENUNCENSORED_REQUEST_FAILED", operation };
        const job = await request<{ id?: string; status?: string; error?: unknown }>(`${baseUrl(connection)}/videos/${encodeURIComponent(operation.jobId)}`, connection);
        if (["queued", "in_progress"].includes(job.status ?? "")) return { status: "IN_PROGRESS", operation };
        if (job.status !== "completed") return { status: "FAILED", error: "ERR_OPENUNCENSORED_REQUEST_FAILED", operation };
        const response = await providerFetch("openuncensored", `${baseUrl(connection)}/videos/${encodeURIComponent(operation.jobId)}/content`, { headers: headers(connection) });
        const media = await readGeneratedMediaResponse(response);
        if (!media.mimeType.startsWith("video/")) return { status: "FAILED", error: "ERR_NO_VIDEO_GENERATED", operation };
        return { status: "COMPLETED", assets: [{ data: media.data, mimeType: media.mimeType }], operation };
    }
}
