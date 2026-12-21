import type { TaskEvent } from "@/types";

const uncertain = "No se pudo confirmar el resultado. Revisa la galería y el consumo antes de volver a generar.";

/** Follow the original task without resubmitting a billable edit. */
export function waitForImageEdit(taskId: string, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const stream = new EventSource(`/api/events/${encodeURIComponent(taskId)}`);
        const timeout = setTimeout(cancel, 16 * 60_000);
        function cancel() { finish(uncertain); }
        function finish(message?: string) {
            clearTimeout(timeout);
            signal.removeEventListener("abort", cancel);
            stream.close();
            if (message) reject(new Error(message));
            else resolve();
        }
        signal.addEventListener("abort", cancel);
        stream.onerror = () => {
            // EventSource reconnects automatically after a temporary network loss.
            if (stream.readyState === EventSource.CLOSED) cancel();
        };
        stream.onmessage = ({ data }) => {
            let event: TaskEvent;
            try { event = JSON.parse(data); } catch { cancel(); return; }
            if (event.type === "completed") finish();
            if (event.type === "timeout") cancel();
            if (event.type === "failed" || event.type === "error") {
                const detail = event.message && !/^(failed|error|cancelled)$/i.test(event.message) ? ` (${event.message})` : "";
                finish(`El proveedor no completó la edición${detail}. Revisa el modelo, la conexión y los créditos antes de reintentar.`);
            }
        };
    });
}
