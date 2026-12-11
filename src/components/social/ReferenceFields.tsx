"use client";

import { applications, categories, priorities, type ReferenceOptions } from "@/social/visual-references";

const input = "mt-1.5 block w-full min-w-0 rounded-xl border border-white/15 bg-[#101010] px-3 py-2.5 text-xs text-white focus:border-red-400";
const selectors = [
    ["category", "Qué tomar de la imagen", categories, "style"],
    ["applyTo", "Aplicar en", applications, "all"],
    ["priority", "Prioridad", priorities, "normal"],
] as const;

export function ReferenceFields({ value, onChange }: {
    value: ReferenceOptions; onChange: (patch: Partial<ReferenceOptions>) => void;
}) {
    return <div className="grid min-w-0 gap-3 text-xs text-white/70 @min-[440px]:grid-cols-2">
        <label className="min-w-0">Nombre para mencionar
            <input className={input} pattern="[a-z][a-z0-9_\-]{0,39}" required maxLength={40} value={value.name}
                title="Empieza con una letra y usa minúsculas, números o guiones."
                onChange={event => onChange({ name: event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") })} />
        </label>
        {selectors.map(([key, label, options, fallback]) => <label className="min-w-0" key={key}>{label}
            <select className={input} value={value[key] ?? fallback} onChange={event => onChange({ [key]: event.target.value })}>
                {Object.entries(options).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
        </label>)}
        <label className="col-span-full mt-1">
            <span className="flex justify-between">Influencia orientativa <strong className="text-white">{value.influence ?? 70}%</strong></span>
            <input type="range" className="mt-1 block h-6 w-full accent-[#ff4d4d]" min={1} max={100} value={value.influence ?? 70}
                aria-label="Influencia orientativa" onChange={event => onChange({ influence: Number(event.target.value) })} />
            <span className="text-[11px] leading-4 text-white/50">La IA interpreta este porcentaje como una indicación de estilo.</span>
        </label>
        {(["keep", "ignore"] as const).map(key => <label className="min-w-0" key={key}>{key === "keep" ? "Qué conservar" : "Qué ignorar"}
            <textarea value={value[key] ?? ""} maxLength={200} rows={2} className={input + " resize-y"}
                placeholder={key === "keep" ? "Ej. Luz natural y espacio libre" : "Ej. Precio, fondo y textos"}
                onChange={event => onChange({ [key]: event.target.value })} />
        </label>)}
        <div className="col-span-full flex flex-wrap gap-x-5 gap-y-2">
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[#ff4d4d]" checked={value.enabled !== false} onChange={event => onChange({ enabled: event.target.checked })} />Usar al generar</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[#ff4d4d]" checked={!!value.approved} onChange={event => onChange({ approved: event.target.checked })} />Diseño aprobado</label>
        </div>
    </div>;
}
