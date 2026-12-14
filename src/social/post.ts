import type { BrandSystem } from "./types";
import { z } from "zod";
import type { ImageModelCapability } from "@/models/capabilities/image";
import { getEditVariant, imageOutputRatios } from "@/models/capabilities/image-helpers";

export const channels = ["Instagram", "Facebook", "LinkedIn"] as const;
export const statuses = {
    draft: "Borrador",
    generating: "En generación",
    review: "Por aprobar",
    approved: "Aprobado",
    failed: "Revisar imagen",
};
export const profileSchema = z.object({
    audience: z.string().max(350),
    offer: z.string().max(600),
    contact: z.string().max(200),
    rules: z.string().max(500),
});
export const blankProfile = { audience: "", offer: "", contact: "", rules: "" };
export type Profile = z.infer<typeof profileSchema>;
export const ideaSchema = z.object({
    angle: z.string().max(90),
    headline: z.string().max(100),
    subtitle: z.string().max(155),
    cta: z.string().max(55),
    visual: z.string().max(1600),
    captions: z.object({
        Instagram: z.string().max(3500),
        Facebook: z.string().max(3500),
        LinkedIn: z.string().max(3500),
    }),
});
export type PostIdea = z.infer<typeof ideaSchema>;
export const emptyIdea: PostIdea = {
    angle: "Mi propuesta",
    headline: "",
    subtitle: "",
    cta: "",
    visual: "",
    captions: { Instagram: "", Facebook: "", LinkedIn: "" },
};
const optionalId = z.union([z.uuid(), z.literal("")]);
export const draftSchema = z
    .object({
        name: z.string().max(100),
        brief: z.string().max(4000).default(""),
        template: z.boolean().default(false),
        brandId: optionalId,
        companyId: optionalId,
        textModel: z.string().max(500),
        imageModel: z.string().max(500),
        channel: z.enum(channels),
        ratio: z.enum(["4:5", "1:1", "9:16"]),
        assetId: optionalId,
        profile: profileSchema,
        ideas: z.array(ideaSchema).min(1).max(3),
        selected: z.number().int().min(0).max(2),
    })
    .strict()
    .refine((d) => d.selected < d.ideas.length);
export type PostDraft = z.infer<typeof draftSchema>;
export function blankDraft(textModel = ""): PostDraft {
    return {
        name: "",
        brief: "",
        template: false,
        brandId: "",
        companyId: "",
        textModel,
        imageModel: "",
        channel: "Instagram",
        ratio: "4:5",
        assetId: "",
        profile: blankProfile,
        ideas: [emptyIdea],
        selected: 0,
    };
}
export type PostMessage = { role: "user" | "assistant"; content: string };
export type PostVersion = {
    revision: number;
    updatedAt: number;
    draft: PostDraft;
    taskId?: string;
    approved?: boolean;
};
export type PostStyle = Pick<
    BrandSystem,
    | "name"
    | "accentColor"
    | "headingFont"
    | "bodyFont"
    | "headingFontWeight"
    | "bodyFontWeight"
    | "logoAssetId"
    | "logoAssetIds"
>;
export type Post = PostVersion & {
    style?: PostStyle;
    id: string;
    messages: PostMessage[];
    history: PostVersion[];
    pendingAt?: number;
    error?: string;
};
export type PostView = Post & { status: keyof typeof statuses; hidden?: boolean; imageUrl?: string };
export type PostRow = Pick<PostView, "id" | "revision" | "updatedAt" | "status" | "imageUrl" | "hidden"> &
    Pick<PostDraft, "name" | "brandId" | "companyId" | "channel">;
export function backgroundKey(d: PostDraft) {
    return JSON.stringify([d.brandId, d.companyId, d.assetId, d.template, d.ratio, d.ideas[d.selected].visual]);
}
export function postSlot(model: ImageModelCapability) {
    return [...model.media_slots, ...(getEditVariant(model)?.slots ?? [])].find((slot) => slot.kind === "image");
}
export function incompatiblePostModel(model: ImageModelCapability, draft: PostDraft, brandImages: boolean) {
    if (!imageOutputRatios(model).some(([ratio]) => ratio === draft.ratio)) return "Formato no compatible";
    if ((brandImages || draft.assetId) && !postSlot(model)) return "No acepta referencias visuales";
    if (
        model.media_slots.some(
            (slot) => slot.required && (slot.kind !== "image" || !draft.assetId || slot.id !== postSlot(model)?.id),
        )
    )
        return "Requiere otra imagen de entrada";
}
export function postImagePrompt(draft: PostDraft) {
    return [
        "Crea una fotografía o ilustración de fondo para una publicación en redes sociales.",
        draft.ideas[draft.selected].visual,
        draft.assetId ? "Conserva la apariencia del producto o sujeto de la imagen adjunta." : "",
        "El sujeto principal debe quedar en la mitad superior derecha. Reserva el tercio inferior despejado para la composición posterior.",
        "Solo el fondo visual. No dibujes textos, letras, precios, logotipos, botones ni marcas de agua. El editor los añadirá después.",
    ]
        .filter(Boolean)
        .join("\n");
}
