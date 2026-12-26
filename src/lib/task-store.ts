import fs from "fs/promises";
import path from "path";
import type { AnyTask, VideoTask, ImageTask } from "@/types";
import { resumePendingTasks } from "@/lib/poller";
import { STORAGE_ROOT } from "@/lib/storage-paths";
import { deletePersistedTask, loadPersistedTasks, persistTasks } from "@/lib/database";

const TASKS_FILE = path.join(STORAGE_ROOT, "tasks_history.json");

export type TaskEntry = AnyTask & { events: NonNullable<AnyTask["events"]>; _done: boolean };

// Use global to ensure a single shared instance across Next.js route-handler bundles,
// which each compile shared modules independently in development.
const g = global as typeof globalThis & {
    __taskMemStore?: Map<string, TaskEntry>;
    __taskInitPromise?: Promise<void>;
    __taskWrite?: Promise<void>;
};
if (!g.__taskMemStore) g.__taskMemStore = new Map<string, TaskEntry>();
const memStore = g.__taskMemStore;

const SAVE_FIELDS: (keyof ImageTask | keyof VideoTask)[] = [
    "task_id", "company_id", "status", "provider_id", "provider_model_id", "provider_connection_id", "provider_task_id", "provider_operation",
    "freepik_task_id", "freepik_status",
    "prompt", "params", "model_id", "poll_url",
    "created_at", "media_type", "internal_kind", "response_style", "result_paths", "result_urls",
    "reuse_state", "error_message",
];
const VIDEO_SAVE_FIELDS: (keyof VideoTask)[] = ["video_path", "video_urls", "image_url"];

function buildLocalImageUrls(taskId: string, resultPaths?: string[]): string[] {
    if (!resultPaths || resultPaths.length === 0) return [];
    return resultPaths.map((file, i) => file ? `/api/download/${taskId}?index=${i}` : "");
}

function buildSnapshot(store = memStore): AnyTask[] {
    return [...store.values()].map((t) => {
        const out: Record<string, unknown> = {};
        for (const k of SAVE_FIELDS) {
            if (k in t) out[k] = (t as unknown as Record<string, unknown>)[k];
        }

        if (t.media_type === "image") {
            const imageTask = t as ImageTask;
            out.result_urls = imageTask.result_urls?.length
                ? imageTask.result_urls
                : buildLocalImageUrls(t.task_id, imageTask.result_paths);
        }

        if (t.media_type === "video") {
            for (const k of VIDEO_SAVE_FIELDS) {
                const v = t as VideoTask;
                if (k in v) out[k] = (v as unknown as Record<string, unknown>)[k];
            }
        }
        return out as unknown as AnyTask;
    });
}

async function saveTasksToFile(snapshot: AnyTask[]): Promise<void> {

    const tmp = TASKS_FILE + ".tmp";
    try {
        await fs.mkdir(path.dirname(TASKS_FILE), { recursive: true });
        await fs.writeFile(tmp, JSON.stringify(snapshot, null, 2));
        await fs.rename(tmp, TASKS_FILE);
    } catch {
        // rename can fail across fs boundaries in some environments — fall back to direct write
        try { await fs.unlink(tmp); } catch { /* ignore */ }
        await fs.writeFile(TASKS_FILE, JSON.stringify(snapshot, null, 2));
    }
}

// Route bundles share the same temporary file. Serialize snapshots, not provider calls.
function enqueueWrite(write: () => Promise<void>) {
    const next = (g.__taskWrite ?? Promise.resolve()).then(write);
    g.__taskWrite = next.catch(() => {});
    return next;
}

export function saveTasks(): Promise<void> {
    return enqueueWrite(saveSnapshot);
}

async function saveSnapshot() {
    const snapshot = buildSnapshot();
    const results = await Promise.allSettled([
        saveTasksToFile(snapshot),
        persistTasks(snapshot),
    ]);
    for (const result of results) {
        if (result.status === "rejected") {
            console.error("[task-store] persistence error:", result.reason);
        }
    }
}

function hydrateTask(row: AnyTask) {
    const tid = row.task_id;
    if (!tid) return;

    if (row.media_type === "image" && (!row.result_urls || row.result_urls.length === 0)) {
        row.result_urls = buildLocalImageUrls(tid, row.result_paths);
    }

    const status = row.status ?? row.freepik_status ?? "";
    row.status = status;
    const isDone = ["COMPLETED", "FAILED", "ERROR", "CANCELLED"].includes(status);
    const events: NonNullable<AnyTask["events"]> = [];

    if (status === "COMPLETED") {
        if (row.media_type === "image") {
            events.push({ type: "completed", media_type: "image", result_urls: row.result_urls ?? [], has_download: !!(row.result_paths?.length || row.result_urls?.length) });
        } else {
            const vt = row as VideoTask;
            events.push({ type: "completed", video_urls: vt.video_urls ?? [], has_download: !!vt.video_path });
        }
    } else if (["FAILED", "ERROR", "CANCELLED"].includes(status)) {
        events.push({ type: "failed", status, message: row.error_message });
    }

    memStore.set(tid, { ...row, events, _done: isDone });
}

