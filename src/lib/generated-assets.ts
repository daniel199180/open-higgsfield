import sharp from "sharp";
import type { AnyTask, ImageTask, VideoTask } from "@/types";
import type { GeneratedAsset } from "@/providers/types";
import { saveDownload } from "@/lib/upload";
import { isDatabaseConfigured } from "@/lib/database";
import { detectGeneratedMediaType, downloadPublicMedia } from "./media-download";

function extensionFor(mimeType?: string, url?: string): string {
    const mime = mimeType?.toLowerCase() ?? "";
    if (mime.includes("jpeg")) return ".jpg";
    if (mime.includes("png")) return ".png";
    if (mime.includes("webp")) return ".webp";
    if (mime.includes("gif")) return ".gif";
    if (mime.includes("webm")) return ".webm";
    if (mime.includes("quicktime")) return ".mov";
    if (mime.includes("mp4")) return ".mp4";
    const match = url?.match(/\.(png|jpe?g|webp|gif|mp4|webm|mov)(?:\?|$)/i);
    return match ? `.${match[1].toLowerCase().replace("jpeg", "jpg")}` : ".bin";
}

async function materializeAsset(asset: GeneratedAsset): Promise<{ data: Buffer; mimeType?: string; sourceUrl?: string }> {
    if (asset.data) {
        if (asset.data.length > 256 * 1024 * 1024) throw new Error("ERR_INVALID_GENERATED_MEDIA");
        const data = Buffer.from(asset.data);
        const mimeType = detectGeneratedMediaType(data);
        if (!mimeType) throw new Error("ERR_INVALID_GENERATED_MEDIA");
        return { data, mimeType, sourceUrl: asset.url };
    }
    if (!asset.url) throw new Error("ERR_EMPTY_GENERATED_ASSET");
    const response = await downloadPublicMedia(asset.url);
    return {
        data: response.data,
        mimeType: response.mimeType,
        sourceUrl: asset.url,
    };
}

async function fitFourByFive(data: Buffer): Promise<Buffer> {
    const image = sharp(data, { animated: true, limitInputPixels: 100_000_000 });
    const meta = await image.metadata();
    const width = meta.autoOrient.width;
    const height = meta.pages && meta.pages > 1 ? meta.pageHeight ?? meta.height : meta.autoOrient.height;
    if (width * 5 === height * 4) return data;
    const unit = Math.max(1, Math.floor(Math.min(width / 4, height / 5)));
    return image.autoOrient().resize(4 * unit, 5 * unit, { fit: "cover", position: "centre" }).toBuffer();
}

export async function attachGeneratedAssets(task: AnyTask, assets: GeneratedAsset[]): Promise<void> {
    if (assets.length === 0) throw new Error("ERR_NO_GENERATED_ASSETS");

    if (task.media_type === "image") {
        const imageTask = task as ImageTask;
        const paths: string[] = [];
        const urls: string[] = [];
        for (const [index, asset] of assets.entries()) {
            const materialized = await materializeAsset(asset);
            const data = task.reuse_state?.output_aspect_ratio === "4:5"
                ? await fitFourByFive(materialized.data) : materialized.data;
            const mediaType = data === materialized.data ? materialized.mimeType : detectGeneratedMediaType(data);
            const ext = extensionFor(mediaType, materialized.sourceUrl);
            paths.push(await saveDownload(task.task_id, `_${index}${ext}`, data));
            if (isDatabaseConfigured()) {
                const mimeType = mediaType ?? (ext === ".jpg" ? "image/jpeg" : `image/${ext.slice(1)}`);
                urls.push(`data:${mimeType};base64,${data.toString("base64")}`);
            }
        }
        imageTask.result_paths = paths;
        imageTask.result_urls = urls.length > 0
            ? urls
            : paths.map((_, index) => `/api/download/${task.task_id}?index=${index}`);
        return;
    }

    const videoTask = task as VideoTask;
    const first = await materializeAsset(assets[0]);
    const ext = extensionFor(first.mimeType, first.sourceUrl);
    videoTask.video_path = await saveDownload(task.task_id, ext === ".bin" ? ".mp4" : ext, first.data);
    videoTask.video_urls = assets.flatMap((asset) => asset.url ? [asset.url] : []);
}
