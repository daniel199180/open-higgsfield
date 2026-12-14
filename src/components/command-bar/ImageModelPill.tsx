"use client";

import { hasActiveModelApi } from "@/lib/model-availability";
import { ModelDialog } from "./ModelDialog";
import { IMAGE_CAPABILITIES } from "@/models/capabilities/image";
import { getEditVariant } from "@/models/capabilities/image-helpers";
import { carouselModelHint, isCarouselModel } from "@/social/carousel-models";

/** Check if a model accepts image input (media_slots or edit variant slots) */
function modelAcceptsImageInput(id: string): boolean {
    const caps = IMAGE_CAPABILITIES[id];
    if (!caps) return false;
    if (caps.media_slots.some((s) => s.kind === "image")) return true;
    const ev = getEditVariant(caps);
    return !!ev && ev.slots.some((s) => s.kind === "image");
}

interface ImageModelPillProps {
    modelId: string;
    onModelChange: (modelId: string) => void;
    carouselMode?: boolean;
    /** Files uploaded for image slots — used to determine if Edit models are available */
    slotFiles: Record<string, File[]>;
}

export function ImageModelPill({ modelId, onModelChange, slotFiles, carouselMode = false }: ImageModelPillProps) {
    const hasFiles = Object.values(slotFiles).some(files => files.length > 0);
    return <ModelDialog media={carouselMode ? "carrusel" : "imagen"} selectedId={modelId} onSelect={onModelChange}
        models={Object.values(IMAGE_CAPABILITIES).filter(hasActiveModelApi).filter(model => !carouselMode || isCarouselModel(model))}
        hint={carouselMode ? carouselModelHint : undefined}
        incompatible={model => hasFiles && !modelAcceptsImageInput(model.id) ? "No admite imágenes adjuntas" : undefined} />;
}
