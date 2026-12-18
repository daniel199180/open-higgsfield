"use client";

import { VIDEO_CAPABILITIES } from "@/models/capabilities/video";
import type { MediaSlotCapability } from "@/models/capabilities/types";
import { hasActiveModelApi } from "@/lib/model-availability";
import { ModelDialog } from "./ModelDialog";

interface VideoModelPillProps {
    modelId: string;
    variantId: string;
    onModelChange: (modelId: string, variantId: string) => void;
}

function inputDetail(slots: MediaSlotCapability[]) {
    const labels = { image: "Imagen", video: "Video", audio: "Audio" };
    const inputs = slots.map(slot => {
        const frame = slot.id === "start_image" || slot.id === "end_image";
        return (frame ? slot.label : labels[slot.kind]) + (slot.required ? " *" : "");
    });
    return [...new Set(inputs)].join(" · ") || "Solo texto";
}

export function VideoModelPill({ modelId, variantId, onModelChange }: VideoModelPillProps) {
    const models = Object.values(VIDEO_CAPABILITIES).filter(hasActiveModelApi)
        .map(model => ({ ...model, detail: inputDetail(model.media_slots) }));
    return <ModelDialog media="video" selectedId={modelId} models={models}
        hint="Busca por modelo, proveedor o tipo de archivo. El asterisco indica una entrada obligatoria."
        onSelect={id => onModelChange(id, id === modelId ? variantId : "")} />;
}
