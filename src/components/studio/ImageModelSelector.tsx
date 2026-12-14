"use client";

import { ModelDialog } from "@/components/command-bar/ModelDialog";
import { IMAGE_CAPABILITIES_LIST } from "@/models/capabilities/image";
import { modelOptionLabel } from "@/i18n/model-option";
import { hasActiveModelApi } from "@/lib/model-availability";

interface ImageModelSelectorProps {
  selectedModelId: string;
  onModelChange: (modelId: string) => void;
}

export function ImageModelSelector({ selectedModelId, onModelChange }: ImageModelSelectorProps) {
  return <ModelDialog media="imagen" label="Modelo de imagen" className="w-full"
    selectedId={selectedModelId} onSelect={onModelChange}
    models={IMAGE_CAPABILITIES_LIST.filter(hasActiveModelApi).map(model => ({ ...model, detail: model.category && modelOptionLabel(model.category) }))} />;
}
