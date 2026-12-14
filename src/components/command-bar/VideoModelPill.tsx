"use client";

import { VIDEO_CAPABILITIES } from "@/models/capabilities/video";
import { ModelDialog } from "./ModelDialog";

interface VideoModelPillProps {
    modelId: string;
    variantId: string;
    onModelChange: (modelId: string, variantId: string) => void;
}

export function VideoModelPill({ modelId, variantId, onModelChange }: VideoModelPillProps) {
    return <ModelDialog media="video" selectedId={modelId} models={Object.values(VIDEO_CAPABILITIES)}
        onSelect={id => onModelChange(id, id === modelId ? variantId : "")} />;
}
