import { z } from "zod";
import type { BrandSystem } from "./types";

export const categories = {
    style: "Dirección artística completa", layout: "Composición y márgenes", typography: "Tipografía",
    photo: "Fotografía e iluminación", graphics: "Elementos gráficos", palette: "Uso del color",
    product: "Producto", character: "Personaje",
} as const;
export const priorities = { high: "Alta", normal: "Media", low: "Baja" } as const;
export const purposes = { general: "General", educational: "Educativa", promotional: "Promocional", institutional: "Institucional" } as const;
export const applications = {
    all: "Todas las piezas", post: "Imágenes individuales", carousel: "Carruseles", sales: "Ángulos de venta",
    educational: "Piezas educativas", promotional: "Piezas promocionales", institutional: "Piezas institucionales",
} as const;

export const purposeSchema = z.enum(Object.keys(purposes) as (keyof typeof purposes)[]);
export type Purpose = keyof typeof purposes;
export const referenceFields = z.strictObject({
    name: z.string().trim().regex(/^[a-z][a-z0-9_-]{0,39}$/),
    category: z.enum(Object.keys(categories) as (keyof typeof categories)[]).optional(),
    priority: z.enum(Object.keys(priorities) as (keyof typeof priorities)[]).optional(),
    influence: z.number().int().min(1).max(100).optional(),
    applyTo: z.enum(Object.keys(applications) as (keyof typeof applications)[]).optional(),
    keep: z.string().trim().max(200).optional(),
    ignore: z.string().trim().max(200).optional(),
    enabled: z.boolean().optional(),
    approved: z.boolean().optional(),
});
export const referenceSchema = referenceFields.extend({ assetId: z.uuid() });
export type ReferenceOptions = z.infer<typeof referenceFields>;
export type VisualReference = z.infer<typeof referenceSchema>;
export const newReference = (name: string): ReferenceOptions => ({
    name, category: "style", priority: "normal", influence: 70, applyTo: "all", enabled: true,
});

type Usage = "post" | "carousel" | "sales" | "video";
const ranks = { high: 2, normal: 1, low: 0 };

/** Resolve once for both instructions and binary inputs. Never mutate the stored system. */
export function brandForGeneration(brand: BrandSystem, usage: Usage | undefined, purpose: Purpose = "general"): BrandSystem {
    if (!brand.references?.length) return brand;
    const references = brand.references.filter(ref => usage !== "video" && ref.enabled !== false &&
        (!usage || !ref.applyTo || ref.applyTo === "all" || ref.applyTo === usage || ref.applyTo === purpose))
        .sort((a, b) => ranks[b.priority ?? "normal"] - ranks[a.priority ?? "normal"]);
    const excluded = new Set(brand.references.filter(ref => !references.includes(ref)).map(ref => ref.name));
    // Keep unrelated rules intact, but do not ask the model to use absent images.
    const visualRules = excluded.size ? brand.visualRules.split(/(?<=[.!?;\n])/)
        .filter(sentence => ![...sentence.matchAll(/@([a-z][a-z0-9_-]*)/gi)].some(match => excluded.has(match[1].toLowerCase())))
        .join("").trim() : brand.visualRules;
    return { ...brand, references, visualRules };
}

export function referenceInstruction(ref: VisualReference) {
    return [
        `@${ref.name}: imagen de inspiración adjunta y rotulada @${ref.name}.`,
        ref.category && `Toma como referencia: ${categories[ref.category]}.`,
        ref.priority && `Prioridad ${priorities[ref.priority].toLowerCase()}.`,
        ref.influence && `Influencia orientativa ${ref.influence}%.`,
        ref.keep && `Conserva: ${ref.keep}.`,
        ref.ignore && `Ignora: ${ref.ignore}.`,
        "Aplica las reglas que la mencionan. No copies textos, logos ni etiquetas salvo petición explícita.",
    ].filter(Boolean).join(" ");
}
