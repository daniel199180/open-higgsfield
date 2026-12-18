export interface GenerationErrorBody {
    error?: string;
    field?: string;
    limit?: number;
    reference?: string;
    retryAfter?: number;
}

const messageKeys = [
    "ERR_OPENROUTER_PARAMETERS", "ERR_OPENROUTER_FIELD_REJECTED", "ERR_OPENROUTER_CONTENT_REJECTED",
    "ERR_OPENROUTER_INVALID_OPTION", "ERR_OPENROUTER_REFERENCE_LIMIT",
    "ERR_OPENROUTER_CREDITS", "ERR_OPENROUTER_KEY_LIMIT", "ERR_OPENROUTER_WORKSPACE_BUDGET",
    "ERR_OPENROUTER_GUARDRAIL_BUDGET", "ERR_OPENROUTER_IN_FLIGHT", "ERR_OPENROUTER_REQUEST_BUDGET",
    "ERR_OPENROUTER_AVAILABLE_CREDITS",
] as const;

type ErrorKey = typeof messageKeys[number] | "ERR_OPENROUTER_RETRY_AFTER";
type ErrorValues = { field: string; limit: number; seconds: number };

/** Translate provider diagnostics while keeping existing errors usable as text or codes. */
export function generationErrorText(body: GenerationErrorBody, translate: (key: ErrorKey, values: ErrorValues) => string) {
    const key = messageKeys.find(key => key === body.error);
    if (!key) return body.error;
    const values = { field: body.field ?? "", limit: body.limit ?? 0, seconds: body.retryAfter ?? 0 };
    let message = translate(key, values);
    if (key === "ERR_OPENROUTER_IN_FLIGHT" && values.seconds > 0) {
        message += " " + translate("ERR_OPENROUTER_RETRY_AFTER", values);
    }
    if (!body.reference) return message;
    const system = body.reference.startsWith("HIG-") ? "Hig" : "OpenRouter";
    return `${message} (${system} ID ${body.reference})`;
}
