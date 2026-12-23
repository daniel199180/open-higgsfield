import { ArrowLeft, Folder } from "lucide-react";
import { OPEN_UNCENSORED_LABEL } from "@/lib/media-folder";

export function MediaFolderButton({ open, onChange }: { open: boolean; onChange: (open: boolean) => void }) {
    const Icon = open ? ArrowLeft : Folder;
    return <button type="button" aria-label={(open ? "Salir de " : "Abrir carpeta ") + OPEN_UNCENSORED_LABEL}
        aria-pressed={open} onClick={() => onChange(!open)}
        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-[#151515] px-3 text-xs font-semibold text-white/70 hover:text-white aria-pressed:border-brand/50 aria-pressed:bg-brand/10 aria-pressed:text-brand">
        <Icon size={16} aria-hidden="true" />{OPEN_UNCENSORED_LABEL}
    </button>;
}
