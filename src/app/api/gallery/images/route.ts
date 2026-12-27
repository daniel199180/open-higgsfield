import { PhotoGallery } from "@/lib/photo-gallery";
import { inMediaFolder, isOpenUncensoredTask } from "@/lib/media-folder";
import { NextRequest, NextResponse } from "next/server";
import { isLayerTask } from "@/lib/image-layer-task";
import { authorizeRequest, limitRequest, readLimitedBody } from "@/lib/api-security";
import { getImageTasks, initStore } from "@/lib/task-store";
import { workflowStore } from "@/workflows/store";
import type { Asset, WorkflowRun } from "@/workflows/types";
import { hiddenWorkflowAssetIds } from "@/workflows/hidden-assets";
import { saveUploadedPhoto } from "@/workflows/assets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface GalleryImage {
    id: string;
    url: string;
    title: string;
    createdAt: number;
    source: "generation" | "upload" | "asset";
    taskId?: string;
    hiddenByDefault?: boolean;
}

export async function GET(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    try {
        await initStore();
        const gallery = new PhotoGallery();
        const folder = req.nextUrl.searchParams.get("folder");
        const images: GalleryImage[] = [];
        for (const task of getImageTasks()) {
            if (!inMediaFolder(isOpenUncensoredTask(task), folder) || task.status !== "COMPLETED" || isLayerTask(task) || task.reuse_state?.editor_internal) continue;
            const urls = task.result_urls ?? [];
            urls.forEach((url, index) => { if (!url) return;
                if (task.reuse_state?.edit_uploaded_source) gallery.source(`/api/download/${encodeURIComponent(task.task_id)}?index=${index}`, task.result_paths?.[index]);
                images.push({
                id: `task:${task.task_id}:${index}`,
                url: `/api/download/${encodeURIComponent(task.task_id)}?index=${index}`,
                title: task.prompt || "Imagen generada",
                createdAt: Date.parse(task.created_at) || 0,
                source: task.reuse_state?.edit_uploaded_source ? "upload" : "generation",
                taskId: task.task_id,
                hiddenByDefault: isOpenUncensoredTask(task),
            }); });
        }
        const assets = await workflowStore().list<Asset>("asset:");
        const hiddenAssets = hiddenWorkflowAssetIds(await workflowStore().list<WorkflowRun>("run:"), assets);
        for (const asset of assets) {
            if (!inMediaFolder(hiddenAssets.has(asset.id), folder)) continue;
            if (asset.kind !== "image") continue;
            images.push({ id: `asset:${asset.id}`, url: `/api/workflows/assets/${asset.id}`, title: "Imagen guardada", createdAt: asset.createdAt, source: asset.uploaded ? "upload" : "asset", hiddenByDefault: hiddenAssets.has(asset.id) });
        }
        images.sort((a, b) => b.createdAt - a.createdAt);
        return NextResponse.json({ images: await gallery.group(images) }, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
        return NextResponse.json({ error: "No se pudo cargar la galería de imágenes." }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    const limited = await limitRequest("gallery-upload", 20); if (limited) return limited;
    try {
        const mime = req.headers.get("content-type") ?? "";
        if (!/^image\/(png|jpeg|webp|avif)$/.test(mime)) return NextResponse.json({ error: "Sube una imagen PNG, JPEG, WebP o AVIF." }, { status: 400 });
        const asset = await saveUploadedPhoto(Buffer.from(await readLimitedBody(req, 20 * 1024 * 1024)));
        return NextResponse.json({ image: { id: `asset:${asset.id}`, url: `/api/workflows/assets/${asset.id}`, title: "Imagen guardada", createdAt: asset.createdAt, source: "upload" as const } }, { status: 201 });
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo guardar la imagen." }, { status: 400 });
    }
}
