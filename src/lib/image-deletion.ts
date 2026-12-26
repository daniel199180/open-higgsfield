import "server-only";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { ImageTask } from "@/types";
import type { TaskEntry } from "./task-store";
import type { EditorDocument } from "./editor-document";
import { workflowStore } from "@/workflows/store";
import { DOWNLOADS_IMAGES_DIR } from "./upload";
import { isLayerTask } from "./image-layer-task";
import { clearImagePreviews } from "./image-preview";

export class ImageDeletionError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
}

const links = [
    ["edit_parent_task_id", "edit_parent_index"],
    ["edit_root_task_id", "edit_root_index"],
    ["layer_source_task_id", "layer_source_index"],
] as const;
type Store = Map<string, TaskEntry>;
type Commit = (updates: Map<string, TaskEntry | null>) => Promise<void>;

function localPath(file: string) {
    const resolved = path.resolve(file);
    if (path.dirname(resolved) !== path.resolve(DOWNLOADS_IMAGES_DIR)) {
        throw new ImageDeletionError("La ruta de la imagen no pertenece al almacenamiento de resultados.", 409);
    }
    return resolved;
}

async function regularFile(file: string) {
    const stat = await fs.lstat(file).catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
    });
    if (stat && !stat.isFile()) throw new ImageDeletionError("El resultado no es un archivo de imagen regular.", 409);
    return !!stat;
}

function bindDocument(doc: EditorDocument, replace: (id: string, index: number) => string) {
    doc.sourceTaskId = replace(doc.sourceTaskId, doc.sourceIndex);
    for (const { snapshot } of doc.history.entries) snapshot.taskId = replace(snapshot.taskId, snapshot.index);
}

// Keep a single internal source for each still-used output. It has its own ID,
// no MCP grant, no prompt, and no link to the deleted task's provider request.
async function preserveSource(task: ImageTask, index: number): Promise<TaskEntry> {
    const id = randomUUID();
    const file = task.result_paths?.[index];
    const url = task.result_urls?.[index];
    const paths = Array<string>(index + 1).fill("");
    const urls = Array<string>(index + 1).fill("");
    if (file && await regularFile(localPath(file))) {
        const ext = path.extname(file);
        if (!/^\.(?:png|jpe?g|webp|gif|avif|bin)$/i.test(ext)) throw new ImageDeletionError("No se pudo conservar el formato de la referencia.", 409);
        paths[index] = path.join(DOWNLOADS_IMAGES_DIR, id + "_" + index + ext);
        await fs.copyFile(file, paths[index], constants.COPYFILE_EXCL);
        urls[index] = `/api/download/${id}?index=${index}`;
    } else if (url?.startsWith("data:image/")) {
        urls[index] = url;
    } else {
        throw new ImageDeletionError("No se pudo conservar la imagen que necesita otra edición.", 409);
    }
    return {
        task_id: id, media_type: "image", status: "COMPLETED", model_id: task.model_id,
        provider_id: task.provider_id, company_id: task.company_id, created_at: task.created_at,
        result_paths: paths, result_urls: urls, events: [], _done: true,
        reuse_state: { editor_internal: true, preserved_reference: true },
    };
}

function withoutIndex(task: TaskEntry, index: number): TaskEntry {
    const paths = [...task.result_paths ?? []];
    const urls = [...task.result_urls ?? []];
    if (index < paths.length) paths[index] = "";
    if (index < urls.length) urls[index] = "";
    paths.forEach((file, i) => {
        if (!urls[i]) urls[i] = file ? `/api/download/${task.task_id}?index=${i}` : "";
    });
    const count = urls.filter(Boolean).length;
    const events = task.events.map(event => event.result_urls
        ? { ...event, result_urls: urls, result_count: count, has_download: count > 0 } : event);
    return { ...task, result_paths: paths, result_urls: urls, events };
}

