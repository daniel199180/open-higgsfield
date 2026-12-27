import path from "node:path";
import type { GalleryImage } from "@/app/api/gallery/images/route";
import type { GalleryResource } from "@/app/api/gallery/resources/route";
import type { AnyTask } from "@/types";
import { WORKFLOW_DIR } from "@/workflows/store";
import { STORAGE_ROOT } from "./storage-paths";
import { identifyPhoto } from "./photo-storage";

type Origin = "manual" | "automatic" | "unknown";
type Usage = { taskId: string; origin: Origin; originalHash?: string; title?: string };

export class PhotoGallery {
    private uses = new Map<string, Usage[]>();
    private sources = new Map<string, string>();

    record(task: AnyTask, photos: string[], title?: string) {
        const state = task.reuse_state;
        const add = (url: string, origin: Origin, originalHash?: string) => {
            const list = this.uses.get(url) ?? [];
            list.push({ taskId: task.task_id, origin, originalHash, title });
            this.uses.set(url, list);
        };
        const known = new Set<string>();
        if (Array.isArray(state?.photoReferences)) for (const ref of state.photoReferences) {
            if (typeof ref?.url !== "string") continue;
            known.add(ref.url);
            add(ref.url, ref.automatic ? "automatic" : "manual", ref.originalHash);
        }
        for (const url of photos) if (!known.has(url)) add(url, state?.edit_mode ? "manual" : "unknown");
        if (typeof state?.edit_parent_task_id === "string" && !state.edit_parent_index)
            add(`/api/download/${encodeURIComponent(state.edit_parent_task_id)}?index=0`, "manual");
        if (typeof state?.source_asset_id === "string") add(`/api/workflows/assets/${state.source_asset_id}`, "manual");
    }

    automatic(url: string) {
        return this.uses.get(url)?.some(use => use.origin === "automatic");
    }

    source(url: string, file?: string) {
        if (file && path.dirname(file) === path.join(STORAGE_ROOT, "downloads", "images")) this.sources.set(url, file);
    }

    private file(url: string) {
        if (/^\/api\/uploaded\/[\w.-]+$/.test(url)) return path.join(STORAGE_ROOT, "uploads", path.basename(url));
        if (/^\/api\/workflows\/assets\/[a-f0-9-]{36}$/.test(url)) return path.join(WORKFLOW_DIR, "assets", path.basename(url));
        return this.sources.get(url);
    }

    // Input is newest first and already filtered by folder and visibility.
    async group<T extends GalleryResource | GalleryImage>(items: T[], query?: string, origin?: string | null) {
        const originals = new Map<string, string>();
        const keys = new Map<string, string>();
        const aliases = new Map<string, string>();
        for (const item of items) {
            if (item.source !== "upload" || keys.has(item.url)) continue;
            const file = this.file(item.url);
            const hash = file && await identifyPhoto(file, originals).catch(() => undefined);
            keys.set(item.url, hash || item.url);
            // Link provider conversions only to their recorded original, never by visual similarity.
            if (hash) for (const use of this.uses.get(item.url) ?? []) {
                if (use.originalHash && hash !== use.originalHash) aliases.set(hash, use.originalHash);
            }
        }
        const groups = new Map<string, T[]>();
        for (const item of items) {
            let key = keys.get(item.url) ?? item.id;
            const visited = new Set<string>();
            while (aliases.has(key) && !visited.has(key)) {
                visited.add(key);
                key = aliases.get(key)!;
            }
            const group = groups.get(key) ?? [];
            group.push(item);
            groups.set(key, group);
        }
        const results: T[] = [];
        const matches = (title?: string) => !query || title?.toLocaleLowerCase("es").includes(query);
        for (const group of groups.values()) {
            const first = group[0];
            if (first.source !== "upload") {
                if (matches(first.title)) results.push(first);
                continue;
            }
            const uses = group.flatMap(item => this.uses.get(item.url) ?? []);
            const original = group.find(item => !item.url.startsWith("/api/uploaded/"));
            const origins = new Set(uses.map(use => use.origin));
            if (group.some(item => item.url.startsWith("/api/download/") || item.id.startsWith("asset:"))) origins.add("manual");
            if (origins.size > 1) origins.delete("unknown");
            if (origin && !origins.has(origin as Origin)) continue;
            const title = uses.find(use => use.title && matches(use.title))?.title ?? group.find(item => matches(item.title))?.title;
            if (!title) continue;
            results.push({ ...(original ?? first), title, createdAt: first.createdAt, origins: [...origins],
                uses: new Set(uses.map(use => use.taskId)).size, copies: group.length });
        }
        return results;
    }
}
