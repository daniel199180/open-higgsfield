import "server-only";
import { getTask, initStore } from "./task-store";

// An edit may spend minutes at a provider before its parent link is persisted.
// Share leases across Next route bundles, without serializing provider calls.
const app = globalThis as typeof globalThis & { __imageReaders?: Map<string, number>; __deletingImage?: string };
const readers = app.__imageReaders ??= new Map<string, number>();

export async function acquireImageSources(ids: Iterable<string>) {
    await initStore();
    const keys = new Set(ids);
    for (const id of keys) {
        const state = getTask(id)?.reuse_state;
        for (const ref of [state?.edit_root_task_id, state?.edit_parent_task_id, state?.layer_source_task_id]) {
            if (typeof ref === "string") keys.add(ref);
        }
    }
    if (app.__deletingImage && keys.has(app.__deletingImage)) return null;
    for (const key of keys) readers.set(key, (readers.get(key) ?? 0) + 1);
    return () => {
        for (const key of keys) {
            const count = readers.get(key) ?? 0;
            if (count > 1) readers.set(key, count - 1);
            else readers.delete(key);
        }
    };
}

// Only entered by the serialized task writer.
export function beginImageDeletion(id: string) {
    if (readers.has(id) || app.__deletingImage) return null;
    app.__deletingImage = id;
    return () => { delete app.__deletingImage; };
}
