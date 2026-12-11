import { modelOptionLabel } from "@/i18n/model-option";
import type { CustomFieldCapability } from "@/models/capabilities/types";
import { ControlChoices } from "./ControlChoices";

interface Props {
    fields: CustomFieldCapability[];
    values: Record<string, unknown>;
    onChange: (id: string, value: unknown) => void;
    singleOutput?: boolean;
}

export function ModelFields({ fields, values, onChange, singleOutput }: Props) {
    if (!fields.length) return null;
    return <div className="grid w-full min-w-0 gap-3 border-t border-white/10 pt-3">
        {fields.map(field => {
            const fixed = singleOutput && field.id === "n";
            const value = fixed ? 1 : values[field.id] ?? field.default ?? "";
            if (field.type === "select" && field.options) {
                return <ControlChoices key={field.id} label={field.label} selected={[String(value)]} disabled={fixed}
                    options={field.options.map(o => [o, modelOptionLabel(o)])} onSelect={v => onChange(field.id, v)} />;
            }
            if (field.type === "checkbox") {
                return <label key={field.id} className="flex items-center gap-2 text-xs text-white/80">
                    <input type="checkbox" checked={Boolean(value)} className="size-4 accent-red-500" onChange={e => onChange(field.id, e.target.checked)} />
                    {field.label}
                </label>;
            }
            return <label key={field.id} className="grid min-w-0 gap-1.5 text-xs text-white/75">{field.label}
                <input type={field.type === "number" ? "number" : "text"} value={String(value)} disabled={fixed}
                    min={field.minimum} max={field.maximum} step="any" onChange={e =>
                        onChange(field.id, field.type === "number" ? (e.target.value === "" ? undefined : e.target.valueAsNumber) : e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-sm text-white disabled:opacity-60" />
            </label>;
        })}
    </div>;
}
