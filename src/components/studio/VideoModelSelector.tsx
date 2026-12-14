"use client";

import { motion, AnimatePresence } from "framer-motion";
import { ChevronRight } from "lucide-react";
import { ModelDialog } from "@/components/command-bar/ModelDialog";
import { VIDEO_CAPABILITIES } from "@/models/capabilities/video";
import { getResolutionVariants } from "@/models/capabilities/video-helpers";
import { useTranslations } from "next-intl";
import { hasActiveModelApi } from "@/lib/model-availability";

interface VideoModelSelectorProps {
  selectedModelId: string;
  selectedVariantId: string;
  onModelChange: (modelId: string, variantId: string) => void;
}

export function VideoModelSelector({ selectedModelId, selectedVariantId, onModelChange }: VideoModelSelectorProps) {
  const t = useTranslations("studio.video");
  const selectedModel = VIDEO_CAPABILITIES[selectedModelId];

  // Resolution variants for selected model
  const resolutionVariants = selectedModel ? (getResolutionVariants(selectedModel) ?? []) : [];
  const hasResolutionVariants = resolutionVariants.length > 1;

  function handleVariantClick(modelId: string) {
    const model = VIDEO_CAPABILITIES[modelId];
    const rv = model ? getResolutionVariants(model) : undefined;
    const varId = rv?.[0]?.id ?? selectedVariantId ?? "";
    onModelChange(modelId, varId);
  }

  function handleResolutionClick(variantId: string) {
    onModelChange(selectedModelId, variantId);
  }

  return (
    <div className="space-y-3">
      <ModelDialog media="video" label="Modelo de video" className="w-full"
        selectedId={selectedModelId} models={Object.values(VIDEO_CAPABILITIES).filter(hasActiveModelApi)} onSelect={handleVariantClick} />
      {hasResolutionVariants && (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${selectedModelId}-resolutions`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.15 }}
          >
            <div className="flex items-center gap-1 mb-1.5">
              <ChevronRight className="h-3 w-3 text-muted-foreground" />
              <ChevronRight className="h-3 w-3 text-muted-foreground -ml-2" />
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {t("selectVariant")}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {resolutionVariants.map((v) => (
                <button
                  key={v.id}
                  onClick={() => handleResolutionClick(v.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs transition-all duration-200 ${selectedVariantId === v.id
                    ? "border-primary/70 bg-primary/10 text-primary font-semibold"
                    : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
}
