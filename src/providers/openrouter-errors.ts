// Provider text may contain prompts, URLs or credentials. Only expose known fields and IDs.
const fields = new Set(["prompt", "model", "resolution", "aspect_ratio", "size", "seed", "n", "quality", "complexity", "output_format", "background", "output_compression", "frame_count", "frame_duration_ms", "input_references", "duration", "frame_images", "generate_audio"]);

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function parseRaw(raw: unknown) {
    if (typeof raw !== "string") return record(raw);
    if (raw.length > 32768) return {};
    try { return record(JSON.parse(raw)); } catch { return {}; }
}

function knownField(value: unknown) {
    if (typeof value !== "string") return undefined;
    if (/^(?:image|images|input_references)(?:\[\d*\]|\.\d+)?(?:\.(?:image|audio|video)_url(?:\.url)?)?$/.test(value)) return "input_references";
    return fields.has(value) ? value : undefined;
}

export class OpenRouterInputError extends Error {
    constructor(code: string, readonly field?: string, readonly reference?: string, readonly limit?: number) {
        super(code);
    }

    get rejectedLocally() {
        return this.message === "ERR_OPENROUTER_INVALID_OPTION" || this.message === "ERR_OPENROUTER_REFERENCE_LIMIT";
    }

    get body() {
        return { error: this.message, field: this.field, reference: this.reference, limit: this.limit };
    }
}

// Only interpret documented billing metadata. Messages and remedy_hint are untrusted.
function budgetCode(status: 402 | 403, metadata: Record<string, unknown>) {
    switch (metadata.limit_source) {
        case "openrouter_key_limit": return "ERR_OPENROUTER_KEY_LIMIT";
        case "openrouter_workspace_budget": return "ERR_OPENROUTER_WORKSPACE_BUDGET";
        case "openrouter_guardrail_budget": return "ERR_OPENROUTER_GUARDRAIL_BUDGET";
    }
    if (status !== 402) return;
    if (metadata.limit_source === "openrouter_in_flight_budget") return "ERR_OPENROUTER_IN_FLIGHT";
    if (metadata.limit_source === "openrouter_credits") {
        return metadata.reason === "weight_exceeds_budget"
            ? "ERR_OPENROUTER_REQUEST_BUDGET" : "ERR_OPENROUTER_AVAILABLE_CREDITS";
    }
    return "ERR_OPENROUTER_CREDITS";
}

type BudgetCode = NonNullable<ReturnType<typeof budgetCode>>;

export class OpenRouterBudgetError extends Error {
    constructor(readonly code: BudgetCode, readonly status: 402 | 403,
        readonly reference?: string, readonly retryAfter?: number) {
        super(code);
    }

    get body() {
        return { error: this.code, reference: this.reference, retryAfter: this.retryAfter };
    }
}

export function openRouterFailure(httpStatus: number, payload: unknown, headerId?: string | null) {
    const body = record(payload);
    const detail = record(body.error);
    const providerStatus = typeof detail.code === "number" && Number.isInteger(detail.code)
        && detail.code >= 400 && detail.code <= 599 ? detail.code : undefined;
    const status = httpStatus >= 400 ? httpStatus : providerStatus;
    const message = typeof detail.message === "string" ? detail.message : "";
    let code = "ERR_OPENROUTER_REQUEST_FAILED";
    if (status === 401) code = "ERR_OPENROUTER_AUTH";
    else if (status === 403) code = "ERR_OPENROUTER_FORBIDDEN";
    else if (status === 404) code = "ERR_OPENROUTER_MODEL_UNAVAILABLE";
    else if (status === 408 || status === 504) code = "ERR_OPENROUTER_TIMEOUT";
    else if (status === 429) code = "ERR_OPENROUTER_RATE_LIMIT";
    else if (status === 400 || status === 422) code = "ERR_OPENROUTER_PARAMETERS";
    else if (status && status >= 500) code = "ERR_OPENROUTER_PROVIDER_UNAVAILABLE";
    // Known policy/routing failures can be returned with several status codes.
    if (/no endpoints.*(?:privacy|data policy|data collection|zdr)/i.test(message)) code = "ERR_OPENROUTER_PRIVACY";
    const metadata = record(detail.metadata);
    let budget: { code: BudgetCode; status: 402 | 403 } | undefined;
    if (status === 402 || status === 403) {
        const billingCode = budgetCode(status, metadata);
        if (billingCode) {
            budget = { code: billingCode, status };
            code = billingCode;
        }
    }
    const raw = parseRaw(metadata.raw);
    const upstream = raw.error ? record(raw.error) : raw;
    let field: string | undefined;
    if (code === "ERR_OPENROUTER_PARAMETERS") {
        field = knownField(upstream.param) ?? knownField(detail.param);
        const reasons = [detail.code, upstream.code];
        if (!field && reasons.some(reason => reason === "invalid_image" || reason === "invalid_image_format" || reason === "invalid_image_url")) field = "input_references";
        if (reasons.some(value => value === "content_policy_violation" || value === "moderation_blocked")) {
            code = "ERR_OPENROUTER_CONTENT_REJECTED";
            field = undefined;
        } else if (field) code = "ERR_OPENROUTER_FIELD_REJECTED";
        else if (/reference[_ ]videos?|video_url|input video|frame rate|\bfps\b/i.test([message, upstream.message].filter(v => typeof v === "string").join(" "))) {
            code = "ERR_OPENROUTER_FIELD_REJECTED";
            field = "video de referencia";
        }
    }
    const requestId = [body.id, metadata.generation_id, headerId].find(
        (id): id is string => typeof id === "string" && /^gen-(?:img-|vid-)?[0-9]{8,16}-[a-zA-Z0-9]{6,64}$/.test(id)
    );
    return {
        code, httpStatus,
        ...(providerStatus ? { providerStatus } : {}),
        ...(field ? { field } : {}),
        ...(requestId ? { requestId } : {}),
        ...(budget ? { budget } : {}),
    };
}
