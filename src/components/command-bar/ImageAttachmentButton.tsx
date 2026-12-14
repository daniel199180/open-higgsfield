"use client";

import type { MediaSlotCapability } from "@/models/capabilities/types";
import type { AttachmentItem } from "@/components/studio/AttachmentZone";
import { AttachmentButton } from "./AttachmentButton";

interface ImageAttachmentButtonProps {
    slots: MediaSlotCapability[];
    slotFiles: Record<string, File[]>;
    onSlotFilesChange: (files: Record<string, File[]>) => void;
}

export function ImageAttachmentButton({ slots, slotFiles, onSlotFilesChange }: ImageAttachmentButtonProps) {
    const items: AttachmentItem[] = Object.entries(slotFiles).flatMap(([roleId, files]) =>
        files.map((file, index): AttachmentItem => ({ id: `${roleId}-${index}`, roleId, type: "file", file, kind: "image" })));

    function update(next: AttachmentItem[]) {
        const files: Record<string, File[]> = {};
        for (const item of next) {
            if (item.file) (files[item.roleId] ??= []).push(item.file);
        }
        onSlotFilesChange(files);
    }

    return <AttachmentButton filesOnly slots={slots} attachments={items} onAttachmentsChange={update} />;
}
