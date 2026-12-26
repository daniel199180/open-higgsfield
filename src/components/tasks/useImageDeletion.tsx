"use client";

import { useRef, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { revalidateImageTasks } from "@/hooks/useImageTasks";

interface DeleteTarget {
    taskId: string;
    index?: number;
    onDeleted?: () => void;
}

export function useImageDeletion() {
    const [target, setTarget] = useState<DeleteTarget | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const pending = useRef(false);
    const cancel = useRef<HTMLButtonElement>(null);

    function requestDelete(taskId: string, index?: number, onDeleted?: () => void) {
        if (pending.current) return;
        setError("");
        setTarget({ taskId, index, onDeleted });
    }

    async function confirm() {
        if (!target || pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        const query = target.index === undefined ? "" : `?index=${target.index}`;
        try {
            const response = await fetch(`/api/image-tasks/${encodeURIComponent(target.taskId)}${query}`, { method: "DELETE" });
            if (!response.ok) {
                const body = await response.json().catch(() => ({}));
                setError(body.error || "No se pudo eliminar. Inténtalo de nuevo.");
                return;
            }
            setTarget(null);
            target.onDeleted?.();
            void revalidateImageTasks();
            window.dispatchEvent(new Event("open-higgsfield:gallery-updated"));
        } catch {
            setError("No se pudo eliminar. Inténtalo de nuevo.");
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }

    const confirmation = <Dialog open={!!target} onOpenChange={open => { if (!open && !pending.current) setTarget(null); }}>
        <DialogContent initialFocus={cancel} showCloseButton={false} className="rounded-2xl border border-white/10 bg-[#161616] p-6 text-white sm:max-w-md">
            <span className="grid size-11 place-items-center rounded-xl bg-brand/10 text-brand"><Trash2 size={21} /></span>
            <DialogTitle>{target?.index === undefined ? "¿Eliminar esta generación?" : "¿Eliminar esta imagen?"}</DialogTitle>
            <DialogDescription className="leading-6 text-white/70">
                El borrado es definitivo. Se conservarán las fotos subidas y las referencias que necesiten otras generaciones o ediciones guardadas.
            </DialogDescription>
            {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
            <div className="flex justify-end gap-2">
                <DialogClose ref={cancel} type="button" disabled={busy} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm hover:bg-white/10">Cancelar</DialogClose>
                <button type="button" disabled={busy} onClick={() => void confirm()} className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold hover:bg-[#005e79] disabled:opacity-50">
                    {busy && <Loader2 size={15} className="animate-spin" />}{busy ? "Eliminando…" : "Eliminar"}
                </button>
            </div>
        </DialogContent>
    </Dialog>;
    return { requestDelete, confirmation };
}
