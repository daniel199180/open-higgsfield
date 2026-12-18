import type { GenerationErrorBody } from "./generation-error-text";

type VideoResponse = GenerationErrorBody & { task_id?: string; received?: boolean };
const endpoint = "/api/generate";

async function readResult(response: Response): Promise<VideoResponse | undefined> {
    if (response.status === 413) return { error: "La carga supera el límite. Usa hasta 30 MB por video y menos de 32 MB en total." };
    const body = await response.json().catch(() => null);
    if (response.ok && typeof body?.task_id === "string" && body.task_id) return body;
    if (!response.ok && typeof body?.error === "string") return body;
}

/** Exactly one POST. If its reply is lost, only read the authenticated receipt. */
export async function submitVideo(body: FormData, progress: (message: string) => void): Promise<VideoResponse> {
    const headers = { "Idempotency-Key": crypto.randomUUID() };
    progress("Enviando el video y las referencias…");
    const response = await fetch(endpoint, { method: "POST", headers, body }).catch(() => null);
    const result = response && await readResult(response);
    if (result) return result;

    progress("Comprobando si el servidor recibió la solicitud…");
    let received = false;
    for (const delay of [0, 1500, 3500]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const receipt = await fetch(endpoint, { method: "GET", headers, cache: "no-store", signal: AbortSignal.timeout(5000) }).catch(() => null);
        if (!receipt) continue;
        if (receipt.status === 202) {
            received = true;
            progress("El servidor recibió la solicitud y está preparando el video…");
            continue;
        }
        const saved = await readResult(receipt);
        if (saved) return saved;
    }
    return { error: received
        ? "El servidor recibió la solicitud. Revisa el historial antes de volver a generar para evitar un cargo duplicado."
        : "Se interrumpió la conexión y no pudimos confirmar el envío. Revisa el historial antes de volver a generar." };
}
