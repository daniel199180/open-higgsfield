"use client";

import { useState, type PointerEvent } from "react";
import { RotateCcw } from "lucide-react";
import {
    choices, defaultComposition, formats, maxMargin,
    type Composition, type CompositionFormat, type Margins,
} from "@/social/composition";

type Props = {
    value?: Composition;
    disabled: boolean;
    hasLogo: boolean;
    colors: [string, string, string];
    onChange: (value: Composition) => void;
};
const sides = { top: "Superior", bottom: "Inferior", left: "Izquierdo", right: "Derecho" };
const labels = {
    spacing: "Espaciado entre bloques", hierarchy: "Jerarquía tipográfica", density: "Densidad de contenido",
    alignment: "Alineación del texto", distribution: "Distribución", logo: "Posición del logo",
};
const formatNames = { "1:1": "Cuadrado", "4:5": "Vertical", "9:16": "Historia", "16:9": "Horizontal" };
type Side = keyof Margins;
const edges = Object.keys(sides) as Side[];

/** Schematic blocks keep even the smallest safe area legible without scaling brand text. */
function Diagram({ settings, format, colors, hasLogo, change }: {
    settings: Composition; format: CompositionFormat; colors: Props["colors"]; hasLogo: boolean;
    change: (edge: Side, value: number) => void;
}) {
    const margins = settings.margins[format];
    const [w, h] = format.split(":").map(Number);
    const [base, ink, accent] = colors;
    const stacked = w < h;
    const textShare = { auto: 58, image: 30, equal: 50, text: 70 }[settings.distribution];
    const lines = { minimal: 1, balanced: 3, detailed: 5 }[settings.density];
    const heading = { subtle: 9, balanced: 14, strong: 19 }[settings.hierarchy];
    const gap = { compact: 3, regular: 7, airy: 12 }[settings.spacing];
    const align = { auto: "start", left: "start", center: "center", right: "end" }[settings.alignment];
    const logoTop = settings.logo === "auto" || settings.logo.startsWith("top");
    const logoRight = settings.logo.endsWith("Right");

    function drag(event: PointerEvent<HTMLSpanElement>, edge: Side) {
        const handle = event.currentTarget;
        if (!handle.hasPointerCapture(event.pointerId)) return;
        const box = handle.parentElement!.getBoundingClientRect();
        const x = (event.clientX - box.left) / box.width;
        const y = (event.clientY - box.top) / box.height;
        const distance = { left: x, right: 1 - x, top: y, bottom: 1 - y }[edge];
        change(edge, Math.max(0, Math.min(maxMargin, Math.round(distance * 100))));
    }

    return <div aria-hidden="true" className="relative mx-auto select-none rounded-sm shadow-lg ring-1 ring-white/20"
        style={{ width: `min(100%, ${Math.min(320, 245 * w / h)}px)`, aspectRatio: `${w}/${h}`, backgroundColor: base }}>
        <div className="absolute inset-0 overflow-hidden">
            <div className="absolute overflow-hidden rounded-sm" style={{ inset: `${margins.top}% ${margins.right}% ${margins.bottom}% ${margins.left}%`, boxShadow: "0 0 0 400px #8883" }}>
                {hasLogo && <div className="absolute h-[12%] w-1/5 rounded-sm" style={{ backgroundColor: accent, [logoTop ? "top" : "bottom"]: 0, [logoRight ? "right" : "left"]: 0 }} />}
                <div className="absolute inset-x-[4%] flex items-center" style={{ flexDirection: stacked ? "column" : "row", top: hasLogo && logoTop ? "18%" : "3%", bottom: hasLogo && !logoTop ? "18%" : "3%" }}>
                    <div className="flex h-full w-full flex-col justify-center" style={{ flexBasis: textShare + "%", alignItems: align, gap: "3%", paddingRight: stacked ? 0 : "4%" }}>
                        <div className="w-full rounded-[2px]" style={{ height: heading + "%", backgroundColor: ink }} />
                        <div className="w-3/4 rounded-[2px]" style={{ height: heading + "%", backgroundColor: ink }} />
                        <div style={{ height: gap + "%" }} />
                        {Array.from({ length: lines }, (_, i) => <div key={i} className="h-[4%] rounded-full opacity-60" style={{ width: i === lines - 1 ? "65%" : "100%", backgroundColor: ink }} />)}
                    </div>
                    <svg viewBox="0 0 80 100" preserveAspectRatio="none" className="h-full w-full min-h-0 min-w-0 flex-1 rounded-[3px]" style={{ color: accent }} fill="currentColor">
                        <rect width="80" height="100" opacity=".18" /><circle cx="54" cy="26" r="11" />
                        <path d="M0 75L25 39L63 100H0Z" opacity=".8" /><path d="M20 100L61 51L80 74V100Z" />
                    </svg>
                </div>
            </div>
        </div>
        {edges.map(edge => {
            const horizontal = edge === "top" || edge === "bottom";
            return <span key={edge} onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
                onPointerMove={event => drag(event, edge)}
                className={`absolute grid touch-none place-items-center ${horizontal ? "inset-x-0 h-5 cursor-ns-resize" : "inset-y-0 w-5 cursor-ew-resize"}`}
                style={{ [edge]: `calc(${margins[edge]}% - 10px)` }}>
                <span className={`absolute border-cyan-300 drop-shadow-[0_1px_1px_black] ${horizontal ? "w-full border-t border-dashed" : "h-full border-l border-dashed"}`} />
                <span className={`relative rounded-full bg-cyan-200 shadow ring-1 ring-black/30 ${horizontal ? "h-1.5 w-5" : "h-5 w-1.5"}`} />
            </span>;
        })}
    </div>;
}

