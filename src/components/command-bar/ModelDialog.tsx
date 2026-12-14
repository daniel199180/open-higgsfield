"use client";

import { useState } from "react";
import { Check, ChevronDown, Film, ImageIcon, Search, Wand2, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { hasActiveModelApi, modelProviderName } from "@/lib/model-availability";
import type { ModelCapabilities } from "@/models/capabilities/types";

interface Props {
    models: ModelCapabilities[];
    selectedId: string;
    onSelect: (id: string) => void;
    media: "imagen" | "video" | "carrusel";
    hint?: string;
    incompatible?: (model: ModelCapabilities) => string | undefined;
}

export function ModelDialog(props: Props) {
    const [open, setOpen] = useState(false);
    const selected = props.models.find(model => model.id === props.selectedId);
    const label = hasActiveModelApi(selected) ? selected!.label : "Elige modelo";

    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger type="button" title="Seleccionar modelo" className="inline-flex h-9 min-w-0 max-w-full items-center gap-2 rounded-[14px] border border-white/10 bg-white/[.04] px-3 text-xs font-bold hover:bg-white/10">
            <Wand2 size={14} className="shrink-0" /><span className="truncate">{label}</span><ChevronDown size={14} className="shrink-0 text-white/55" />
        </DialogTrigger>
        <DialogContent initialFocus={false} showCloseButton={false} className="flex h-[min(82dvh,710px)] max-w-[calc(100%-1.25rem)] flex-col gap-0 overflow-hidden rounded-3xl border border-white/10 bg-[#131313] p-0 text-white shadow-2xl sm:max-w-[min(94vw,960px)]">
            <ModelCatalog {...props} onSelect={id => { props.onSelect(id); setOpen(false); }} />
        </DialogContent>
    </Dialog>;
}

function ModelCatalog({ models, selectedId, onSelect, media, hint, incompatible }: Props) {
    const [query, setQuery] = useState("");
    const [provider, setProvider] = useState("");
    const active = models.filter(hasActiveModelApi);
    const providers = [...new Set(active.map(modelProviderName))].sort((a, b) => a.localeCompare(b));
    const terms = query.toLocaleLowerCase("es").trim().split(/\s+/);
    const filtered = active.filter(model => {
        const name = modelProviderName(model);
        if (provider && name !== provider) return false;
        const text = [model.label, model.provider_model_id, name, model.family].join(" ").toLocaleLowerCase("es");
        return terms.every(term => text.includes(term));
    }).sort((a, b) => (b.sort_key ?? 0) - (a.sort_key ?? 0) || a.label.localeCompare(b.label));
    const Icon = media === "video" ? Film : ImageIcon;
    return <>
        <header className="shrink-0 space-y-4 border-b border-white/10 p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <DialogTitle className="flex items-center gap-2 text-lg font-semibold"><Wand2 size={20} className="text-[#ff6868]" />Modelos de {media}</DialogTitle>
                    <DialogDescription className="mt-1.5 text-xs leading-5 text-white/55">{hint ?? "Elige un modelo de tus proveedores activos."}</DialogDescription>
                </div>
                <DialogClose type="button" aria-label="Cerrar" className="grid size-9 shrink-0 place-items-center rounded-full bg-white/5 text-white/70 hover:bg-white/10"><X size={18} /></DialogClose>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
                <label className="flex h-11 min-w-0 items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 text-white/50 focus-within:border-white/40 sm:flex-1">
                    <Search size={17} className="shrink-0" />
                    <input type="search" aria-label={`Buscar modelos de ${media}`} value={query} onChange={e => setQuery(e.target.value)}
                        placeholder="Buscar modelo o proveedor…" className="w-full min-w-0 bg-transparent text-sm text-white outline-none placeholder:text-white/45" />
                </label>
                <select aria-label="Filtrar por proveedor" value={provider} onChange={e => setProvider(e.target.value)}
                    className="h-11 rounded-xl border border-white/15 bg-[#222] px-3 text-sm sm:w-60">
                    <option value="">Todos los proveedores</option>
                    {providers.map(name => <option key={name} value={name}>{name}</option>)}
                </select>
            </div>
        </header>
        <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-white/60 sm:px-6">
            <span role="status">{filtered.length} {filtered.length === 1 ? "modelo" : "modelos"}</span>
            {(query || provider) && <button type="button" className="text-white/80 hover:underline" onClick={() => { setQuery(""); setProvider(""); }}>Limpiar filtros</button>}
        </div>
        <div key={provider + ":" + query} className="model-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-6">
            {!filtered.length && <p className="py-14 text-center text-sm text-white/60">{active.length ? "No hay coincidencias con estos filtros." : "No hay modelos disponibles. Revisa las conexiones de API."}</p>}
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map(model => {
                    const selected = selectedId === model.id;
                    const reason = incompatible?.(model);
                    return <button key={model.id} type="button" aria-pressed={selected} disabled={!!reason} onClick={() => onSelect(model.id)}
                        className="group flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-white/10 bg-white/[.035] p-4 text-left transition enabled:hover:border-white/30 enabled:hover:bg-white/[.07] focus-visible:outline-2 focus-visible:outline-[#ff6868] disabled:opacity-55 aria-pressed:border-[#ff5959]/70 aria-pressed:bg-[#ff4d4d]/10">
                        <span className="flex w-full items-center gap-2 text-xs text-white/60">
                            <Icon size={15} />{modelProviderName(model)}
                            {selected && <Check size={17} className="ml-auto text-[#ff6868]" />}
                        </span>
                        <span className="w-full font-semibold [overflow-wrap:anywhere]">{model.label}</span>
                        {reason ? <span className="text-xs text-amber-200">{reason}</span> :
                            model.provider_model_id && model.provider_model_id !== model.label && <span className="w-full truncate text-xs text-white/45" title={model.provider_model_id}>{model.provider_model_id}</span>}
                    </button>;
                })}
            </div>
        </div>
    </>;
}
