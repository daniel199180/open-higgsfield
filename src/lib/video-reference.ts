import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { ReferenceProfile } from "@/models/video-references";
import { detectGeneratedMediaType, downloadPublicMedia } from "./media-download";
import { readAsset } from "@/workflows/assets";
import { getTask, initStore } from "./task-store";
import { readDownload, readLocalUpload } from "./upload";

const run = promisify(execFile);
const maxBytes = 30 * 1024 * 1024;
const sizes = [[1280, 720], [720, 1280], [960, 720], [720, 960], [720, 720], [1680, 720]];
const localOnly = ["-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm"];
const opts = { timeout: 10_000, maxBuffer: 128 * 1024, killSignal: "SIGKILL" as const };

export class VideoReferenceError extends Error {}

/** Fit character photos within HappyWan's 240–8000 px and 8:1 input limits. */
export async function characterPhoto(data: Buffer, profile: ReferenceProfile) {
    const photo = sharp(data, { limitInputPixels: 40_000_000 }).rotate();
    if (profile.muse) return photo.jpeg({ quality: 92 }).toBuffer();
    const { width, height } = (await photo.metadata()).autoOrient;
    const scale = Math.min(8000 / Math.max(width, height), Math.max(1, 240 / Math.min(width, height)));
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const minSide = Math.max(240, Math.ceil(Math.max(w, h) / 8));
    return photo.resize(Math.max(minSide, w), Math.max(minSide, h), { fit: "contain", background: "white" })
        .jpeg({ quality: 92 }).toBuffer();
}

export async function videoReferenceData(url: string): Promise<Buffer> {
    if (url.startsWith("/api/workflows/assets/")) {
        const { asset, data } = await readAsset(url.slice("/api/workflows/assets/".length).split(/[?#/]/)[0]);
        if (asset.kind !== "video") throw new VideoReferenceError("El archivo de la galería no es un video.");
        return data;
    }
    if (url.startsWith("/api/uploaded/")) return readLocalUpload(url.slice("/api/uploaded/".length));
    if (url.startsWith("/api/download/")) {
        await initStore();
        const task = getTask(decodeURIComponent(url.slice("/api/download/".length).split(/[?#/]/)[0]));
        if (task?.media_type !== "video") throw new VideoReferenceError("El video seleccionado ya no está disponible.");
        const file = task.video_path ?? task.result_paths?.[0];
        if (file) return readDownload(file);
        url = task.video_urls?.[0] ?? "";
    }
    return (await downloadPublicMedia(url, 0, maxBytes)).data;
}

interface Stream {
    codec_type: string; codec_name: string; width: number; height: number;
    duration?: string; avg_frame_rate: string; r_frame_rate: string;
    side_data_list?: { rotation?: number }[];
}

async function probe(file: string) {
    const { stdout } = await run("ffprobe", [...localOnly, "-show_entries",
        "stream=codec_type,codec_name,width,height,duration,avg_frame_rate,r_frame_rate:stream_side_data=rotation:format=duration", "-of", "json", file], opts);
    const info = JSON.parse(stdout) as { streams: Stream[]; format: { duration?: string } };
    const video = info.streams.find(stream => stream.codec_type === "video");
    const audio = info.streams.find(stream => stream.codec_type === "audio");
    if (!video?.width || !video.height || Math.max(video.width, video.height) > 4096) {
        throw new VideoReferenceError("El archivo no contiene un video válido de hasta 4096 × 4096 píxeles.");
    }
    const rotation = video.side_data_list?.find(side => side.rotation)?.rotation ?? 0;
    const [a, b] = video.avg_frame_rate.split("/").map(Number);
    return { ...video, rotation, fps: a / b, seconds: Number(video.duration ?? info.format.duration), audio: audio?.codec_name };
}

// Process only local media in a private temporary directory. Never pass a URL to FFmpeg.
export async function prepareVideoReference(data: Buffer, profile: ReferenceProfile, previousSeconds: number) {
    if (data.length > maxBytes) throw new VideoReferenceError("Cada video de referencia puede pesar hasta 30 MB.");
    const mime = detectGeneratedMediaType(data);
    if (!mime?.startsWith("video/")) throw new VideoReferenceError("Usa un archivo de video MP4, MOV o WebM.");
    const dir = await mkdtemp(path.join(tmpdir(), "hig-video-"));
    try {
        const input = path.join(dir, "input");
        const output = path.join(dir, "output.mp4");
        await writeFile(input, data, { mode: 0o600 });
        const meta = await probe(input);
        const { seconds, width, height, rotation, fps } = meta;
        if (!Number.isFinite(seconds) || seconds < profile.min || previousSeconds + seconds > profile.total + 0.001) {
            throw new VideoReferenceError(`${profile.name} requiere al menos ${profile.min} s por video y admite hasta ${profile.total} s en total. Ajusta la duración de tus referencias.`);
        }
        const compatible = profile.muse
            ? sizes.some(([w, h]) => w === width && h === height) && fps === 24 && meta.r_frame_rate === "24/1"
            : fps >= 24 && fps <= 60 && Math.min(width, height) >= 240 && Math.max(width / height, height / width) <= 8;
        if (compatible && !rotation && mime === "video/mp4" && meta.codec_name === "h264" && (!meta.audio || meta.audio === "aac")) {
            return { data, seconds };
        }
        const ratio = Math.abs(rotation) === 90 ? height / width : width / height;
        const distance = ([w, h]: number[]) => Math.abs(Math.log(w / h / ratio));
        const [w, h] = sizes.reduce((best, size) => distance(size) < distance(best) ? size : best);
        const filter = `fps=24,scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
        await run("ffmpeg", [...localOnly, "-nostdin", "-threads", "2", "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
            "-map_metadata", "-1", "-vf", filter, "-c:v", "libx264", "-threads", "2", "-pix_fmt", "yuv420p",
            "-preset", "veryfast", "-crf", "20", "-maxrate", "4M", "-bufsize", "8M", "-c:a", "aac", "-b:a", "128k",
            "-t", String(profile.total + 1), "-movflags", "+faststart", output], { ...opts, timeout: 90_000 });
        const result = await probe(output);
        if (result.rotation || result.width !== w || result.height !== h || result.fps !== 24 ||
            !Number.isFinite(result.seconds) || Math.abs(result.seconds - seconds) > 0.1 || result.seconds < profile.min ||
            previousSeconds + result.seconds > profile.total + 0.001) {
            throw new VideoReferenceError("No se pudo adaptar el video sin alterar su duración. Prueba con un MP4 de 24 fps.");
        }
        return { data: await readFile(output), seconds: result.seconds };
    } catch (error) {
        if (error instanceof VideoReferenceError) throw error;
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new VideoReferenceError("El servidor necesita FFmpeg para preparar el video.");
        throw new VideoReferenceError("No se pudo leer o convertir el video. Prueba con un MP4 H.264 de 24 fps.");
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}
