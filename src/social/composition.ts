import { z } from "zod";

export const formats = ["1:1", "4:5", "9:16", "16:9"] as const;
export type CompositionFormat = typeof formats[number];
export const maxMargin = 35;
const percent = z.number().int().min(0).max(maxMargin);
const margins = z.strictObject({ top: percent, right: percent, bottom: percent, left: percent });
export type Margins = z.infer<typeof margins>;

export const choices = {
    spacing: { compact: "Compacto", regular: "Regular", airy: "Amplio" },
    hierarchy: { subtle: "Sutil", balanced: "Equilibrada", strong: "Título destacado" },
    density: { minimal: "Minimalista", balanced: "Equilibrada", detailed: "Informativa" },
    alignment: { auto: "Libre", left: "Izquierda", center: "Centrada", right: "Derecha" },
    distribution: { auto: "Libre", image: "70% imagen · 30% texto", equal: "50% imagen · 50% texto", text: "30% imagen · 70% texto" },
    logo: { auto: "Libre", topLeft: "Arriba a la izquierda", topRight: "Arriba a la derecha", bottomLeft: "Abajo a la izquierda", bottomRight: "Abajo a la derecha" },
} as const;

function keys<T extends string>(options: Record<T, string>) {
    return Object.keys(options) as T[];
}

export const compositionSchema = z.strictObject({
    enabled: z.boolean(),
    margins: z.record(z.enum(formats), margins),
    spacing: z.enum(keys(choices.spacing)),
    hierarchy: z.enum(keys(choices.hierarchy)),
    density: z.enum(keys(choices.density)),
    alignment: z.enum(keys(choices.alignment)),
    distribution: z.enum(keys(choices.distribution)),
    logo: z.enum(keys(choices.logo)),
});
export type Composition = z.infer<typeof compositionSchema>;

export const defaultComposition: Composition = {
    enabled: true,
    margins: {
        "1:1": { top: 8, right: 8, bottom: 8, left: 8 },
        "4:5": { top: 7, right: 8, bottom: 7, left: 8 },
        "9:16": { top: 14, right: 8, bottom: 20, left: 8 },
        "16:9": { top: 8, right: 6, bottom: 8, left: 6 },
    },
    spacing: "regular", hierarchy: "balanced", density: "balanced",
    alignment: "auto", distribution: "auto", logo: "auto",
};

function dimensions(value: string) {
    const match = value.match(/(?:^|_)(\d+)\s*[:x×_]\s*(\d+)$/i);
    if (!match || !Number(match[1]) || !Number(match[2])) return undefined;
    return { width: Number(match[1]), height: Number(match[2]) };
}

export function compositionFormat(value: string): CompositionFormat {
    const size = dimensions(value);
    if (!size || size.width === size.height) return "1:1";
    const ratio = size.width / size.height;
    if (ratio > 1) return "16:9";
    return ratio < 0.68 ? "9:16" : "4:5";
}

/** Map the final 4:5 safe rectangle back to the canvas before fitFourByFive's centered crop. */
export function sourceMargins(final: Margins, source: string): Margins {
    const size = dimensions(source);
    if (!size) return final;
    // Cross-multiply before division so an integral percentage stays integral.
    const x = size.width * 5, y = size.height * 4;
    if (x === y) return final;
    const adjust = (margin: number) => 50 - Math.floor((50 - margin) * Math.min(x, y) / Math.max(x, y));
    return x > y
        ? { ...final, left: adjust(final.left), right: adjust(final.right) }
        : { ...final, top: adjust(final.top), bottom: adjust(final.bottom) };
}

export function compositionPrompt(settings: Composition | undefined, format = "", source = "", hasLogo = false): string {
    if (!settings?.enabled) return "";
    const final = settings.margins[compositionFormat(format)];
    const { top, right, bottom, left } = format === "4:5" ? sourceMargins(final, source) : final;
    return [
        `Zona segura en el lienzo generado: deja libres de contenido los márgenes superior ${top}%, inferior ${bottom}% de la altura, izquierdo ${left}% y derecho ${right}% del ancho.`,
        "Mantén textos, logos y botones completos dentro de esa zona. Reorganiza el contenido si falta espacio. Solo fondos y decoración pueden llegar al borde. No dibujes guías, marcos ni medidas.",
        `Espaciado ${choices.spacing[settings.spacing].toLowerCase()}, jerarquía tipográfica ${choices.hierarchy[settings.hierarchy].toLowerCase()}, densidad ${choices.density[settings.density].toLowerCase()}.`,
        settings.alignment !== "auto" && `Alineación: ${choices.alignment[settings.alignment]}.`,
        settings.distribution !== "auto" && `Distribución: ${choices.distribution[settings.distribution]}.`,
        hasLogo && settings.logo !== "auto" && `Posición del logo dentro de la zona segura: ${choices.logo[settings.logo]}.`,
    ].filter(Boolean).join(" ");
}
