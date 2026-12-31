"use client";
import { usePromptImprover } from "@/components/PromptImprover";
import { promptProfile } from "@/prompts/improvement";
import { initialNano, nanoModel, NanoTools, processNano } from "@/components/NanoTools";

import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlertCircle, ChevronDown, History, Loader2, MessageCircle, PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react";
import { generationErrorText, type GenerationErrorBody } from "@/lib/generation-error-text";
import { submitVideo } from "@/lib/submit-video";
import { useTranslations } from "next-intl";
import { mutate } from "swr";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { VIDEO_CAPABILITIES } from "@/models/capabilities/video";
import { IMAGE_CAPABILITIES } from "@/models/capabilities/image";
import type { ImageModelCapability } from "@/models/capabilities/image";
import { getEditVariant, imageOutputRatios, providerImageAspect, requiresImageAspectRatio, withImageQuality } from "@/models/capabilities/image-helpers";
import { getVideoOverrides, getDurations, getAspectRatios, getSizes, hasAttachments as videoHasAttachments } from "@/models/capabilities/video-helpers";
import type { AttachmentRole } from "@/models/capabilities/video-helpers";
import type { MediaSlotCapability } from "@/models/capabilities/types";
import { hasActiveModelApi } from "@/lib/model-availability";
import { revalidateVideoTasks } from "@/hooks/useVideoTasks";
import { revalidateImageTasks } from "@/hooks/useImageTasks";
import { defaultSettings } from "@/components/studio/SettingsPanel";
import type { SettingsValues } from "@/components/studio/SettingsPanel";
import type { AttachmentItem } from "@/components/studio/AttachmentZone";
import type { SizeUiResolution } from "@/types";
import { buildGroupedDropTargets, slotsToDropDescriptors, type GroupedDropTarget } from "@/lib/attachment-drop-targets";
import { remapSlotFilesOnModelSwitch, remapVideoAttachmentsOnModelSwitch } from "@/lib/attachment-remap";

import { VideoModelPill } from "@/components/command-bar/VideoModelPill";
import { ImageModelPill } from "@/components/command-bar/ImageModelPill";
import { ControlChoices } from "./ControlChoices";
import { ModelFields } from "./ModelFields";
import { AspectRatioPill } from "@/components/command-bar/AspectRatioPill";
import { TogglePill } from "@/components/command-bar/TogglePill";
import { VideoControlsPill } from "@/components/command-bar/VideoControlsPill";
import { AttachmentButton, FilePreview } from "@/components/command-bar/AttachmentButton";
import { ImageAttachmentButton } from "@/components/command-bar/ImageAttachmentButton";
import { GenerationPrice } from "@/components/studio/GenerationPrice";
import { DesignSystemPill } from "@/components/command-bar/DesignSystemPill";
import { CharacterPill } from "@/components/command-bar/CharacterPill";
import { PoseSelector } from "@/components/command-bar/PoseSelector";
import { poseReferenceSlots, type SelectedPose } from "@/poses/types";
import { CompanySelect, useCompanySelection } from "@/components/command-bar/CompanySelect";
import type { Character } from "@/social/types";
import type { BrandSystem } from "@/social/types";
import type { SocialProject } from "@/social/types";
import { brandForGeneration, purposes, type Purpose } from "@/social/visual-references";
import { referenceProfile } from "@/models/video-references";
import { brandIdentityPrompt, brandLogoAssetIds, brandImageAssetIds } from "@/social/brand";
import { StudioModePill, type StudioMode } from "@/components/studio/StudioModePill";
import { GenerationChats, chatCommand, type ChatReference, type ChatView } from "./GenerationChats";
import type { ChatTurn } from "@/lib/generation-chats";
import { LogoComposer } from "@/components/command-bar/LogoComposer";
import { isCarouselModel } from "@/social/carousel-models";

const schema = z.object({ prompt: z.string() });
type FormData = z.infer<typeof schema>;

async function waitForImageTask(taskId: string, onProgress: (message: string) => void): Promise<void> {
    const maxAttempts = 150;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const response = await fetch(`/api/image-tasks?taskId=${encodeURIComponent(taskId)}`, { cache: "no-store" });
        if (!response.ok) throw new Error("No se pudo consultar el resultado base.");
        const tasks = await response.json() as Array<{ task_id: string; status?: string; _done?: boolean; result_urls?: string[]; error_message?: string }>;
        const task = tasks.find(item => item.task_id === taskId);
        if (task?._done || ["COMPLETED", "FAILED", "ERROR", "CANCELLED"].includes(task?.status ?? "")) {
            if (task.status !== "COMPLETED" || !task.result_urls?.[0]) throw new Error(task.error_message || "La imagen base no se pudo generar; no se crearán las variantes.");
            return;
        }
        onProgress(`Esperando la imagen principal (${Math.min(attempt + 1, maxAttempts)}/${maxAttempts})…`);
        await new Promise(resolve => window.setTimeout(resolve, 2000));
    }
    throw new Error("La imagen principal sigue procesándose. Revisa la galería; puedes volver a intentar las variantes cuando termine.");
}

