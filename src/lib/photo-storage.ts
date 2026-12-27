import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export function photoHash(data: Buffer) {
    return createHash("sha256").update(data).digest("hex");
}

// Publish only complete files, including when two workers upload the same input.
export async function savePhotoOnce(file: string, data: Buffer) {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    try {
        if ((await fs.readFile(file)).equals(data)) return;
        throw new Error("Conflicto de contenido de imagen.");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const temp = file + "." + randomUUID();
    try {
        await fs.writeFile(temp, data, { flag: "wx", mode: 0o600 });
        await fs.link(temp, file);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || !(await fs.readFile(file)).equals(data)) throw error;
    } finally {
        await fs.unlink(temp).catch(() => {});
    }
}

const cache = new Map<string, { version: string; hash: string }>();

// Only called with private paths from already visible gallery records.
export async function identifyPhoto(file: string, originals: Map<string, string>) {
    const stat = await fs.lstat(file);
    if (!stat.isFile()) return;
    const version = [stat.dev, stat.ino, stat.size, stat.mtimeMs].join("-");
    const cached = cache.get(file);
    const hash = cached?.version === version ? cached.hash : photoHash(await fs.readFile(file));
    if (cache.size >= 20000) cache.delete(cache.keys().next().value!);
    cache.set(file, { version, hash });
    const first = originals.get(hash);
    if (!first) originals.set(hash, file);
    else if (first !== file) {
        // Immutable references can share disk blocks without changing any old URL.
        // A cross-device volume or a read-only mount still supports visual grouping.
        const other = await fs.lstat(first).catch(() => undefined);
        if (!other || stat.dev !== other.dev || stat.ino === other.ino || !other.isFile()) return hash;
        const temp = file + "." + randomUUID();
        try {
            await fs.link(first, temp);
            if ((await fs.readFile(temp)).equals(await fs.readFile(file))) await fs.rename(temp, file);
        } catch { /* Keep both originals. */ }
        finally { await fs.unlink(temp).catch(() => {}); }
    }
    return hash;
}
