import { inMediaFolder, isOpenUncensoredTask } from "@/lib/media-folder";
import { NextRequest, NextResponse } from "next/server";
import { uploadedPhotos, userPrompt } from "@/lib/image-details";
import { isLayerTask } from "@/lib/image-layer-task";
import { authorizeRequest } from "@/lib/api-security";
import { getImageTasks, getVideoTasks, initStore } from "@/lib/task-store";
import type { AudioResult } from "@/audio/types";
import type { Asset, WorkflowRun } from "@/workflows/types";
import { hiddenWorkflowAssetIds } from "@/workflows/hidden-assets";
import { workflowStore } from "@/workflows/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type GalleryResourceKind = "image" | "video" | "audio";

export interface GalleryResource {
    id: string;
    kind: GalleryResourceKind;
    url: string;
    title: string;
    createdAt: number;
    source: "generation" | "asset" | "upload";
    taskId?: string;
    hiddenByDefault?: boolean;
}

export async function GET(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    try {
        await initStore();
        const folder = req.nextUrl.searchParams.get("folder");
        const resources: GalleryResource[] = [];
        const kind = req.nextUrl.searchParams.get("kind");

        const uploads = (!kind || kind === "image") && req.nextUrl.searchParams.get("source") === "uploads";
        if (uploads) {
            // A directory scan would resurface unlinked files and lose folder boundaries.
            const seen = new Set<string>();
            for (const task of [...getImageTasks(), ...getVideoTasks()]) {
                if (!inMediaFolder(isOpenUncensoredTask(task), folder) || task.reuse_state?.editor_internal) continue;
                if (task.media_type === "image" && isLayerTask(task)) continue;
                const date = Date.parse(task.created_at) || 0;
                const prompt = task.media_type === "image" ? userPrompt(task) : task.reuse_state?.original_prompt;
                const photos = uploadedPhotos(task);
                if (task.media_type === "image" && task.reuse_state?.edit_uploaded_source && (task.result_paths?.[0] || task.result_urls?.[0])) {
                    photos.push(`/api/download/${encodeURIComponent(task.task_id)}?index=0`);
                }
                for (const url of photos) {
                    if (seen.has(url)) continue;
                    seen.add(url);
                    resources.push({
                        id: `upload:${url}`, kind: "image", url, source: "upload", createdAt: date,
                        title: typeof prompt === "string" && prompt.trim() ? prompt.slice(0, 160) : "Referencia guardada",
                        hiddenByDefault: isOpenUncensoredTask(task),
                    });
                }
            }
        } else if (!kind || kind === "image") {
            for (const task of getImageTasks()) {
                if (!inMediaFolder(isOpenUncensoredTask(task), folder) || task.status !== "COMPLETED" || isLayerTask(task) || task.reuse_state?.editor_internal) continue;
                for (const [index, url] of (task.result_urls ?? []).entries()) { if (!url) continue; resources.push({
                    id: `task:${task.task_id}:${index}`, kind: "image",
                    url: `/api/download/${encodeURIComponent(task.task_id)}?index=${index}`,
                    title: task.prompt || "Imagen generada", createdAt: Date.parse(task.created_at) || 0,
                    source: "generation", taskId: task.task_id,
                    hiddenByDefault: isOpenUncensoredTask(task),
                }); }
            }
        }

        if (!uploads && (!kind || kind === "video")) {
            for (const task of getVideoTasks()) {
                if (!inMediaFolder(isOpenUncensoredTask(task), folder) || task.status !== "COMPLETED") continue;
                const url = task.video_path ? `/api/download/${encodeURIComponent(task.task_id)}?inline=1` : task.video_urls?.[0];
                if (!url) continue;
                resources.push({
                    id: `task:${task.task_id}:video`, kind: "video", url,
                    title: task.prompt || "Video generado", createdAt: Date.parse(task.created_at) || 0,
                    source: "generation", taskId: task.task_id,
                    hiddenByDefault: isOpenUncensoredTask(task),
                });
            }
        }

        const [assets, audios] = await Promise.all([
            workflowStore().list<Asset>("asset:", uploads),
            !uploads && (!kind || kind === "audio") ? workflowStore().list<AudioResult>("audio:") : [] as AudioResult[],
        ]);
        const audioTitles = new Map(audios.map(audio => [audio.assetId, audio.voiceName || "Audio generado"]));
        const hiddenAssets = hiddenWorkflowAssetIds(await workflowStore().list<WorkflowRun>("run:", uploads), assets);
        for (const asset of assets) {
            if (!inMediaFolder(hiddenAssets.has(asset.id), folder)) continue;
            if (uploads && (asset.kind !== "image" || !asset.uploaded)) continue;
            if (asset.kind !== "image" && asset.kind !== "video" && asset.kind !== "audio") continue;
            if (kind && kind !== asset.kind) continue;
            resources.push({
                id: `asset:${asset.id}`, kind: asset.kind, url: `/api/workflows/assets/${asset.id}`,
                title: asset.uploaded ? "Foto subida" : asset.kind === "audio" ? (audioTitles.get(asset.id) || "Audio generado") : asset.kind === "video" ? "Video guardado" : "Imagen guardada",
                createdAt: asset.createdAt, source: asset.uploaded ? "upload" : "asset",
                hiddenByDefault: hiddenAssets.has(asset.id),
            });
        }
        resources.sort((left, right) => right.createdAt - left.createdAt);
        const query = req.nextUrl.searchParams.get("q")?.trim().slice(0, 160).toLocaleLowerCase("es");
        const matches = query ? resources.filter(item => item.title.toLocaleLowerCase("es").includes(query)) : resources;
        const offset = Math.max(0, Number(req.nextUrl.searchParams.get("offset")) || 0);
        const limit = Math.min(80, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 12));
        const page = req.nextUrl.searchParams.has("limit") ? matches.slice(offset, offset + limit) : matches;
        return NextResponse.json({ resources: page, total: matches.length }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
        return NextResponse.json({ error: "No se pudo cargar la galería de recursos." }, { status: 500 });
    }
}
