"use client";

import { useState, useCallback } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Film, Image as ImageIcon, Inbox } from "lucide-react";
import { useTranslations } from "next-intl";
import { VideoTaskCard } from "@/components/tasks/VideoTaskCard";
import { ImageTaskCard } from "@/components/tasks/ImageTaskCard";
import { Lightbox } from "@/components/tasks/Lightbox";
import { useVideoTasks, revalidateVideoTasks } from "@/hooks/useVideoTasks";
import { useImageDeletion } from "./useImageDeletion";
import { useImageTasks } from "@/hooks/useImageTasks";
import type { VideoTask, ImageTask } from "@/types";

interface TaskFeedProps {
  mode: "video" | "image";
  onReuse: (task: VideoTask | ImageTask) => void;
}

export function TaskFeed({ mode, onReuse }: TaskFeedProps) {
  const t = useTranslations("tasks");
  const { tasks: videoTasks } = useVideoTasks();
  const { tasks: imageTasks } = useImageTasks();

  const [lightbox, setLightbox] = useState<{ images: string[]; index: number; modelId?: string; prompt?: string; sourceTaskId?: string } | null>(null);

  const handleDeleteVideo = useCallback(async (id: string) => {
    await fetch(`/api/tasks/${id}`, { method: "DELETE" });
    revalidateVideoTasks();
  }, []);

  const { requestDelete, confirmation } = useImageDeletion();

  const openLightbox = useCallback((images: string[], index: number, modelId?: string, prompt?: string, sourceTaskId?: string) => {
    setLightbox({ images, index, modelId, prompt, sourceTaskId });
  }, []);

  const closeLightbox = useCallback(() => setLightbox(null), []);
  const stepImage = (delta: number) => setLightbox(lb => {
    if (!lb) return null;
    const available = lb.images.flatMap((url, i) => url ? [i] : []);
    if (!available.length) return null;
    const index = available[(available.indexOf(lb.index) + delta + available.length) % available.length];
    return { ...lb, index };
  });
  const nextImage = () => stepImage(1);
  const prevImage = () => stepImage(-1);

  const tasks = mode === "video" ? videoTasks : imageTasks;
  const isEmpty = tasks.length === 0;

  return (
    <div className="flex flex-col h-full">
      {/* Feed header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b shrink-0">
        {mode === "video" ? (
          <Film className="h-4 w-4 text-primary" />
        ) : (
          <ImageIcon className="h-4 w-4 text-primary" />
        )}
        <span className="text-sm font-semibold">{t("feedTitle")}</span>
        {tasks.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">
            {tasks.length} {t("taskCount")}
          </span>
        )}
      </div>

      {/* Tasks list */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <AnimatePresence mode="popLayout">
          {isEmpty && (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center h-full min-h-[200px] gap-3 text-center"
            >
              <Inbox className="h-10 w-10 text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground">{t("empty")}</p>
            </motion.div>
          )}

          {mode === "video" &&
            (videoTasks as VideoTask[]).map((task) => (
              <VideoTaskCard
                key={task.task_id}
                task={task}
                onDelete={handleDeleteVideo}
                onReuse={onReuse}
              />
            ))}

          {mode === "image" &&
            (imageTasks as ImageTask[]).map((task) => (
              <ImageTaskCard
                key={task.task_id}
                task={task}
                onDelete={requestDelete}
                onReuse={onReuse}
                onLightbox={openLightbox}
              />
            ))}
        </AnimatePresence>
      </div>

      {confirmation}
      {lightbox && (
        <Lightbox
          images={lightbox.images}
          index={lightbox.index}
          modelId={lightbox.modelId}
          prompt={lightbox.prompt}
          sourceTaskId={lightbox.sourceTaskId}
          onClose={closeLightbox}
          onNext={nextImage}
          onPrev={prevImage}
        />
      )}
    </div>
  );
}
