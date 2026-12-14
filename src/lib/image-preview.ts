import "server-only";
import sharp from "sharp";

const globalCache = globalThis as typeof globalThis & { __imagePreviewCache?: Map<string, Promise<Buffer>> };
const cache = globalCache.__imagePreviewCache ??= new Map<string, Promise<Buffer>>();

export async function imagePreview(key: string, source: () => Promise<Buffer>, size: "preview" | "thumb" = "preview"): Promise<Buffer> {
    const cacheKey = `${size}:${key}`;
    const cached = cache.get(cacheKey);
    if (cached) { cache.delete(cacheKey); cache.set(cacheKey, cached); return cached; }
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    const edge = size === "thumb" ? 192 : 480;
    const pending = source().then(data => sharp(data, { limitInputPixels: 40_000_000 }).rotate()
        .resize(edge, edge, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: size === "thumb" ? 68 : 75 }).toBuffer());
    cache.set(cacheKey, pending);
    try { return await pending; } catch (error) {
        if (cache.get(cacheKey) === pending) cache.delete(cacheKey);
        throw error;
    }
}

export async function previewResponse(key: string, source: () => Promise<Buffer>, thumbnail: boolean) {
    const data = await imagePreview(key, source, thumbnail ? "thumb" : "preview");
    return new Response(new Uint8Array(data), { headers: {
        "Content-Type": "image/webp",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
    } });
}