// Invoked inside the shared task write queue. Never enumerate or delete uploads,
// brand assets, workflow assets, or files belonging to an unrelated generation.
export async function deleteImageResults(store: Store, taskId: string, index: number | undefined, commit: Commit) {
    const task = store.get(taskId);
    if (!task || task.media_type !== "image" || isLayerTask(task) || task.reuse_state?.editor_internal) {
        throw new ImageDeletionError("Imagen no encontrada.", 404);
    }
    if (!task._done && !["FAILED", "ERROR", "CANCELLED"].includes(task.status ?? "")) {
        throw new ImageDeletionError("Espera a que termine la generación para eliminarla.", 409);
    }
    const slots = Array.from({ length: Math.max(task.result_paths?.length ?? 0, task.result_urls?.length ?? 0) }, (_, i) => i)
        .filter(i => task.result_paths?.[i] || task.result_urls?.[i]);
    if (index !== undefined && !slots.includes(index)) throw new ImageDeletionError("Imagen no encontrada.", 404);
    const selected = new Set(index === undefined ? slots : [index]);
    const removeTask = selected.size === slots.length;
    const files = new Set<string>();
    for (const i of selected) {
        const file = task.result_paths?.[i];
        if (file) files.add(localPath(file));
        // Outpainting replaces the active path after the provider image was saved.
        if (i === 0 && task.reuse_state?.edit_mode === "expand" && /^[a-zA-Z0-9_-]+$/.test(taskId)
            && file && path.basename(file) === taskId + "_0-expanded.png") {
            for (const ext of ["png", "jpg", "jpeg", "webp", "gif", "bin"]) {
                files.add(path.join(DOWNLOADS_IMAGES_DIR, taskId + "_0." + ext));
            }
        }
    }

    const candidates = new Set<string>();
    if (removeTask) for (const [field] of links) {
        const id = task.reuse_state?.[field];
        if (typeof id === "string" && store.get(id)?.reuse_state?.preserved_reference) candidates.add(id);
    }
    const needed = new Set<number>();
    const consumers = new Set<TaskEntry>();
    const inspect = (id: string, i: number) => {
        candidates.delete(id);
        if (id === taskId && selected.has(i)) needed.add(i);
        return id;
    };
    for (const other of store.values()) {
        if (other === task) continue;
        const state = other.reuse_state;
        if (!state) continue;
        for (const [field, slot] of links) {
            const id = state[field];
            if (typeof id !== "string") continue;
            const i = Number(state[slot] ?? 0);
            inspect(id, i);
            if (id === taskId && selected.has(i)) consumers.add(other);
        }
    }
    const documents = slots.length || candidates.size ? await workflowStore().list<EditorDocument>("editor:", true) : [];
    let updateDocuments = false;
    for (const doc of documents) bindDocument(doc, (id, i) => {
        if (id === taskId && selected.has(i)) updateDocuments = true;
        return inspect(id, i);
    });

    const removals = new Map<string, TaskEntry | null>();
    removals.set(taskId, removeTask ? null : withoutIndex(task, index!));
    for (const id of candidates) {
        const source = store.get(id)!;
        for (const file of source.result_paths ?? []) if (file) files.add(localPath(file));
        removals.set(id, null);
    }
    // Another output can share a physical path, even within the same batch.
    for (const [id, other] of store) {
        const retained = removals.has(id) ? removals.get(id) : other;
        for (const file of retained?.result_paths ?? []) if (file) files.delete(path.resolve(file));
    }
    for (const file of files) if (!await regularFile(file)) files.delete(file);

    if (needed.size) {
        const updates = new Map<string, TaskEntry | null>();
        const ids = new Map<number, string>();
        try {
            for (const i of needed) {
                const source = await preserveSource(task, i);
                ids.set(i, source.task_id);
                updates.set(source.task_id, source);
            }
        } catch (error) {
            for (const source of updates.values()) for (const file of source?.result_paths ?? []) if (file) await fs.unlink(file);
            throw error;
        }
        const replace = (id: string, i: number) => id === taskId ? ids.get(i) ?? id : id;
        for (const other of consumers) {
            const state = { ...other.reuse_state };
            for (const [field, slot] of links) {
                if (state[field] === taskId) state[field] = replace(taskId, Number(state[slot] ?? 0));
            }
            updates.set(other.task_id, { ...other, reuse_state: state });
        }
        // Persist the new source and every dependent link before unlinking anything.
        await commit(updates);
        if (updateDocuments) await workflowStore().transaction(docs => {
            for (const [key, value] of docs) {
                if (!key.startsWith("editor:")) continue;
                const doc = value as EditorDocument;
                let changed = false;
                bindDocument(doc, (id, i) => {
                    const next = replace(id, i);
                    if (next !== id) changed = true;
                    return next;
                });
                if (changed) doc.revision++;
            }
        });
    }

    for (const file of files) await fs.unlink(file);
    clearImagePreviews();
    // Keep the original record retryable until both persistence layers acknowledge the deletion.
    await commit(removals);
}