async function waitForImageResult(taskId: string, onProgress: (message: string) => void): Promise<Blob> {
    await waitForImageTask(taskId, onProgress);
    const response = await fetch(`/api/download/${encodeURIComponent(taskId)}?index=0`, { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo leer la imagen base para adaptar los formatos.");
    return response.blob();
}

interface ImageRequest {
    id: string;
    prompt: string;
    model: string;
    progress: string;
    error?: string;
}

interface CommandBarProps {
    mode: StudioMode;
    onModeChange: (mode: StudioMode) => void;
}

export function CommandBar({ mode, onModeChange }: CommandBarProps) {
    return mode === "logo" ? <LogoComposer onModeChange={onModeChange} /> : mode === "audio" ? null : <MediaCommandBar mode={mode} onModeChange={onModeChange} />;
}

function MediaCommandBar({ mode, onModeChange }: CommandBarProps & { mode: "video" | "image" | "carousel" }) {
    const t = useTranslations("studio");
    const tErrors = useTranslations("errors");
    const generationError = (body: GenerationErrorBody) => generationErrorText(body, tErrors);
    const tCommon = useTranslations("common");
    const tCommand = useTranslations("commandBar");

    // ── Video state ──
    const firstVideoId = Object.keys(VIDEO_CAPABILITIES)[0];
    const [videoModelId, setVideoModelId] = useState(firstVideoId);
    const [videoVariantId, setVideoVariantId] = useState("");
    const [videoSettings, setVideoSettings] = useState<SettingsValues>(
        defaultSettings(VIDEO_CAPABILITIES[firstVideoId])
    );
    const [attachments, setAttachments] = useState<AttachmentItem[]>([]);

    // ── Image state ──
    const firstImageId = Object.keys(IMAGE_CAPABILITIES)[0];
    const [nanoOptions,setNanoOptions] = useState(initialNano);
    const [nanoResult,setNanoResult] = useState<{href:string;external:boolean}>();
    const [imageModelId, setImageModelId] = useState(firstImageId);
    // Never silently pick a provider default (many default to 16:9). The user chooses the canvas.
    const [selectedImageFormats, setSelectedImageFormats] = useState<string[]>([]);
    const [carouselSlideCount, setCarouselSlideCount] = useState(5);
    const [carouselSlidePrompts, setCarouselSlidePrompts] = useState<string[]>(() => Array.from({ length: 5 }, () => ""));
    const [openCarouselPromptIndex, setOpenCarouselPromptIndex] = useState<number | null>(0);
    const [chatView, setChatView] = useState<ChatView>("compose");
    const [activeChat, setActiveChat] = useState<{id: string; title: string} | null>(null);
    const [chatReference, setChatReference] = useState<ChatReference | null>(null);
    const [creatingChat, setCreatingChat] = useState(false);
    const chatLock = useRef(false);
    const historyOpen = chatView !== "compose";
    const [composerCollapsed, setComposerCollapsed] = useState(false);
    const [sizeResolution, setSizeResolution] = useState(() => {
        const m = IMAGE_CAPABILITIES[firstImageId];
        if (m?.size_ui) return m.size_ui.default_resolution ?? "";
        const resField = m?.custom_fields?.find((f) => f.id === "resolution" && f.type === "select");
        return resField?.default ? String(resField.default) : (resField?.options?.[0] ?? "");
    });
    const [imageFieldValues, setImageFieldValues] = useState<Record<string, unknown>>({});
    const [slotFiles, setSlotFiles] = useState<Record<string, File[]>>({});
    const [brands, setBrands] = useState<BrandSystem[]>([]);
    const [referencePurpose, setReferencePurpose] = useState<Purpose>("general");
    const [selectedBrandId, setSelectedBrandId] = useState("");
    const [brandsLoading, setBrandsLoading] = useState(true);
    const [characters, setCharacters] = useState<Character[]>([]);
    const [selectedCharacterId, setSelectedCharacterId] = useState("");
    const [selectedPose, setSelectedPose] = useState<SelectedPose | null>(null);
    const companySelection = useCompanySelection();

    const loadCharacters = useCallback(async () => {
        try {
            const response = await fetch("/api/characters", { cache: "no-store" });
            if (!response.ok) return;
            const data = await response.json() as { characters?: Character[] };
            setCharacters(data.characters ?? []);
            setSelectedCharacterId(current => (data.characters ?? []).some(item => item.id === current) ? current : "");
        } catch { /* Character selection is optional. */ }
    }, []);
    useEffect(() => {
        void loadCharacters();
        window.addEventListener("open-higgsfield:characters-updated", loadCharacters);
        return () => window.removeEventListener("open-higgsfield:characters-updated", loadCharacters);
    }, [loadCharacters]);

    useEffect(() => {
        if (mode === "carousel") setSelectedImageFormats(current => current.slice(0, 1));
    }, [mode]);

    // ── Shared state ──
    const [apiError, setApiError] = useState<string | null>(null);
    const [apiErrorDetail, setApiErrorDetail] = useState<string | null>(null);
    const [pendingGeneration, setPendingGeneration] = useState<{ model: string; startedAt: number; progress?: string } | null>(null);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [imageRequests, setImageRequests] = useState<ImageRequest[]>([]);
    const lastImageSubmit = useRef<{ prompt: string; time: number } | null>(null);
    // Only preparation needs exclusive access to the composer for image requests.
    const submissionInFlight = useRef(false);
    const isGenerating = pendingGeneration !== null;
    const [isDragOverlayVisible, setIsDragOverlayVisible] = useState(false);
    const [activeDropTargetId, setActiveDropTargetId] = useState<string | null>(null);

    const { control, setValue, getValues, handleSubmit } = useForm<FormData>({
        resolver: zodResolver(schema),
        defaultValues: { prompt: "" },
    });
    const prompt = useWatch({ control, name: "prompt" }) ?? "";
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const dragDepthRef = useRef(0);

    const loadBrands = useCallback(async () => {
        try {
            const response = await fetch("/api/social?includeAssets=0", { cache: "no-store" });
            if (!response.ok) return;
            const data = await response.json() as { brands?: BrandSystem[] };
            const nextBrands = Array.isArray(data.brands) ? data.brands : [];
            setBrands(nextBrands);
            setSelectedBrandId((current) => {
                const remembered = current || window.localStorage.getItem("open-higgsfield:selected-brand") || "";
                return nextBrands.some((brand) => brand.id === remembered) ? remembered : "";
            });
        } catch {
            // Social design systems are optional; generation remains available without one.
        } finally {
            setBrandsLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadBrands();
        window.addEventListener("open-higgsfield:social-brands-updated", loadBrands);
        return () => window.removeEventListener("open-higgsfield:social-brands-updated", loadBrands);
    }, [loadBrands]);

    const selectBrand = useCallback((id: string) => {
        setSelectedBrandId(id);
        setReferencePurpose("general");
        if (id) window.localStorage.setItem("open-higgsfield:selected-brand", id);
        else window.localStorage.removeItem("open-higgsfield:selected-brand");
    }, []);

    useEffect(() => {
        if (!pendingGeneration) return;
        const timer = window.setInterval(() => {
            setElapsedSeconds(Math.floor((Date.now() - pendingGeneration.startedAt) / 1000));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [pendingGeneration]);

    const autoResize = useCallback(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
    }, []);

    useEffect(() => {
        const applySavedPrompt = (event: Event) => {
            const value = (event as CustomEvent<{ prompt?: string }>).detail?.prompt;
            if (!value) return;
            setChatView("compose");
            setComposerCollapsed(false);
            setValue("prompt", value);
            window.setTimeout(autoResize, 0);
        };
        window.addEventListener("open-higgsfield:prompt-selected", applySavedPrompt);
        return () => window.removeEventListener("open-higgsfield:prompt-selected", applySavedPrompt);
    }, [autoResize, setValue]);

    // ── Models ──
    const videoModel = VIDEO_CAPABILITIES[videoModelId] ?? VIDEO_CAPABILITIES[firstVideoId];
    const videoOverrides = getVideoOverrides(videoModelId);
    const imageModel = IMAGE_CAPABILITIES[imageModelId] ?? IMAGE_CAPABILITIES[firstImageId];
    const promptMax = mode === "carousel" ? 2000 : mode === "video" ? (videoModel.prompt_max ?? 2500) : (imageModel.prompt_max ?? 10000);
    const improver = usePromptImprover(prompt, text => {
        setValue("prompt", text);
        requestAnimationFrame(autoResize);
    }, promptProfile(mode, imageModel.provider_model_id), promptMax, isGenerating || creatingChat);
    const nano = mode === "image" && imageModel.provider_model_id?.endsWith(nanoModel);
    const imageEditVariant = getEditVariant(imageModel);
    const hasSelectedActiveApi = hasActiveModelApi(mode === "video" ? videoModel : imageModel);

    const imageUploadSlots = useMemo<MediaSlotCapability[]>(() => {
        const editSlots = (imageEditVariant?.slots ?? []).map((slot) => ({ ...slot, required: false }));
        return [...imageModel.media_slots, ...editSlots];
    }, [imageModel, imageEditVariant]);

    const videoRoleDescriptors = useMemo(() => {
        const overrideRoles = videoOverrides.attachment_roles;
        if (overrideRoles && overrideRoles.length > 0) {
            return overrideRoles.map((role: AttachmentRole) => ({
                id: role.id,
                label: role.label,
                kind: role.kind,
                required: role.required,
                multiple: false,
            }));
        }

        return videoModel.media_slots;
    }, [videoModel, videoOverrides]);

    const chatSlot = chatReference && (mode === "video" ? videoModel.media_slots : imageUploadSlots).find(slot =>
        mode !== "carousel" && slot.kind === chatReference.turn.mediaType &&
        (mode === "video" ? attachments.filter(a => a.roleId === slot.id).length < (slot.multiple ? slot.maxItems ?? Infinity : 1) : !slotFiles[slot.id]?.length));
    const referenceError = chatReference && !chatSlot ? "Selecciona un modelo con una entrada libre para esta referencia o quítala para continuar." : "";

    function activateChat(chat: { id: string; title: string }, view: ChatView) {
        if (activeChat?.id !== chat.id) {
            setValue("prompt", "");
            setSlotFiles({}); setAttachments([]); setChatReference(null);
            setApiError(null); setApiErrorDetail(null);
        }
        setActiveChat(chat); setChatView(view);
    }

    async function createChat(seed?: ChatTurn) {
        if (chatLock.current || submissionInFlight.current) return;
        chatLock.current = true; setCreatingChat(true);
        try {
            const id = crypto.randomUUID();
            await chatCommand({ action: "create", id, seedTaskId: seed?.id });
            activateChat({ id, title: seed?.prompt.trim().slice(0,80) || "Nuevo chat" }, seed ? "conversation" : "compose");
            if (!seed) requestAnimationFrame(() => { autoResize(); textareaRef.current?.focus(); });
            if (mode === "carousel") onModeChange(seed?.mediaType ?? "image");
        } finally { chatLock.current = false; setCreatingChat(false); }
    }

    function writeInChat(text: string, media: "image" | "video", reference: ChatReference | null) {
        setSlotFiles({}); setAttachments([]);
        setChatReference(reference); setValue("prompt", text); onModeChange(media); setChatView("compose");
        requestAnimationFrame(() => { autoResize(); textareaRef.current?.focus(); });
    }

    const dropTargets = useMemo(() => {
        if (mode !== "video") {
            return buildGroupedDropTargets(slotsToDropDescriptors(imageUploadSlots));
        }
        return buildGroupedDropTargets(videoRoleDescriptors);
    }, [mode, imageUploadSlots, videoRoleDescriptors]);

    const hasDropTargets = dropTargets.length > 0;

    useEffect(() => {
        const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");

        const handleDragEnter = (event: DragEvent) => {
            if (!hasFiles(event) || !hasDropTargets) return;
            event.preventDefault();
            dragDepthRef.current += 1;
            setIsDragOverlayVisible(true);
        };

        const handleDragOver = (event: DragEvent) => {
            if (!hasFiles(event) || !hasDropTargets) return;
            event.preventDefault();
            if (!isDragOverlayVisible) setIsDragOverlayVisible(true);
        };

        const handleDragLeave = (event: DragEvent) => {
            if (!hasFiles(event) || !hasDropTargets) return;
            event.preventDefault();
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) {
                setIsDragOverlayVisible(false);
                setActiveDropTargetId(null);
            }
        };

        const handleDrop = (event: DragEvent) => {
            if (!hasFiles(event)) return;
            event.preventDefault();
            dragDepthRef.current = 0;
            setIsDragOverlayVisible(false);
            setActiveDropTargetId(null);
        };

        window.addEventListener("dragenter", handleDragEnter);
        window.addEventListener("dragover", handleDragOver);
        window.addEventListener("dragleave", handleDragLeave);
        window.addEventListener("drop", handleDrop);

        return () => {
            window.removeEventListener("dragenter", handleDragEnter);
            window.removeEventListener("dragover", handleDragOver);
            window.removeEventListener("dragleave", handleDragLeave);
            window.removeEventListener("drop", handleDrop);
        };
    }, [hasDropTargets, isDragOverlayVisible]);

    function fileToAttachment(roleId: string, file: File, kind: "image" | "video" | "audio"): AttachmentItem {
        return {
            id: `${roleId}-${file.name}-${file.size}-${file.lastModified}`,
            roleId,
            type: "file",
            file,
            kind,
        };
    }

    function applyImageDrop(target: GroupedDropTarget, files: File[]) {
        const imageFiles = files.filter((file) => file.type.startsWith("image/"));
        if (imageFiles.length === 0) return;

        setSlotFiles((prev) => {
            const next = { ...prev };

            if (target.roleIds.length > 1) {
                // Find empty slots first, then fill occupied ones
                const emptySlotIds = target.roleIds.filter((id) => !next[id]?.length);
                const occupiedSlotIds = target.roleIds.filter((id) => next[id]?.length);
                const orderedSlotIds = [...emptySlotIds, ...occupiedSlotIds];

                imageFiles.forEach((file, index) => {
                    const slotId = orderedSlotIds[index];
                    if (!slotId) return;
                    next[slotId] = [file];
                });
                return next;
            }

            const slotId = target.roleIds[0];
            if (target.acceptMany) {
                next[slotId] = [...(next[slotId] ?? []), ...imageFiles];
            } else {
                next[slotId] = [imageFiles[0]];
            }

            return next;
        });
    }

    function applyVideoDrop(target: GroupedDropTarget, files: File[]) {
        const acceptedFiles = files.filter((file) => file.type.startsWith(`${target.kind}/`));
        if (acceptedFiles.length === 0) return;

        setAttachments((prev) => {
            const withoutTargetRoles = prev.filter((item) => !target.roleIds.includes(item.roleId));

            if (target.roleIds.length > 1) {
                const distributed = target.roleIds
                    .map((roleId, index) => {
                        const file = acceptedFiles[index];
                        if (!file) return null;
                        return fileToAttachment(roleId, file, target.kind);
                    })
                    .filter((item): item is AttachmentItem => Boolean(item));
                return [...withoutTargetRoles, ...distributed];
            }

            const roleId = target.roleIds[0];
            const dropped = target.acceptMany
                ? acceptedFiles.map((file) => fileToAttachment(roleId, file, target.kind))
                : [fileToAttachment(roleId, acceptedFiles[0], target.kind)];

            return [...withoutTargetRoles, ...dropped];
        });
    }

    function handleDropToTarget(target: GroupedDropTarget, event: React.DragEvent<HTMLElement>) {
        event.preventDefault();
        event.stopPropagation();
        setActiveDropTargetId(null);
        setIsDragOverlayVisible(false);
        dragDepthRef.current = 0;

        const files = Array.from(event.dataTransfer.files ?? []);
        if (files.length === 0) return;

        if (mode !== "video") {
            applyImageDrop(target, files);
            return;
        }

        applyVideoDrop(target, files);
    }

    // ── Handlers ──
    const handleVideoModelChange = useCallback((id: string, varId: string) => {
        const previousModel = VIDEO_CAPABILITIES[videoModelId] ?? VIDEO_CAPABILITIES[firstVideoId];
        const previousOverrides = getVideoOverrides(previousModel.id);
        const previousRoles =
            previousOverrides.attachment_roles?.map((role) => ({
                id: role.id,
                label: role.label,
                kind: role.kind,
                multiple: false,
            }))
            ?? previousModel.media_slots.map((slot) => ({
                id: slot.id,
                label: slot.label,
                kind: slot.kind,
                multiple: slot.multiple,
            }));

        const nextModel = VIDEO_CAPABILITIES[id] ?? VIDEO_CAPABILITIES[firstVideoId];
        const nextOverrides = getVideoOverrides(nextModel.id);
        const nextRoles =
            nextOverrides.attachment_roles?.map((role) => ({
                id: role.id,
                label: role.label,
                kind: role.kind,
                multiple: false,
            }))
            ?? nextModel.media_slots.map((slot) => ({
                id: slot.id,
                label: slot.label,
                kind: slot.kind,
                multiple: slot.multiple,
            }));

        setAttachments((current) => remapVideoAttachmentsOnModelSwitch(current, previousRoles, nextRoles));
        setVideoModelId(id);
        setVideoVariantId(varId);
        setVideoSettings(defaultSettings(VIDEO_CAPABILITIES[id], varId));
    }, [videoModelId, firstVideoId]);

    const handleImageModelChange = useCallback((id: string) => {
        setNanoOptions(initialNano);
        const previousModel = IMAGE_CAPABILITIES[imageModelId] ?? IMAGE_CAPABILITIES[firstImageId];
        const previousEditVariant = getEditVariant(previousModel);
        const previousSlots: MediaSlotCapability[] = [
            ...previousModel.media_slots,
            ...((previousEditVariant?.slots ?? []).map((slot) => ({ ...slot, required: false }))),
        ];

        const nextModel = IMAGE_CAPABILITIES[id] ?? IMAGE_CAPABILITIES[firstImageId];
        const nextEditVariant = getEditVariant(nextModel);
        const nextSlots: MediaSlotCapability[] = [
            ...nextModel.media_slots,
            ...((nextEditVariant?.slots ?? []).map((slot) => ({ ...slot, required: false }))),
        ];

        setSlotFiles((current) => remapSlotFilesOnModelSwitch(current, previousSlots, nextSlots));

        setImageModelId(id);
        // An error from the previous model must not survive a capability change.
        setApiError(null);
        setApiErrorDetail(null);
        const aspectOptions = imageOutputRatios(nextModel).map(([value]) => value);
        setSelectedImageFormats((current) => {
            const supported = current.filter((ratio) => aspectOptions.includes(ratio));
            if (supported.length) return nextSlots.some((slot) => slot.kind === "image") ? supported : supported.slice(0, 1);

            // A newly selected provider model must never inherit an empty
            // format. Dynamic catalogs expose their default on aspect_ratio.
            const configuredDefault = nextModel.size_ui?.default_aspect
                ?? (nextModel.aspect_ratio !== false ? nextModel.aspect_ratio.default?.[1] : undefined);
            const defaultAspect = configuredDefault && aspectOptions.includes(configuredDefault)
                ? configuredDefault
                : requiresImageAspectRatio(nextModel) ? aspectOptions[0] : undefined;
            return defaultAspect ? [defaultAspect] : [];
        });
        // Preserve field values for fields that exist in both old and new model (same id + type)
        setImageFieldValues((prev) => {
            const prevModel = IMAGE_CAPABILITIES[imageModelId] ?? IMAGE_CAPABILITIES[firstImageId];
            const prevFields = prevModel.custom_fields ?? [];
            const nextFields = nextModel.custom_fields ?? [];
            const preserved: Record<string, unknown> = {};
            for (const nf of nextFields) {
                const pf = prevFields.find((f) => f.id === nf.id && f.type === nf.type);
                if (pf && prev[nf.id] !== undefined) {
                    // For select fields, only keep if value is a valid option in the new model
                    if (nf.type === "select" && nf.options) {
                        if (nf.options.includes(String(prev[nf.id]))) {
                            preserved[nf.id] = prev[nf.id];
                        }
                    } else if (nf.type !== "number" || (Number.isFinite(Number(prev[nf.id]))
                        && (nf.minimum === undefined || Number(prev[nf.id]) >= nf.minimum)
                        && (nf.maximum === undefined || Number(prev[nf.id]) <= nf.maximum))) {
                        preserved[nf.id] = prev[nf.id];
                    }
                }
            }
            return preserved;
        });
        const m = nextModel;
        if (m?.size_ui) {
            // Keep current resolution if supported
            const supportedRes = m.size_ui.resolutions.map((r) => r.id);
            if (!supportedRes.includes(sizeResolution)) {
                setSizeResolution(m.size_ui.default_resolution ?? "");
            }
        } else {
            const resField = m?.custom_fields?.find((f) => f.id === "resolution" && f.type === "select");
            if (resField?.options) {
                if (!resField.options.includes(sizeResolution)) {
                    setSizeResolution(resField.default ? String(resField.default) : (resField.options[0] ?? ""));
                }
            } else {
                setSizeResolution("");
            }
        }
    }, [imageModelId, firstImageId, sizeResolution]);

    const activeImageModelIds = Object.values(IMAGE_CAPABILITIES).filter(hasActiveModelApi).map((candidate) => candidate.id).join("|");
    const activeVideoModelIds = Object.values(VIDEO_CAPABILITIES).filter(hasActiveModelApi).map((candidate) => candidate.id).join("|");

    useEffect(() => {
        const firstActive = Object.values(IMAGE_CAPABILITIES).find(hasActiveModelApi);
        if (firstActive && !hasActiveModelApi(IMAGE_CAPABILITIES[imageModelId])) handleImageModelChange(firstActive.id);
    }, [activeImageModelIds, handleImageModelChange, imageModelId]);

    useEffect(() => {
        const firstActive = Object.values(VIDEO_CAPABILITIES).find(hasActiveModelApi);
        if (firstActive && !hasActiveModelApi(VIDEO_CAPABILITIES[videoModelId])) handleVideoModelChange(firstActive.id, "");
    }, [activeVideoModelIds, handleVideoModelChange, videoModelId]);

    useEffect(() => {
        if (mode !== "carousel") return;
        const current = IMAGE_CAPABILITIES[imageModelId];
        if (isCarouselModel(current) && hasActiveModelApi(current)) return;
        const fallback = Object.values(IMAGE_CAPABILITIES).find(model => hasActiveModelApi(model) && isCarouselModel(model));
        if (fallback) handleImageModelChange(fallback.id);
    }, [mode, imageModelId, handleImageModelChange]);

    const generationFields = withImageQuality(imageModel, imageFieldValues);
    const videoResolutions = videoModel.resolution_variant ? videoModel.resolution_variant.options ?? [] : [];
    const activeVariant = videoVariantId || videoResolutions[0];
    const durations = getDurations(videoModel, activeVariant);
    const videoRatios = getAspectRatios(videoModel, activeVariant) ?? [];
    const videoSizes = getSizes(videoModel, activeVariant) ?? [];
    // Custom dimension fields for AspectRatioPill
    const widthField = imageModel.custom_fields?.find(f => f.id.toLowerCase().includes("width"));
    const heightField = imageModel.custom_fields?.find(f => f.id.toLowerCase().includes("height"));
    const imageCustomFields = (widthField && heightField) ? {
        widthId: widthField.id,
        heightId: heightField.id,
        widthLabel: widthField.label,
        heightLabel: heightField.label,
        defaultWidth: Number(widthField.default) || 1024,
        defaultHeight: Number(heightField.default) || 768,
    } : null;

    const imageFields = imageModel.custom_fields.filter(field =>
        !(field.id === "aspect_ratio" && field.type === "select" && field.options?.length)
        && !(field.id === "resolution" && field.type === "select" && field.options?.length)
        && !(mode === "image" && imageCustomFields && (field === widthField || field === heightField))
    );

    // Unified aspect ratios
    const imageRatios = imageOutputRatios(imageModel);
    const sizeAspect = selectedImageFormats[0] ?? "";
    const selectedExtraFormatCount = Math.max(0, selectedImageFormats.length - 1);

    const updateCarouselSlideCount = (count: number) => {
        setCarouselSlideCount(count);
        setCarouselSlidePrompts(current => Array.from({ length: count }, (_, index) => current[index] ?? ""));
        setOpenCarouselPromptIndex(current => current === null ? 0 : Math.min(current, count - 1));
    };

    // Unified resolutions
    const imageResolutions: SizeUiResolution[] = imageModel.size_ui
        ? imageModel.size_ui.resolutions
        : (() => {
            const resField = imageModel.custom_fields?.find((f) => f.id === "resolution" && f.type === "select");
            return resField?.options?.map((opt) => ({ id: opt, base: 0 })) ?? [];
        })();

    const runCarousel = async (project: SocialProject, onlySlideId?: string, regenerateAll = false, resolvedModel?: ImageModelCapability) => {
        if (!project.slides?.length) throw new Error("El carrusel no tiene páginas.");
        const model = resolvedModel ?? IMAGE_CAPABILITIES[project.modelId];
        if (!model) throw new Error("El modelo del carrusel ya no está disponible.");
        const referenceSlot = model.media_slots.find(slot => slot.kind === "image" && !slot.required)
            ?? getEditVariant(model)?.slots.find(slot => slot.kind === "image");
        const tasksResponse = await fetch("/api/image-tasks", { cache: "no-store" });
        if (!tasksResponse.ok) throw new Error("No se pudo revisar el estado de las páginas.");
        const existingTasks = await tasksResponse.json() as Array<{ task_id: string; status?: string }>;
        const taskById = new Map(existingTasks.map(task => [task.task_id, task]));
        const cover = project.slides[0];
        let coverTaskId = cover.taskIds.at(-1);
        let submitted = 0;

        const submitSlide = async (slide: typeof cover, index: number, reference?: Blob) => {
            setPendingGeneration(current => current ? { ...current, progress: `Enviando página ${index + 1} de ${project.slides!.length}…` } : current);
            const form = new FormData();
            form.append("prompt", project.brief);
            form.append("model_id", project.modelId);
            form.append("size_aspect", project.aspectRatio ?? "");
            form.append("size_resolution", project.resolution ?? "");
            form.append("social_project_id", project.id);
            form.append("social_slide_id", slide.id);
            const values = { ...(project.fieldValues ?? {}) };
            if (model.custom_fields?.some(field => field.id === "n")) values.n = 1;
            form.append("field_values", JSON.stringify(values));
            if (reference && referenceSlot) {
                form.append(`slot_${referenceSlot.id}`, reference, "carousel-cover.png");
            } else if (index === 0 && project.modelId === imageModelId) {
                for (const [slotId, files] of Object.entries(slotFiles)) files.forEach(file => form.append(`slot_${slotId}`, file));
            }
            const response = await fetch("/api/generate-image", { method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() }, body: form });
            const result = await response.json().catch(() => ({})) as { task_id?: string; error?: string };
            if (!response.ok || !result.task_id) throw new Error(`Página ${index + 1}: ${generationError(result) || "no se pudo generar"}`);
            submitted += 1;
            await revalidateImageTasks();
            window.dispatchEvent(new Event("open-higgsfield:carousel-updated"));
            return result.task_id;
        };

        try {
            if (regenerateAll) {
                const source = cover.sourceTaskId && referenceSlot
                    ? await waitForImageResult(cover.sourceTaskId, progress => setPendingGeneration(current => current ? { ...current, progress } : current))
                    : undefined;
                coverTaskId = await submitSlide(cover, 0, source);
                const remaining = project.slides.slice(1);
                const coverReference = remaining.length > 0 && referenceSlot && coverTaskId && remaining.some(slide => !slide.sourceTaskId)
                    ? await waitForImageResult(coverTaskId, progress => setPendingGeneration(current => current ? { ...current, progress } : current))
                    : undefined;
                await Promise.all(remaining.map(async (slide, offset) => {
                    const reference = slide.sourceTaskId && referenceSlot
                        ? await waitForImageResult(slide.sourceTaskId, progress => setPendingGeneration(current => current ? { ...current, progress } : current))
                        : coverReference;
                    await submitSlide(slide, offset + 1, reference);
                }));
                return;
            }
            if (onlySlideId) {
                const targetIndex = project.slides.findIndex(slide => slide.id === onlySlideId);
                if (targetIndex < 0) throw new Error("No se encontró la página que quieres regenerar.");
                const target = project.slides[targetIndex];
                const referenceTaskId = target.sourceTaskId || (targetIndex > 0 ? coverTaskId : undefined);
                const reference = referenceTaskId && referenceSlot
                    ? await waitForImageResult(referenceTaskId, progress => setPendingGeneration(current => current ? { ...current, progress } : current))
                    : undefined;
                await submitSlide(target, targetIndex, reference);
                return;
            }
            if (!coverTaskId || ["FAILED", "ERROR", "CANCELLED"].includes(taskById.get(coverTaskId)?.status ?? "")) {
                const source = cover.sourceTaskId && referenceSlot ? await waitForImageResult(cover.sourceTaskId, progress => setPendingGeneration(current => current ? { ...current, progress } : current)) : undefined;
                coverTaskId = await submitSlide(cover, 0, source);
            }
            const remaining = project.slides.slice(1).filter(slide => {
                const last = slide.taskIds.at(-1);
                return !last || ["FAILED", "ERROR", "CANCELLED"].includes(taskById.get(last)?.status ?? "");
            });
            let coverReference: Blob | undefined;
            if (remaining.length > 0 && referenceSlot && coverTaskId && remaining.some(slide => !slide.sourceTaskId)) {
                coverReference = await waitForImageResult(coverTaskId, progress => setPendingGeneration(current => current ? { ...current, progress } : current));
            }
            if (remaining.length > 0) {
                setPendingGeneration(current => current ? { ...current, progress: `Encolando ${remaining.length} página${remaining.length === 1 ? "" : "s"}…` } : current);
                await Promise.all(remaining.map(async slide => {
                    const reference = slide.sourceTaskId && referenceSlot
                        ? await waitForImageResult(slide.sourceTaskId, progress => setPendingGeneration(current => current ? { ...current, progress } : current))
                        : coverReference;
                    await submitSlide(slide, project.slides!.findIndex(item => item.id === slide.id), reference);
                }));
            }
        } catch (cause) {
            const detail = cause instanceof Error ? cause.message : "No se pudo continuar.";
            throw new Error(`${submitted} página(s) nuevas enviadas. ${detail} Usa «Continuar pendientes» para reanudar sin duplicar las ya enviadas.`);
        }
    };

    useEffect(() => {
        const resume = async (event: Event) => {
            if (submissionInFlight.current) return;
            const detail = (event as CustomEvent<{ projectId: string; slideId?: string; regenerateAll?: boolean }>).detail;
            const projectId = detail?.projectId;
            if (!projectId) return;
            submissionInFlight.current = true;
            setApiError(null);
            setPendingGeneration({ model: "Carrusel", startedAt: Date.now(), progress: "Revisando páginas pendientes…" });
            try {
                const [response, catalogResponse] = await Promise.all([
                    fetch("/api/social?includeAssets=0", { cache: "no-store" }),
                    fetch("/api/catalog?mediaType=image", { cache: "no-store" }),
                ]);
                if (!response.ok) throw new Error("No se pudo cargar el carrusel.");
                if (!catalogResponse.ok) throw new Error("No se pudo cargar el catálogo de modelos.");
                const data = await response.json() as { projects?: SocialProject[] };
                const catalog = await catalogResponse.json() as { models?: ImageModelCapability[] };
                const project = data.projects?.find(item => item.id === projectId && item.format === "carousel");
                if (!project) throw new Error("No se encontró el carrusel.");
                const model = catalog.models?.find(item => item.id === project.modelId) ?? IMAGE_CAPABILITIES[project.modelId];
                if (!model) throw new Error("El modelo seleccionado ya no está disponible. Elige otro modelo e inténtalo nuevamente.");
                setPendingGeneration({ model: model.label, startedAt: Date.now(), progress: detail.regenerateAll ? "Preparando regeneración completa…" : detail.slideId ? "Preparando regeneración…" : "Revisando páginas pendientes…" });
                await runCarousel(project, detail.slideId, detail.regenerateAll, model);
            } catch (cause) {
                setApiErrorDetail(cause instanceof Error ? cause.message : "No se pudo continuar.");
                setApiError("ERR_GENERIC");
            } finally {
                submissionInFlight.current = false;
                setPendingGeneration(null);
                window.dispatchEvent(new Event("open-higgsfield:carousel-updated"));
            }
        };
        window.addEventListener("open-higgsfield:carousel-resume", resume);
        return () => window.removeEventListener("open-higgsfield:carousel-resume", resume);
    });

    const onSubmit = async (data: FormData) => {
        if (submissionInFlight.current || chatLock.current || referenceError) return;
        const previous = lastImageSubmit.current;
        if (mode === "image" && previous && Date.now() - previous.time < 400 &&
            (!data.prompt.trim() || previous.prompt === data.prompt)) return;
        if (!hasSelectedActiveApi) {
            setApiErrorDetail(`Conecta y activa una API compatible antes de generar ${mode === "video" ? "vídeo" : "imágenes"}.`);
            setApiError("ERR_GENERIC");
            return;
        }
        // Some catalogued image models deliberately expose no aspect-ratio
        // parameter. They must use the provider's own default instead of being
        // blocked by a client-side requirement that cannot be fulfilled.
        if (mode !== "video" && requiresImageAspectRatio(imageModel) && !sizeAspect) {
            setApiErrorDetail(null);
            setApiError("ERR_IMAGE_ASPECT_RATIO_REQUIRED");
            return;
        }
        submissionInFlight.current = true;
        setApiError(null);
        setApiErrorDetail(null);
        setElapsedSeconds(0);
        setPendingGeneration({ model: mode === "video" ? videoModel.label : imageModel.label, startedAt: Date.now(), progress: "Preparando solicitud…" });
        let submittedImages = 0;
        let imageRequestId: string | undefined;
        const updateImageRequest = (changes: Partial<ImageRequest>) => {
            setImageRequests(requests => requests.map(request =>
                request.id === imageRequestId ? { ...request, ...changes } : request));
        };
        try {
            const storedBrand = brands.find((brand) => brand.id === selectedBrandId);
            const selectedBrand = storedBrand && brandForGeneration(storedBrand, mode === "image" ? "post" : mode, referencePurpose);
            const selectedCharacter = characters.find((character) => character.id === selectedCharacterId);
            if (mode === "image" && selectedPose && !poseReferenceSlots(imageUploadSlots).length) {
                throw new Error("El modelo elegido no admite imágenes de referencia para la pose. Elige otro modelo o quita la pose.");
            }
            if (selectedCharacter && mode !== "video" && !imageUploadSlots.some(slot => slot.kind === "image")) {
                throw new Error("El modelo elegido no admite las referencias del personaje. Selecciona otro modelo de imagen.");
            }
            const multiReference = mode === "video" && referenceProfile(videoModel) && videoModel.media_slots.some(s => s.id === "input_references");
            if (!multiReference && mode === "video" && selectedCharacter && selectedBrand && brandLogoAssetIds(selectedBrand).length > 0) {
                throw new Error("Este modelo de video no puede recibir a la vez todas las fotos del personaje y los logos de marca. Genera primero una imagen con ambos y úsala como fotograma inicial.");
            }
            const brandPrompt = selectedBrand && mode === "video" ? brandIdentityPrompt(selectedBrand, videoSettings.aspectRatio || videoSettings.size) : "";
            if (mode === "carousel" && !selectedBrand) throw new Error("Selecciona un sistema de diseño para el carrusel.");
            const userText = await improver.prepare(data.prompt);
            const attachUserText = (body: globalThis.FormData) => {
                body.append("original_prompt", userText.trim());
                if (userText !== improver.original) body.append("before_improvement", improver.original);
            };
            const finalPrompt = [userText, brandPrompt].filter(Boolean).join("\n\n");
            if (finalPrompt.length > promptMax) {
                setApiError("ERR_PROMPT_TOO_LONG");
                return;
            }
            if (mode !== "video" && selectedBrand && brandImageAssetIds(selectedBrand).length > 0 && !imageUploadSlots.some(slot => slot.kind === "image")) {
                throw new Error("El modelo elegido no admite imágenes de referencia. Elige uno que admita los logos del sistema de diseño.");
            }
            let chatId = activeChat?.id;
            const addChat = async (body: globalThis.FormData, withReference = true) => {
                if (!chatId) {
                    chatId = crypto.randomUUID();
                    await chatCommand({ action: "create", id: chatId });
                    setActiveChat({ id: chatId, title: "Nuevo chat" });
                }
                body.append("chat_id", chatId);
                if (withReference && chatSlot && chatReference) {
                    body.append("chat_slot", chatSlot.id);
                    body.append("chat_reference", chatReference.turn.id + "#" + chatReference.index);
                }
            };
            const showConversation = () => {
                setActiveChat(c => c && c.title === "Nuevo chat" ? { ...c, title: data.prompt.trim().slice(0,80) || c.title } : c);
                setValue("prompt", ""); setChatReference(null); setChatView("conversation");
            };
            if (mode === "carousel") {
                const brief = userText.trim();
                if (brief.length > 2000) throw new Error("El prompt del carrusel admite hasta 2000 caracteres.");
                if (brief.length < 5) throw new Error("Describe la idea del carrusel con al menos cinco caracteres.");
                if (!selectedBrand) return;
                if (imageModel.media_slots.some(slot => slot.required)) throw new Error("Este modelo necesita una imagen inicial obligatoria. Elige otro modelo de imagen para el carrusel.");
                const response = await fetch("/api/social/carousels", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "create", name: brief.split(/[.!?\n]/)[0].slice(0, 100) || "Nuevo carrusel", brief, referencePurpose, brandId: selectedBrand.id, companyId: companySelection.selectedId || undefined, characterId: selectedCharacter?.id, modelId: imageModelId, aspectRatio: sizeAspect, resolution: sizeResolution, fieldValues: generationFields, slideCount: carouselSlideCount, slidePrompts: carouselSlidePrompts, language: "Español", autoStory: true }),
                });
                const result = await response.json().catch(() => ({})) as { project?: SocialProject; error?: string };
                if (!response.ok || !result.project) throw new Error(result.error || "No se pudo crear el carrusel.");
                const url = new URL(window.location.href); url.searchParams.set("carousel", result.project.id); window.history.replaceState(null, "", url);
                window.dispatchEvent(new Event("open-higgsfield:carousel-updated"));
                setValue("prompt", "");
                setCarouselSlidePrompts(Array.from({ length: carouselSlideCount }, () => ""));
                await runCarousel(result.project);
            } else if (mode === "video") {
                const body = new FormData();
                body.append("prompt", finalPrompt);
                attachUserText(body);
                body.append("model_id", videoModelId);
                if (companySelection.selectedId) body.append("company_id", companySelection.selectedId);
                body.append("variant_id", videoVariantId);
                const settings = improver.active || improver.improved ? {
                    ...videoSettings, expandPrompt: false,
                    fieldValues: { ...videoSettings.fieldValues, ...("prompt_optimizer" in videoSettings.fieldValues ? { prompt_optimizer: false } : {}) },
                } : videoSettings;
                body.append("settings", JSON.stringify(settings));
                if (selectedCharacter) body.append("character_id", selectedCharacter.id);
                for (const att of attachments) {
                    if (att.file) body.append(`file_${att.roleId}`, att.file);
                    else if (att.url) body.append(`url_${att.roleId}`, att.url);
                }
                await addChat(body);
                if (multiReference && selectedBrand) {
                    for (const id of brandLogoAssetIds(selectedBrand)) {
                        body.append("url_input_references", `/api/workflows/assets/${id}`);
                        body.append("brand_logo_url", `/api/workflows/assets/${id}`);
                    }
                } else if (selectedBrand?.logoAssetId && !selectedCharacter) {
                    const logoRole = videoModel.media_slots.find(role => role.kind === "image" &&
                        attachments.filter(item => item.roleId === role.id).length + Number(chatSlot?.id === role.id) < (role.multiple ? role.maxItems ?? Infinity : 1));
                    if (!logoRole && chatReference) throw new Error("No hay otra entrada disponible para el logo. Cambia el modelo o la selección de marca.");
                    if (logoRole) {
                        const logoResponse = await fetch(`/api/workflows/assets/${selectedBrand.logoAssetId}`, { cache: "no-store" });
                        if (!logoResponse.ok) throw new Error("No se pudo cargar el logo del sistema de diseño.");
                        body.append("brand_logo_slot", logoRole.id);
                        body.append(`file_${logoRole.id}`, await logoResponse.blob(), "brand-logo.png");
                    }
                }
                const json = await submitVideo(body, progress => setPendingGeneration(current => current ? { ...current, progress } : current));
                if (json.task_id) {
                    showConversation();
                } else {
                    setApiError(json.error ?? "ERR_GENERIC");
                    if (json.reference || json.retryAfter || (typeof json.error === "string" && !json.error.startsWith("ERR_"))) {
                        setApiErrorDetail(generationError(json) ?? null);
                    }
                }
                // A gallery refresh failure must not make an accepted submission look unsuccessful.
                void revalidateVideoTasks().catch(() => {});
            } else {
                const variants = selectedImageFormats.slice(1)
                    .map((ratio) => [ratio, imageRatios.find(([value]) => value === ratio)?.[1] ?? ratio] as const);
                const hasVariants = variants.length > 0;
                const referenceSlot = imageUploadSlots.find(slot => slot.kind === "image");
                if (hasVariants && !referenceSlot) {
                    setApiErrorDetail("Para adaptar un mismo post a varios formatos, selecciona un modelo que admita imágenes de referencia.");
                    setApiError("ERR_GENERIC");
                    return;
                }

                const ratioField = imageModel.custom_fields?.find(field => field.id === "aspect_ratio" && field.type === "select");
                const baseFieldValues = { ...generationFields };
                if (hasVariants && imageModel.custom_fields?.some(field => field.id === "n")) baseFieldValues.n = 1;
                const makeVariantPrompt = (label: string) => [
                    userText,
                    `ADAPTACIÓN DEL MISMO POST A ${label}. La imagen adjunta es la pieza original y debe ser tu referencia visual principal. Conserva exactamente el mismo tema, mensaje, elementos, producto/personas, identidad de marca, estilo y texto visible; no inventes una publicación distinta ni cambies las palabras. Recompón el diseño para el nuevo lienzo: expande o reconstruye el fondo, recoloca y escala los elementos, preserva márgenes seguros y evita cortar el logo, los sujetos o cualquier texto. No estires la imagen original.`,
                ].join("\n\n");

                if (hasVariants && variants.some(([, label]) => makeVariantPrompt(label).length > promptMax)) {
                    setApiError("ERR_PROMPT_TOO_LONG");
                    return;
                }

                const submitImage = async (ratio: string, promptText: string, reference?: Blob) => {
                    const body = new FormData();
                    const fieldValues = { ...baseFieldValues };
                    if (ratioField?.options?.includes(ratio)) fieldValues[ratioField.id] = ratio;
                    body.append("prompt", promptText);
                    attachUserText(body);
                    body.append("model_id", imageModelId);
                    if (companySelection.selectedId) body.append("company_id", companySelection.selectedId);
                    if (selectedBrand) {
                        body.append("brand_id", selectedBrand.id);
                        body.append("reference_purpose", referencePurpose);
                    }
                    if (selectedCharacter) body.append("character_id", selectedCharacter.id);
                    if (selectedPose) body.append("pose", JSON.stringify({ id: selectedPose.id, style: selectedPose.style, angle: selectedPose.angle }));
                    body.append("size_aspect", ratio);
                    body.append("size_resolution", sizeResolution);
                    body.append("field_values", JSON.stringify(fieldValues));
                    for (const [slotId, files] of Object.entries(slotFiles)) {
                        if (reference && slotId === referenceSlot?.id) continue;
                        files.forEach(file => body.append(`slot_${slotId}`, file));
                    }
                    if (reference && referenceSlot) {
                        body.append(`slot_${referenceSlot.id}`, reference, "original-post-reference.png");
                    }
                    await addChat(body, !reference);
                    if (!imageRequestId) {
                        const id = crypto.randomUUID();
                        imageRequestId = id;
                        const progress = hasVariants ? `Generando imagen principal para ${variants.length + 1} formatos…` : "Generando imagen…";
                        setImageRequests(requests => [...requests, { id, prompt: data.prompt, model: imageModel.label, progress }]);
                        setActiveChat(chat => chat?.id === chatId && chat?.title === "Nuevo chat"
                            ? { ...chat, title: data.prompt.trim().slice(0, 80) || chat.title } : chat);
                        if (getValues("prompt") === data.prompt) {
                            setValue("prompt", "");
                            requestAnimationFrame(() => {
                                autoResize();
                                textareaRef.current?.scrollIntoView({ block: "nearest" });
                            });
                        }
                        setChatReference(null);
                        lastImageSubmit.current = { time: Date.now(), prompt: data.prompt };
                        submissionInFlight.current = false;
                        setPendingGeneration(null);
                    }
                    const response = await fetch("/api/generate-image", { method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() }, body });
                    const result = await response.json().catch(() => ({})) as { task_id?: string; error?: string };
                    if (!response.ok || !result.task_id) throw new Error(generationError(result) ?? "No se pudo enviar la generación.");
                    submittedImages += 1;
                    void mutate(key => typeof key === "string" && key.startsWith("/api/generation-chats?"));
                    await revalidateImageTasks();
                    return result.task_id;
                };

                const extra = nano && nanoOptions.operation ? nanoOptions : undefined;
                if (extra) setNanoOptions(initialNano);
                const baseTaskId = await submitImage(sizeAspect, userText);
                if (extra) {
                    await waitForImageTask(baseTaskId, progress => updateImageRequest({ progress }));
                    updateImageRequest({progress:"Procesando en APIMart…"});
                    const result = await processNano(extra,baseTaskId,0);
                    await revalidateImageTasks();
                    setNanoResult({href:result.url ?? `?workspace=editor&task=${encodeURIComponent(baseTaskId)}&index=0`,external:!!result.url});
                }
                if (hasVariants && referenceSlot) {
                    const reference = await waitForImageResult(baseTaskId, progress => updateImageRequest({ progress }));
                    for (const [index, [ratio, label]] of variants.entries()) {
                        updateImageRequest({ progress: `Adaptando formato ${label} (${index + 1}/${variants.length})…` });
                        await submitImage(ratio, makeVariantPrompt(label), reference);
                    }
                }
                setImageRequests(requests => requests.filter(request => request.id !== imageRequestId));
            }
        } catch (error) {
            const message = error instanceof TypeError && /load failed|failed to fetch|networkerror/i.test(error.message)
                ? "" : error instanceof Error ? error.message : "";
            if (imageRequestId) {
                const detail = /^ERR_[A-Z0-9_]+$/.test(message) && tErrors.has(message as never)
                    ? tErrors(message, { max: imageModel.prompt_max ?? 10000 }) : message;
                const partial = submittedImages > 0 ? `Se enviaron ${submittedImages} de ${selectedImageFormats.length} formatos. ` : "";
                updateImageRequest({ error: partial + (detail || tErrors("ERR_GENERATION_CONNECTION_INTERRUPTED")) });
            } else if (/^ERR_[A-Z0-9_]+$/.test(message)) {
                setApiErrorDetail(null);
                setApiError(message);
            } else {
                setApiErrorDetail(message || null);
                setApiError("ERR_GENERATION_CONNECTION_INTERRUPTED");
            }
        } finally {
            // A background request may finish while a newer submission holds the lock.
            if (!imageRequestId) {
                submissionInFlight.current = false;
                setPendingGeneration(null);
            }
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (!e.repeat && !e.nativeEvent.isComposing && !submissionInFlight.current) void handleSubmit(onSubmit)();
        }
    };

    return (
        <aside
            aria-label="Panel de generación"
            data-collapsed={composerCollapsed}
            className={composerCollapsed
                ? "peer z-20 flex shrink-0 flex-col max-md:border-t max-md:border-white/10 max-md:bg-[#101010] max-md:pb-[max(.75rem,env(safe-area-inset-bottom))] md:absolute md:top-4 md:left-4 md:max-w-[calc(100vw-5rem)] md:items-start"
                : "absolute inset-y-0 right-0 z-20 flex w-[calc(100%-4rem)] flex-col border-l border-white/10 bg-[#101010] text-white md:relative md:right-auto md:w-[40%] md:min-w-[315px] md:shrink-0 md:border-r md:border-l-0"}
        >
            {!composerCollapsed && <button type="button" aria-label="Cerrar panel de generación"
                onClick={() => setComposerCollapsed(true)}
                className="absolute inset-y-0 right-full w-16 bg-black/60 backdrop-blur-sm md:hidden" />}
            <div className={composerCollapsed ? "max-md:order-last max-md:pt-3 max-md:pr-3 max-md:pl-16" : "flex h-16 shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 md:px-5"}>
                {!composerCollapsed && <h2 className="text-sm font-semibold">Panel de generación</h2>}
                <button
                    type="button"
                    aria-label={composerCollapsed ? "Mostrar chat de generación" : "Ocultar chat de generación"}
                    aria-expanded={!composerCollapsed}
                    aria-controls="generation-composer"
                    onClick={() => setComposerCollapsed(current => !current)}
                    className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#181818] px-3 text-xs font-semibold text-white/80 hover:bg-[#242424] focus-visible:outline-2 focus-visible:outline-brand ${composerCollapsed ? "max-md:h-12 max-md:w-full max-md:rounded-2xl max-md:border-transparent max-md:bg-brand max-md:text-base max-md:font-bold max-md:text-black max-md:active:brightness-90" : ""}`}
                >
                    {composerCollapsed ? <><MessageCircle className="md:hidden" size={22} /><PanelLeftOpen className="hidden md:block" size={17} />Mostrar chat</> : <PanelLeftClose className="max-md:rotate-180" size={17} />}
                </button>
            </div>
            {!composerCollapsed && activeChat && !historyOpen && mode !== "carousel" &&
                <button type="button" disabled={isGenerating || creatingChat} onClick={() => setChatView("conversation")}
                    className="shrink-0 truncate border-b border-white/10 px-4 py-3 text-left text-xs text-white/65 hover:text-white">
                    Ver conversación · {activeChat.title}
                </button>}
            {!composerCollapsed && historyOpen && <GenerationChats view={chatView} id={activeChat?.id ?? ""} setView={setChatView}
                onOpen={c => { activateChat(c, "conversation"); if (mode === "carousel") onModeChange("image"); }} onTitle={title => setActiveChat(c => c ? { ...c, title } : c)}
                onDeleted={id => {
                    if (!id || id === activeChat?.id) {
                        setActiveChat(null);
                        setChatReference(null);
                    }
                    setChatView("chats");
                }}
                onSeed={createChat} onReuse={t => writeInChat(t.prompt, t.mediaType, null)} onReference={(r,m) => writeInChat("", m, r)} />}
            <AnimatePresence>
                {apiError && (
                    <motion.div
                        role="alert"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        className="ml-auto mt-2 w-[min(22rem,calc(100vw-4rem))] max-w-full rounded-xl border border-amber-400/20 bg-[#201b13] px-4 py-3 text-sm"
                    >
                        <div className="flex items-center gap-2 text-amber-200" style={{ borderColor: "rgba(251,191,36,.22)" }}>
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span className="flex-1">{apiErrorDetail ?? (tErrors.has(apiError as never) ? tErrors(apiError as never) : tErrors("ERR_GENERIC"))}</span>
                            <button onClick={() => setApiError(null)} className="font-bold hover:opacity-70">×</button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {nanoResult && <div className="mx-4 flex items-center justify-between gap-2 text-sm text-brand"><a className="py-3" href={nanoResult.href} rel="noopener noreferrer" target={nanoResult.external?"_blank":undefined}>{nanoResult.external?"Abrir descarga temporal de APIMart":"Abrir capas en el editor"}</a><button type="button" className="size-11" aria-label="Descartar enlace" onClick={()=>setNanoResult(undefined)}>×</button></div>}
            {!composerCollapsed && imageRequests.length > 0 && (
                <ul aria-label="Solicitudes de imagen" aria-live="polite" className="mx-4 mt-2 max-h-[22dvh] shrink-0 space-y-2 overflow-y-auto">
                    {imageRequests.map(request => (
                        <li key={request.id} className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[.03] p-3 text-xs">
                            {request.error ? <AlertCircle className="size-4 shrink-0 text-amber-400" /> : <Loader2 className="size-4 shrink-0 animate-spin text-brand" />}
                            <div className="min-w-0 flex-1">
                                <p className="truncate font-medium" title={request.prompt}>{request.prompt || request.model}</p>
                                {request.error ? <>
                                    <p role="alert" className="mt-1 break-words text-amber-300">{request.error}</p>
                                    {request.prompt && <button type="button" className="mt-2 underline" onClick={() => navigator.clipboard.writeText(request.prompt)}>Copiar prompt</button>}
                                </> : <p className="mt-1 text-white/65">{request.progress}</p>}
                            </div>
                            {request.error && <button type="button" aria-label="Cerrar error" className="px-1 text-base"
                                onClick={() => setImageRequests(requests => requests.filter(item => item.id !== request.id))}>×</button>}
                        </li>
                    ))}
                </ul>
            )}

            {pendingGeneration && (
                <div className="mt-2 flex max-w-full items-center gap-3 rounded-2xl border border-brand/25 bg-[#111111] px-4 py-3 text-white shadow-xl">
                    <Loader2 aria-hidden="true" className="h-5 w-5 shrink-0 animate-spin text-brand" />
                    <div className="min-w-0 flex-1" role="status" aria-live="polite">
                        <p className="text-sm font-semibold">{tCommand("generationPending", { model: pendingGeneration.model })}</p>
                        <p className="mt-1 text-xs text-white/65">{pendingGeneration.progress || tCommand("generationWait")}</p>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-brand" aria-label={tCommand("generationElapsed", { seconds: elapsedSeconds })}>{elapsedSeconds}s</span>
                </div>
            )}

            <form
                id="generation-composer"
                hidden={composerCollapsed || historyOpen}
                aria-busy={isGenerating}
                onSubmit={handleSubmit(onSubmit)}
                className="min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4 sm:p-5 [&:not([hidden])]:flex"
            >
                    {/* Content: prompt + pills */}
                    <div className="min-w-0 flex-1 flex flex-col gap-4">
                        {chatReference && <div className="flex items-center gap-3 rounded-lg border border-white/15 p-2 text-xs">
                            {chatReference.turn.mediaType === "image" ? /* eslint-disable-next-line @next/next/no-img-element */
                                <img alt="Referencia seleccionada" src={chatReference.turn.results[chatReference.index]} className="h-14 w-16 rounded object-contain" /> :
                                <video aria-label="Video de referencia" controls preload="metadata" src={chatReference.turn.results[chatReference.index]} className="h-16 w-24 rounded" />}
                            <span className="flex-1">{referenceError || "Referencia para la siguiente generación"}</span>
                            <button type="button" className="rounded p-2 underline" onClick={() => setChatReference(null)}>Quitar</button>
                        </div>}
                        {/* Main prompt area */}
                        <div className="flex flex-wrap items-start gap-2 rounded-2xl border border-white/10 bg-white/[.035] p-3 focus-within:border-white/30">
                            {/* Plus / attach button */}
                            {mode === "video" && videoHasAttachments(videoModel) ? (
                                <AttachmentButton
                                    slots={videoRoleDescriptors}
                                    attachments={attachments}
                                    onAttachmentsChange={setAttachments}
                                />
                            ) : mode !== "video" && imageUploadSlots.length > 0 ? (
                                <ImageAttachmentButton
                                    slots={imageUploadSlots}
                                    slotFiles={slotFiles}
                                    onSlotFilesChange={setSlotFiles}
                                />
                            ) : mode === "video" ? (
                                <button
                                    type="button"
                                    className="w-8 h-8 border border-white/[.08] rounded-xl text-base font-medium leading-none cursor-pointer self-start grid place-items-center text-foreground shrink-0"
                                    style={{ background: "rgba(255,255,255,.05)" }}
                                >
                                    +
                                </button>
                            ) : null}

                            {/* Image slot thumbnails */}
                            {mode !== "video" && Object.values(slotFiles).some((f) => f.length > 0) && (
                                <div className="flex max-w-full items-center gap-[5px] flex-wrap">
                                    {Object.entries(slotFiles).flatMap(([slotId, files]) =>
                                        files.map((file, idx) => (
                                            <div key={`${slotId}-${idx}`} className="relative w-[50px] h-[50px] shrink-0">
                                                <FilePreview file={file} className="block object-cover rounded-[9px] w-[50px] h-[50px] border border-white/[.12]" />
                                                <button
                                                    type="button"
                                                    onClick={() => setSlotFiles((prev) => ({
                                                        ...prev,
                                                        [slotId]: (prev[slotId] ?? []).filter((_, i) => i !== idx),
                                                    }))}
                                                    className="absolute -top-[5px] -right-[5px] w-4 h-4 rounded-full border border-white/[.20] text-white text-[9px] grid place-items-center leading-none"
                                                    style={{ background: "rgba(20,20,20,.92)", zIndex: 2 }}
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {/* Video attachment thumbnails */}
                            {mode === "video" && attachments.length > 0 && (
                                <div className="flex max-w-full items-center gap-[5px] flex-wrap">
                                    {attachments.map((att) => (
                                        <div key={att.id} className="relative w-[50px] h-[50px] shrink-0">
                                            {att.kind === "image" && att.file ? (
                                                <FilePreview file={att.file} className="block object-cover rounded-[9px] w-[50px] h-[50px] border border-white/[.12]" />
                                            ) : att.previewUrl ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img src={att.previewUrl} alt="" className="block object-cover rounded-[9px] w-[50px] h-[50px] border border-white/[.12]" />
                                            ) : (
                                                <div className="rounded-[9px] grid place-items-center text-[20px] border border-white/[.10] w-[50px] h-[50px]" style={{ background: "rgba(255,255,255,.06)" }}>
                                                    📎
                                                </div>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => setAttachments(attachments.filter((a) => a.id !== att.id))}
                                                className="absolute -top-[5px] -right-[5px] w-4 h-4 rounded-full border border-white/[.20] text-white text-[9px] grid place-items-center leading-none"
                                                style={{ background: "rgba(20,20,20,.92)", zIndex: 2 }}
                                            >
                                                ×
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Prompt surface */}
                            <div className="min-w-[min(10rem,100%)] flex-1">
                                {mode === "carousel" && !isDragOverlayVisible && <p className="mb-1 text-[10px] font-bold uppercase tracking-[.08em] text-white/45">Prompt general del carrusel</p>}
                                {isDragOverlayVisible && hasDropTargets ? (
                                    <div
                                        className="rounded-[14px] border border-dashed p-2.5"
                                        style={{ borderColor: "rgba(16,204,242,.44)", background: "rgba(16,204,242,.06)" }}
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                        }}
                                        onDrop={(e) => {
                                            if (dropTargets.length === 1) {
                                                handleDropToTarget(dropTargets[0], e);
                                                return;
                                            }
                                            e.preventDefault();
                                        }}
                                    >
                                        {dropTargets.length === 1 ? (
                                            <div className="px-2 py-3 text-center">
                                                <p className="text-[11px] font-bold uppercase tracking-[.08em]" style={{ color: "rgba(16,204,242,.92)" }}>
                                                    {tCommand("dropSingleTitle", { field: dropTargets[0].label })}
                                                </p>
                                                <p className="mt-1 text-[12px]" style={{ color: "rgba(244,247,251,.72)" }}>
                                                    {tCommand("dropSingleHint")}
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="grid gap-2 sm:grid-cols-2">
                                                {dropTargets.map((target) => (
                                                    <div
                                                        key={target.id}
                                                        className="rounded-[10px] border px-2.5 py-2 transition-colors"
                                                        style={{
                                                            borderColor: activeDropTargetId === target.id ? "rgba(16,204,242,.64)" : "rgba(255,255,255,.16)",
                                                            background: activeDropTargetId === target.id ? "rgba(16,204,242,.14)" : "rgba(255,255,255,.04)",
                                                        }}
                                                        onDragEnter={(e) => {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            setActiveDropTargetId(target.id);
                                                        }}
                                                        onDragOver={(e) => {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            if (activeDropTargetId !== target.id) setActiveDropTargetId(target.id);
                                                        }}
                                                        onDragLeave={(e) => {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            setActiveDropTargetId((current) => (current === target.id ? null : current));
                                                        }}
                                                        onDrop={(e) => handleDropToTarget(target, e)}
                                                    >
                                                        <p className="text-[11px] font-bold" style={{ color: "#f4f7fb" }}>
                                                            {target.label}
                                                        </p>
                                                        <p className="mt-0.5 text-[10px]" style={{ color: "rgba(244,247,251,.58)" }}>
                                                            {target.kind.toUpperCase()} {target.required ? `• ${tCommand("required")}` : `• ${tCommand("optional")}`}
                                                        </p>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <textarea
                                        ref={textareaRef}
                                        disabled={creatingChat}
                                        rows={1}
                                        value={prompt}
                                        onChange={(e) => { setValue("prompt", e.target.value); autoResize(); }}
                                        onKeyDown={handleKeyDown}
                                        placeholder={mode === "carousel" ? "Describe tu carrusel: tema, público, mensaje y llamada a la acción…" : mode === "video" ? t("video.promptPlaceholder") : t("image.promptPlaceholder")}
                                        className="w-full border-none bg-transparent resize-none outline-none text-[15px] font-normal min-h-28 py-1.5 box-border text-foreground leading-[1.3]"
                                        style={{
                                            maxHeight: "35dvh",
                                            overflowY: "auto",
                                            overflowX: "hidden",
                                        }}
                                    />
                                )}
                            </div>
                        </div>

                        {improver.controls}
                        {mode === "carousel" && (
                            <div className="mt-1 rounded-2xl border border-white/[.08] bg-white/[.025] p-3">
                                <div className="mb-2 flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-[11px] font-bold uppercase tracking-[.08em] text-white/70">Prompt de cada página</p>
                                        <p className="mt-1 text-[11px] text-white/40">Puedes enviar un prompt específico para cada imagen. Si lo dejas vacío, se genera automáticamente desde la idea general.</p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2">
                                        <span className="text-[11px] tabular-nums text-brand">{carouselSlidePrompts.filter(promptText => promptText.trim()).length}/{carouselSlideCount}</span>
                                        <button
                                            type="button"
                                            aria-label={openCarouselPromptIndex === null ? "Mostrar prompts de las páginas" : "Ocultar prompts de las páginas"}
                                            title={openCarouselPromptIndex === null ? "Mostrar prompts" : "Ocultar prompts"}
                                            onClick={() => setOpenCarouselPromptIndex(current => current === null ? 0 : null)}
                                            className="grid h-7 w-7 place-items-center rounded-lg border border-white/[.08] text-white/55 transition hover:bg-white/[.06] hover:text-white"
                                        >
                                            <ChevronDown size={15} className={`transition-transform ${openCarouselPromptIndex === null ? "" : "rotate-180"}`} />
                                        </button>
                                    </div>
                                </div>
                                <div className="grid max-h-72 gap-2 overflow-y-auto pr-1">
                                    {carouselSlidePrompts.map((slidePrompt, index) => (
                                        <div key={index} className="overflow-hidden rounded-xl border border-white/[.07] bg-black/20">
                                            <button
                                                type="button"
                                                aria-expanded={openCarouselPromptIndex === index}
                                                onClick={() => setOpenCarouselPromptIndex(current => current === index ? null : index)}
                                                className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-white/[.04]"
                                            >
                                                <span className="text-[11px] font-bold uppercase tracking-[.06em] text-white/65">Prompt de la página {index + 1}</span>
                                                <ChevronDown size={15} className={`shrink-0 text-white/45 transition-transform ${openCarouselPromptIndex === index ? "rotate-180" : ""}`} />
                                            </button>
                                            {openCarouselPromptIndex === index && <div className="border-t border-white/[.07] p-3">
                                                <textarea
                                                    rows={7}
                                                    maxLength={2000}
                                                    value={slidePrompt}
                                                    onChange={event => setCarouselSlidePrompts(current => current.map((value, promptIndex) => promptIndex === index ? event.target.value : value))}
                                                    placeholder={`Escribe el prompt completo para la imagen ${index + 1}…`}
                                                    className="w-full resize-y border-none bg-transparent text-sm leading-relaxed text-foreground outline-none placeholder:text-white/25"
                                                />
                                                <p className="mt-1 text-right text-[10px] tabular-nums text-white/30">{slidePrompt.length}/2000</p>
                                            </div>}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Control row (pills) */}
                        <div className="flex flex-wrap items-center gap-2 mt-[2px]">
                            <StudioModePill mode={mode} onModeChange={onModeChange} disabled={isGenerating} />
                            <DesignSystemPill brands={brands} selectedId={selectedBrandId} loading={brandsLoading} onSelect={selectBrand} />
                            {mode !== "video" && brands.find(brand => brand.id === selectedBrandId)?.references?.some(ref => ref.enabled !== false && ref.applyTo && Object.hasOwn(purposes, ref.applyTo)) &&
                                <label className="flex items-center gap-1 rounded-full border border-white/10 px-3 py-2 text-xs text-white/65">
                                    Pieza
                                    <select aria-label="Tipo de pieza para referencias" value={referencePurpose} onChange={event => setReferencePurpose(event.target.value as Purpose)} className="bg-[#111] text-white">
                                        {Object.entries(purposes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                                    </select>
                                </label>}
                            <CharacterPill characters={characters} selectedId={selectedCharacterId} onSelect={setSelectedCharacterId} />
                            {mode === "image" && <PoseSelector selected={selectedPose} onSelect={setSelectedPose} disabled={isGenerating || creatingChat} supportsReferences={poseReferenceSlots(imageUploadSlots).length > 0} />}
                            <CompanySelect companies={companySelection.companies} selectedId={companySelection.selectedId} onSelect={companySelection.select} />
                            {mode === "video" ? (
                                <>
                                    <VideoModelPill
                                        modelId={videoModelId}
                                        variantId={videoVariantId}
                                        onModelChange={handleVideoModelChange}
                                    />
                                    {durations.length > 0 && <ControlChoices label="Duración" options={durations.map(d => [d, d + " s"])}
                                        selected={[videoSettings.duration]} onSelect={duration => setVideoSettings(s => ({ ...s, duration }))} />}
                                    {videoResolutions.length > 0 && <ControlChoices label="Resolución" options={videoResolutions.map(v => [v, v])}
                                        selected={[activeVariant ?? ""]} onSelect={v => handleVideoModelChange(videoModelId, v)} />}
                                    {videoSizes.length > 0 && <ControlChoices label="Tamaño del video" options={videoSizes.map(([label, id]) => [id, label])}
                                        selected={[videoSettings.size]} onSelect={size => setVideoSettings(s => ({ ...s, size }))} />}
                                    {videoRatios.length > 0 && <AspectRatioPill ratios={videoRatios.map(([label, id]) => [id, label])}
                                        disabled={videoModel.media_slots.some(slot => slot.kind === "image" && slot.type !== "reference" &&
                                            (attachments.some(a => a.roleId === slot.id) || chatSlot?.id === slot.id))}
                                        value={videoSettings.aspectRatio} onChange={aspectRatio => setVideoSettings(s => ({ ...s, aspectRatio }))} />}
                                    {videoModel.prompt_expansion && (
                                        <TogglePill
                                            label={t("video.expandPrompt")}
                                            icon="sparkle"
                                            value={videoSettings.expandPrompt}
                                            onChange={(v) => setVideoSettings((s) => ({ ...s, expandPrompt: v }))}
                                        />
                                    )}
                                    <VideoControlsPill
                                        model={videoModel}
                                        settings={videoSettings}
                                        onSettingsChange={setVideoSettings}
                                    />
                                </>
                            ) : (
                                <>
                                    {nano && <NanoTools value={nanoOptions} change={setNanoOptions}/>}
                                    <ImageModelPill
                                        modelId={imageModelId}
                                        onModelChange={handleImageModelChange}
                                        slotFiles={slotFiles}
                                        carouselMode={mode === "carousel"}
                                    />
                                    <AspectRatioPill
                                        ratios={imageRatios}
                                        allowAuto={mode === "image" && !requiresImageAspectRatio(imageModel)}
                                        selectedValues={mode === "carousel" ? selectedImageFormats.slice(0, 1) : selectedImageFormats}
                                        onSelectedValuesChange={setSelectedImageFormats}
                                        multiSelect={mode === "image" && imageUploadSlots.some((slot) => slot.kind === "image")}
                                        customFields={mode === "image" ? imageCustomFields : null}
                                        fieldValues={imageFieldValues}
                                        onFieldChange={(id, val) => setImageFieldValues((prev) => ({ ...prev, [id]: val }))}
                                    />
                                    {imageResolutions.length > 0 && <ControlChoices label="Resolución"
                                        options={imageResolutions.map(res => [res.id, res.id])} selected={[sizeResolution || imageResolutions[0].id]} onSelect={setSizeResolution} />}
                                    {mode === "carousel" && <ControlChoices label="Páginas del carrusel"
                                        options={Array.from({ length: 9 }, (_, i) => [String(i + 2), String(i + 2)])}
                                        selected={[String(carouselSlideCount)]} onSelect={v => updateCarouselSlideCount(Number(v))} />}
                                    <ModelFields fields={imageFields} values={generationFields}
                                        singleOutput={mode === "carousel" || selectedExtraFormatCount > 0}
                                        onChange={(id, value) => setImageFieldValues(current => ({ ...current, [id]: value }))} />
                                </>
                            )}
                        </div>
                        {mode !== "video" && <GenerationPrice key={imageModelId} model={imageModel} resolution={sizeResolution || String(imageFieldValues.resolution || "")} aspectRatio={providerImageAspect(imageModel, sizeAspect || String(imageFieldValues.aspect_ratio || ""))} quality={String(generationFields.quality || "")} count={mode === "carousel" ? carouselSlideCount : selectedExtraFormatCount ? 1 + selectedExtraFormatCount : Number(imageFieldValues.n ?? 1)} />}
                    </div>{/* end content wrapper */}

            </form>
            {!composerCollapsed && <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#101010] p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:px-5">
                {/* Keep navigation and submit as separate DOM nodes during a click. */}
                {historyOpen ? <button key="back" type="button" onClick={() => setChatView("compose")}
                    className="min-h-12 flex-1 rounded-2xl bg-white/10 px-2 text-sm font-semibold hover:bg-white/15">
                    Volver al panel
                </button> : <button key="generate" type="submit" form="generation-composer"
                    disabled={isGenerating || creatingChat || !!referenceError || !hasSelectedActiveApi}
                    title={hasSelectedActiveApi ? undefined : "Conecta una API para elegir un modelo"}
                    className="flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl bg-brand px-2 py-2 font-bold text-[#06151c] transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-75 disabled:active:scale-100">
                    {isGenerating && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                    {isGenerating ? tCommon("generating") : mode === "carousel" ? `Generar ${carouselSlideCount} imágenes` : tCommon("generate")}
                </button>}
                <button type="button" title="Nuevo chat" aria-label="Nuevo chat" disabled={isGenerating || creatingChat}
                    onClick={() => void createChat().catch(e => { setApiError("ERR_GENERIC"); setApiErrorDetail(e.message); })}
                    className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-50">
                    {creatingChat ? <Loader2 size={18} className="animate-spin" /> : <Plus size={22} />}
                </button>
                <button type="button" title="Historial de chats" aria-label="Historial de chats" aria-pressed={historyOpen}
                    disabled={isGenerating || creatingChat} onClick={() => setChatView(historyOpen ? "compose" : "chats")}
                    className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-50 aria-pressed:border-brand/50 aria-pressed:text-brand">
                    <History size={20} />
                </button>
            </div>}
        </aside>
    );
}
