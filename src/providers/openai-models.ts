import { providerFetch } from "./secure-fetch";

// /models also contains audio, realtime, Codex and Responses-only models.
// Only offer families supported by our streaming Chat Completions adapter.
export function isOpenAIChatModel(id: string): boolean {
    return /^(?:gpt-(?:4o|4\.1|5(?:\.\d+)?|6(?:\.\d+)?)(?:-(?:mini|nano|astra|sol|terra|luna|chat-latest))?|o[34](?:-mini)?)(?:-\d{4}-\d{2}-\d{2})?$/.test(id);
}

export async function openAIModelIds(apiKey: string): Promise<string[]> {
    const response = await providerFetch("openai", "/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`ERR_OPENAI_CONNECTION_FAILED: ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload?.data)) throw new Error("ERR_OPENAI_INVALID_RESPONSE");
    return [...new Set<string>(payload.data.map((model: { id?: unknown } | null) => model?.id)
        .filter((id: unknown) => typeof id === "string" && id.length > 0))];
}
