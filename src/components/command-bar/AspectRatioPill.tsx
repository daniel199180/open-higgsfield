"use client";

import { ControlChoices } from "./ControlChoices";

interface CustomFields {
    widthId: string;
    heightId: string;
    widthLabel: string;
    heightLabel: string;
    defaultWidth: number;
    defaultHeight: number;
}

interface AspectRatioPillProps {
    ratios: [string, string][];
    value?: string;
    onChange?: (ratio: string) => void;
    selectedValues?: string[];
    onSelectedValuesChange?: (ratios: string[]) => void;
    multiSelect?: boolean;
    allowAuto?: boolean;
    disabled?: boolean;
    customFields?: CustomFields | null;
    fieldValues?: Record<string, unknown>;
    onFieldChange?: (id: string, val: unknown) => void;
}

export function AspectRatioPill({ ratios, value = "", onChange, selectedValues, onSelectedValuesChange, multiSelect = false, allowAuto = true, disabled, customFields, fieldValues, onFieldChange }: AspectRatioPillProps) {
    const activeValues = selectedValues ?? (value ? [value] : []);
    const firstValue = activeValues[0] ?? "";
    function selectRatio(ratio: string) {
        if (selectedValues && onSelectedValuesChange) {
            if (!ratio) {
                onSelectedValuesChange([]);
                return;
            }
            if (ratio === "custom") {
                onSelectedValuesChange(["custom"]);
                return;
            }
            const next = multiSelect
                ? selectedValues.includes(ratio)
                    ? selectedValues.filter((selected) => selected !== ratio)
                    : [...selectedValues.filter((selected) => selected !== "custom"), ratio]
                : ratio ? [ratio] : [];
            onSelectedValuesChange(next);
            return;
        }
        onChange?.(ratio);
    }

    const options: [string, string][] = [...ratios];
    if (allowAuto && !options.some(([key]) => key === "")) options.unshift(["", "Auto"]);
    if (customFields && !options.some(([key]) => key === "custom")) options.push(["custom", "Personalizado"]);

    return (
        <div className="w-full min-w-0">
            <ControlChoices label={selectedValues ? "Formatos de imagen" : "Formato de video"}
                options={options} disabled={disabled} selected={activeValues.length ? activeValues : [""]} onSelect={selectRatio}
                note={disabled ? "La imagen de referencia determina el formato." : multiSelect ? "Puedes elegir varios formatos. El primero será el principal." : undefined} />
            {firstValue === "custom" && customFields && (
                <div className="mt-2 space-y-2">
                    <div className="flex gap-2">
                        <div className="flex-1 space-y-1">
                            <p className="text-[10px] font-semibold px-1" style={{ color: "rgba(244,247,251,.44)" }}>{customFields.widthLabel}</p>
                            <input
                                type="number"
                                min={64}
                                max={4096}
                                aria-label={customFields.widthLabel}
                                value={Number(fieldValues?.[customFields.widthId] ?? customFields.defaultWidth)}
                                onChange={(e) => onFieldChange?.(customFields.widthId, Number(e.target.value))}
                                className="w-full rounded-[8px] border px-2 py-1 text-xs bg-transparent outline-none"
                                style={{ borderColor: "rgba(255,255,255,.12)", color: "#f4f7fb" }}
                            />
                        </div>
                        <div className="flex-1 space-y-1">
                            <p className="text-[10px] font-semibold px-1" style={{ color: "rgba(244,247,251,.44)" }}>{customFields.heightLabel}</p>
                            <input
                                type="number"
                                min={64}
                                max={4096}
                                aria-label={customFields.heightLabel}
                                value={Number(fieldValues?.[customFields.heightId] ?? customFields.defaultHeight)}
                                onChange={(e) => onFieldChange?.(customFields.heightId, Number(e.target.value))}
                                className="w-full rounded-[8px] border px-2 py-1 text-xs bg-transparent outline-none"
                                style={{ borderColor: "rgba(255,255,255,.12)", color: "#f4f7fb" }}
                            />
                        </div>
                    </div>
                    <div className="h-px" style={{ background: "rgba(255,255,255,.08)" }} />
                </div>
            )}
        </div>
    );
}
