import "server-only";
import sharp from "sharp";

const globalCache = globalThis as typeof globalThis & { __imagePreviewCache?: Map<string, Promise<Buffer>> };
const cache = globalCache.__imagePreviewCache ??= new Map<string, Promise<Buffer>>();

export async function imagePreview(key: string, source: () => Promise<Buffer>): Promise<Buffer> {
    const cached = cache.get(key);
    if (cached) { cache.delete(key); cache.set(key, cached); return cached; }
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    const pending = source().then(data => sharp(data, { limitInputPixels: 40_000_000 }).rotate().resize(480, 480, { fit: "inside", withoutEnlargement: true }).webp({ quality: 75 }).toBuffer());
    cache.set(key, pending);
    try { return await pending; } catch (error) { cache.delete(key); throw error; }
}