export async function loadTasks(): Promise<Map<string, AnyTask & { events: NonNullable<AnyTask["events"]>; _done: boolean }>> {
    try {
        const persisted = await loadPersistedTasks();
        if (persisted.length > 0) {
            for (const row of persisted) hydrateTask(row);
            return memStore;
        }
    } catch (error) {
        console.error("[task-store] database load error:", error);
    }

    try {
        const raw = await fs.readFile(TASKS_FILE, "utf-8");
        const rows: AnyTask[] = JSON.parse(raw);
        for (const row of rows) hydrateTask(row);
    } catch {
        // File doesn't exist yet — start fresh
    }
    return memStore;
}

export function getStore() {
    return memStore;
}

export function getTask(taskId: string) {
    return memStore.get(taskId);
}

export function setTask(task: AnyTask & { events: NonNullable<AnyTask["events"]>; _done: boolean }) {
    memStore.set(task.task_id, task);
}

// Deletions require acknowledgement from every configured store. A failed
// write must not look successful to the caller or race the next snapshot.
async function commitChanges(changes: Map<string, TaskEntry | null>) {
    const staged = new Map(memStore);
    for (const [id, task] of changes) {
        if (task) staged.set(id, task);
        else staged.delete(id);
    }
    const snapshot = buildSnapshot(staged);
    await persistTasks(snapshot.filter(task => changes.has(task.task_id)));
    for (const [id, task] of changes) if (!task) await deletePersistedTask(id);
    await saveTasksToFile(snapshot);
    for (const [id, task] of changes) {
        if (!task) memStore.delete(id);
        else {
            const current = memStore.get(id);
            // A running poller holds its own reference to this object.
            if (current && current.reuse_state !== task.reuse_state) current.reuse_state = task.reuse_state;
            else memStore.set(id, task);
        }
    }
}

export async function deleteTask(taskId: string, imageIndex?: number) {
    await initStore();
    return enqueueWrite(async () => {
        const task = memStore.get(taskId);
        if (task?.media_type === "video" && imageIndex === undefined) {
            await commitChanges(new Map([[taskId, null]]));
            return;
        }
        const { deleteImageResults, ImageDeletionError } = await import("./image-deletion");
        const { beginImageDeletion } = await import("./image-activity");
        const release = beginImageDeletion(taskId);
        if (!release) throw new ImageDeletionError("Esta imagen está en uso. Espera a que termine la edición.", 409);
        try { await deleteImageResults(memStore, taskId, imageIndex, commitChanges); }
        finally { release(); }
    });
}

export function pushEvent(taskId: string, event: NonNullable<AnyTask["events"]>[number]) {
    const task = memStore.get(taskId);
    if (!task) return;
    task.events.push(event);
    if (["completed", "failed", "timeout", "error"].includes(event.type)) {
        task._done = true;
    }
    // Async fire-and-forget save
    saveTasks().catch((e) => console.error("[task-store] save error:", e));
}

export function getVideoTasks(): VideoTask[] {
    return [...memStore.values()]
        .filter((t) => t.media_type === "video")
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) as VideoTask[];
}

export function getImageTasks(): ImageTask[] {
    return [...memStore.values()]
        .filter((t) => t.media_type === "image")
        .map((t) => {
            const imageTask = t as ImageTask;
            return {
                ...imageTask,
                result_urls: imageTask.result_urls?.length
                    ? imageTask.result_urls
                    : buildLocalImageUrls(imageTask.task_id, imageTask.result_paths),
            };
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) as ImageTask[];
}

// Eagerly load persisted tasks once per process. Routes can await initStore()
// to ensure the JSON is hydrated before responding.
if (!g.__taskInitPromise) {
    g.__taskInitPromise = loadTasks()
        .then(() => {
            // Resume polling for any tasks that were in-flight when the process died
            const pending = [...memStore.values()]
                .filter((t) => !t._done && (t.provider_operation || t.poll_url))
                .map((t) => ({ task_id: t.task_id }));
            if (pending.length > 0) {
                resumePendingTasks(pending);
            }
        })
        .catch((e) => console.error("[task-store] load error:", e));
}
export function initStore(): Promise<void> {
    return g.__taskInitPromise!;
}
