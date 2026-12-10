export interface GenerationErrorBody {
    error?: string;
    field?: string;
    limit?: number;
    reference?: string;
}

const messageKeys = [
    "ERR_OPENROUTER_PARAMETERS", "ERR_OPENROUTER_FIELD_REJECTED", "ERR_OPENROUTER_CONTENT_REJECTED",
    "ERR_OPENROUTER_INVALID_OPTION", "ERR_OPENROUTER_REFERENCE_LIMIT",
] as const;

type ErrorKey = typeof messageKeys[number];
type ErrorValues = { field: string; limit: number };

/** Translate provider diagnostics while keeping existing errors usable as text or codes. */
export function generationErrorText(body: GenerationErrorBody, translate: (key: ErrorKey, values: ErrorValues) => string) {
    const key = messageKeys.find(key => key === body.error);
    if (!key) return body.error;
    const message = translate(key, { field: body.field ?? "", limit: body.limit ?? 0 });
    if (!body.reference) return message;
    const system = body.reference.startsWith("HIG-") ? "Hig" : "OpenRouter";
    return `${message} (${system} ID ${body.reference})`;
}