export function CompositionEditor({ value, onChange, hasLogo, colors, disabled }: Props) {
    const [format, setFormat] = useState<CompositionFormat>("1:1");
    // Legacy brands preview the defaults. Only an edit or opt-in writes them to the draft.
    const settings = value ?? defaultComposition;
    const enabled = value?.enabled ?? false;
    const margins = settings.margins[format];
    function updateMargins(next: Margins) {
        onChange({ ...settings, margins: { ...settings.margins, [format]: next } });
    }
    function change(edge: Side, percent: number) {
        updateMargins({ ...margins, [edge]: percent });
    }

    return <fieldset id="brand-composition" tabIndex={-1} disabled={disabled} aria-label="Composición y espaciado" className="min-w-0 scroll-mt-24 space-y-4 disabled:pointer-events-none">
        <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-[#ff4d4d]">06</span>
            <h4 className="text-sm font-semibold">Composición y espaciado</h4>
            <span className="h-px flex-1 bg-white/10" />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-white/70">
                <input type="checkbox" aria-label="Activar composición y espaciado" checked={enabled} className="size-4 accent-[#ff4d4d]"
                    onChange={event => onChange({ ...settings, enabled: event.target.checked })} />
                {enabled ? "Activo" : "Activar"}
            </label>
        </div>
        <p className="text-xs leading-5 text-white/60">Define cuánto espacio dejar entre el borde y los textos, logos y botones. Los fondos pueden cubrir todo el lienzo.</p>
        <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[.025] p-3 sm:p-4">
                <div className="grid grid-cols-4 gap-1" role="group" aria-label="Formato de los márgenes">
                    {formats.map(option => <button type="button" key={option} onClick={() => setFormat(option)} aria-pressed={option === format}
                        className="rounded-lg border border-transparent py-2 text-xs font-semibold text-white/55 hover:bg-white/5 aria-pressed:border-[#ff4d4d]/50 aria-pressed:bg-[#ff4d4d]/10 aria-pressed:text-white">
                        {option}<span className="mt-0.5 block text-[10px] font-normal">{formatNames[option]}</span>
                    </button>)}
                </div>
                <div className="my-4 rounded-xl bg-black/40 px-5 py-6">
                    <Diagram settings={settings} colors={colors} hasLogo={hasLogo} format={format} change={change} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-cyan-200">Zona segura · {100 - margins.left - margins.right}% × {100 - margins.top - margins.bottom}%</span>
                    <button type="button" className="inline-flex items-center gap-1 text-white/65 hover:text-white"
                        onClick={() => updateMargins(defaultComposition.margins[format])}><RotateCcw size={12} />Restablecer {format}</button>
                </div>
                <p className="mt-2 text-xs leading-5 text-white/55">Arrastra las guías o ajusta los márgenes de este formato. Las guías solo aparecen en esta vista.</p>
                {!enabled && <p className="mt-3 rounded-xl border border-cyan-200/15 bg-cyan-200/5 px-3 py-2 text-xs leading-5 text-cyan-100">
                    {value
                        ? "Composición desactivada. Puedes editar las medidas. Para usarlas al generar, marca Activar y guarda los cambios."
                        : "Estos márgenes son sugeridos. Ajusta un valor o marca Activar y guarda los cambios para aplicarlos a esta marca."}
                </p>}
                <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3">
                    {edges.map(edge => <label key={edge} className="min-w-0 text-xs text-white/75">
                        <span className="flex justify-between">{sides[edge]}<span className="font-semibold tabular-nums text-white">{margins[edge]}%</span></span>
                        <input type="range" min={0} max={maxMargin} step={1} value={margins[edge]} aria-label={`Margen ${sides[edge].toLowerCase()}`}
                            aria-valuetext={margins[edge] + "%"} onChange={event => change(edge, Number(event.target.value))}
                            className="mt-1 block h-6 w-full cursor-pointer accent-[#ff4d4d]" />
                    </label>)}
                </div>
            </div>
            <p className="text-xs font-semibold text-white/80">Estilo para todos los formatos</p>
            <div className="grid gap-3 sm:grid-cols-2">
                {(Object.keys(labels) as Array<keyof typeof labels>).map(key => <label key={key} className="min-w-0 text-xs text-white/70">
                    {labels[key]}
                    <select className="mt-2 block w-full rounded-xl border border-white/10 bg-[#151515] px-2 py-3 text-xs text-white focus:border-[#ff4d4d]"
                        value={settings[key]} onChange={event => onChange({ ...settings, [key]: event.target.value })}>
                        {Object.entries(choices[key]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                </label>)}
            </div>
            <p className="text-xs leading-5 text-white/55">{!hasLogo && "La posición del logo se aplica al añadir uno. "}Para otras proporciones se usa un formato similar. La IA recibe estas medidas como instrucciones y puede aproximarlas.</p>
        </div>
    </fieldset>;
}
