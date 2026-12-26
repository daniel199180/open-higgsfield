import "server-only";
import sharp from "sharp";

const globalCache = globalThis as typeof globalThis & { __imagePreviewCache?: Map<string, Promise<Buffer>> };
const cache = globalCache.__imagePreviewCache ??= new Map<string, Promise<Buffer>>();

const presets = {
    thumb: { edge: 192, quality: 68 },
    gallery: { edge: 320, quality: 66 },
    preview: { edge: 480, quality: 75 },
};
type PreviewSize = keyof typeof presets;

export function previewSize(params: URLSearchParams): PreviewSize | undefined {
    if (params.get("download") === "1") return;
    const size = params.get("preview");
    if (size === "thumb" || size === "gallery") return size;
    if (size === "1") return "preview";
}

export async function imagePreview(key: string, source: () => Promise<Buffer>, size: PreviewSize = "preview"): Promise<Buffer> {
    const cacheKey = `${size}:${key}`;
    const cached = cache.get(cacheKey);
    if (cached) { cache.delete(cacheKey); cache.set(cacheKey, cached); return cached; }
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    const { edge, quality } = presets[size];
    const pending = source().then(data => sharp(data, { limitInputPixels: 40_000_000 }).rotate()
        .resize(edge, edge, { fit: "inside", withoutEnlargement: true })
        .webp({ quality }).toBuffer());
    cache.set(cacheKey, pending);
    try { return await pending; } catch (error) {
        if (cache.get(cacheKey) === pending) cache.delete(cacheKey);
        throw error;
    }
}

export async function previewResponse(key: string, source: () => Promise<Buffer>, size: PreviewSize) {
    const data = await imagePreview(key, source, size);
    return new Response(new Uint8Array(data), { headers: {
        "Content-Type": "image/webp",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
    } });
}

// The bounded cache also holds previews keyed by hashes of inline images.
export function clearImagePreviews() {
    cache.clear();
}
