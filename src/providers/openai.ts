import { getConnectionForProvider } from "@/lib/connection-store";
import { detectGeneratedMediaType } from "@/lib/media-download";
import { getMediaUrls } from "./utils";
import { isOpenAIEditModel, OPENAI_IMAGE_SIZES } from "@/lib/openai-edit-models";
import { providerFetch } from "./secure-fetch";
import sharp from "sharp";
import type { GenerationProvider, ProviderGenerationRequest, ProviderPollResult, ProviderSubmission } from "./types";

function imageBlob(value: string, mask = false): Blob {
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match || (mask && match[1] !== "png") || match[2].length > 28 * 1024 * 1024) throw new Error("ERR_OPENAI_INVALID_INPUT");
    const data = Buffer.from(match[2], "base64");
    const type = "image/" + match[1];
    if (!data.length || data.length > 20 * 1024 * 1024 || detectGeneratedMediaType(data) !== type) throw new Error("ERR_OPENAI_INVALID_INPUT");
    return new Blob([new Uint8Array(data)], { type });
}

function reportedTokens(value: unknown): number | undefined {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export class OpenAIProvider implements GenerationProvider {
    readonly id = "openai" as const;

    async submit(request: ProviderGenerationRequest): Promise<ProviderSubmission> {
        if (request.mediaType !== "image" || !isOpenAIEditModel(request.providerModelId)) throw new Error("ERR_OPENAI_MODEL_UNSUPPORTED");
        const connection = await getConnectionForProvider(this.id, request.connectionId);
        if (!connection?.credentials.apiKey) throw new Error("ERR_OPENAI_API_KEY_NOT_CONFIGURED");
        const quality = request.params.field_values?.quality ?? "medium";
        const size = request.params.size ?? OPENAI_IMAGE_SIZES[request.params.aspect_ratio ?? "auto"];
        if (typeof quality !== "string" || !["low", "medium", "high"].includes(quality) || !Object.values(OPENAI_IMAGE_SIZES).includes(size)) {
            throw new Error("ERR_OPENAI_INVALID_OPTIONS");
        }
        const options = { model: request.providerModelId, prompt: request.params.prompt, quality, size, output_format: "png", n: 1 };
        const { mask, source, ...images } = request.media.images ?? {};
        const references = getMediaUrls({ images: { source, ...images }, reference_images: request.media.reference_images });
        if (references.length > 16 || (mask && !source)) throw new Error("ERR_OPENAI_INVALID_INPUT");
        const headers = new Headers({ Authorization: `Bearer ${connection.credentials.apiKey}` });
        let body: FormData | string;
        if (references.length) {
            const form = new FormData();
            for (const [key, value] of Object.entries(options)) form.set(key, String(value));
            for (const [index, value] of references.entries()) {
                const image = imageBlob(value);
                form.append("image[]", image, `input-${index}.${image.type === "image/png" ? "png" : "jpg"}`);
            }
            if (mask) form.set("mask", imageBlob(mask, true), "mask.png");
            body = form;
        } else {
            headers.set("Content-Type", "application/json");
            body = JSON.stringify(options);
        }

        let response: Response;
        try {
            response = await providerFetch("openai", references.length ? "/v1/images/edits" : "/v1/images/generations", {
                method: "POST", headers, body,
            });
        } catch (error) {
            throw new Error(error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "ERR_OPENAI_TIMEOUT" : "ERR_OPENAI_NETWORK");
        }
        if (!response.ok) {
            // Do not echo provider error text: it may contain portions of the prompt or request.
            const code = response.status === 401 || response.status === 403 ? "ERR_OPENAI_AUTH"
                : response.status === 402 || response.status === 429 ? "ERR_OPENAI_LIMIT"
                : response.status === 400 ? "ERR_OPENAI_REJECTED_INPUT" : "ERR_OPENAI_UPSTREAM";
            throw new Error(code);
        }
        const payload = await response.json().catch(() => null) as { data?: Array<{ b64_json?: string }>; usage?: Record<string, unknown> } | null;
        const encoded = payload?.data?.[0]?.b64_json;
        if (typeof encoded !== "string" || encoded.length > 36 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("ERR_OPENAI_INVALID_RESPONSE");
        const bytes = Buffer.from(encoded, "base64");
        if (!bytes.length || bytes.length > 24 * 1024 * 1024 || detectGeneratedMediaType(bytes) !== "image/png") throw new Error("ERR_OPENAI_INVALID_RESPONSE");
        try {
            const meta = await sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" }).metadata();
            if (meta.format !== "png" || !meta.width || !meta.height) throw new Error("invalid output");
        } catch { throw new Error("ERR_OPENAI_INVALID_RESPONSE"); }
        const usage = payload?.usage;
        return { status: "COMPLETED", assets: [{ data: bytes, mimeType: "image/png" }], usage: {
            inputTokens: reportedTokens(usage?.input_tokens), outputTokens: reportedTokens(usage?.output_tokens), totalTokens: reportedTokens(usage?.total_tokens),
        } };
    }

    async poll(): Promise<ProviderPollResult> {
        throw new Error("ERR_OPENAI_POLL_UNSUPPORTED");
    }
}
