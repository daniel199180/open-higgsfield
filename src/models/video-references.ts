import type { ModelCapabilities } from "./capabilities/types";

export function referenceProfile(model: Pick<ModelCapabilities, "provider" | "provider_model_id">) {
    if (model.provider !== "openrouter") return;
    if (model.provider_model_id === "meta/muse-video-2") {
        return { name: "Muse Video 2", muse: true, min: 4, total: 30, images: 20, videos: 5, audios: 5 };
    }
    if (/^alibaba\/happywan(?:-prime)?$/.test(model.provider_model_id ?? "")) {
        return { name: "HappyWan", muse: false, min: 2, total: 45, images: 50, videos: 10, audios: 10 };
    }
}

export type ReferenceProfile = NonNullable<ReturnType<typeof referenceProfile>>;

// Both providers number assets independently by media type, starting at 1.
export function referenceDirections(images: number, characterImages: number, videos: number, audios: number, prompt: string) {
    const tags = (kind: string, count: number, start = 1) =>
        Array.from({ length: count }, (_, i) => `@${kind}${start + i}`).join(", ");
    return [
        characterImages && `Conserva la identidad y los rasgos del personaje de ${tags("Image", characterImages, images - characterImages + 1)}.`,
        images > characterImages && !/@Image\d+\b/.test(prompt) && `Referencias visuales adicionales: ${tags("Image", images - characterImages)}.`,
        videos && !/@Video\d+\b/.test(prompt) && `Usa ${tags("Video", videos)} como guía de movimiento y cámara según el pedido.`,
        audios && !/@Audio\d+\b/.test(prompt) && `Referencia sonora: ${tags("Audio", audios)}.`,
    ].filter(Boolean).join(" ");
}
