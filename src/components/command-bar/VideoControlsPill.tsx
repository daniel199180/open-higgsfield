"use client";

import { modelOptionLabel } from "@/i18n/model-option";
import type { ModelCapabilities } from "@/models/capabilities/types";
import type { SettingsValues } from "@/components/studio/SettingsPanel";
import { ControlChoices } from "./ControlChoices";
import { ModelFields } from "./ModelFields";

interface Props {
    model: ModelCapabilities;
    settings: SettingsValues;
    onSettingsChange: (settings: SettingsValues) => void;
}

export function VideoControlsPill({ model, settings, onSettingsChange }: Props) {
    const update = (partial: Partial<SettingsValues>) => onSettingsChange({ ...settings, ...partial });
    const inputClass = "mt-1 w-full rounded-lg border border-white/15 bg-black/25 px-3 py-2 text-sm text-white";
    return <div className="grid w-full min-w-0 gap-3 text-xs text-white/75">
        {model.negative_prompt && <label>Prompt negativo
            <input className={inputClass} value={settings.negativePrompt} onChange={e => update({ negativePrompt: e.target.value })} />
        </label>}
        {model.cfg_scale && <label>Escala CFG · {settings.cfgScale.toFixed(2)}
            <input type="range" min="0" max="1" step="0.01" value={settings.cfgScale} className="block w-full accent-red-500"
                onChange={e => update({ cfgScale: e.target.valueAsNumber })} />
        </label>}
        {!model.custom_fields.some(f => f.id === "seed") && <label>Semilla
            <input type="number" className={inputClass} value={settings.seed} onChange={e => update({ seed: e.target.value })} />
        </label>}
        {model.shot_type && <ControlChoices label="Tipo de plano" options={[["single","Plano único"],["multi","Varios planos"]]}
            selected={[settings.shotType]} onSelect={shotType => update({ shotType })} />}
        {model.style && <ControlChoices label="Estilo" options={["none", "anime", "3d", "clay", "cyberpunk", "comic"].map(s => [s, modelOptionLabel(s)])}
            selected={[settings.style]} onSelect={style => update({ style })} />}
        <ModelFields fields={model.custom_fields} values={settings.fieldValues}
            onChange={(id, value) => update({ fieldValues: { ...settings.fieldValues, [id]: value },
                ...(id === "seed" ? { seed: String(value ?? "-1") } : {}) })} />
    </div>;
}
