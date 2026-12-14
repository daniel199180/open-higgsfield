import type { AnyTask, MediaType } from "@/types";
import { isLayerTask } from "./image-layer-task";

export interface GenerationChat {
    id: string;
    title: string;
    createdAt: string;
    seedTaskId?: string;
    deleted?: true;
}
export interface ChatTurn {
    id: string;
    mediaType: MediaType;
    prompt: string;
    createdAt: string;
    status: string;
    results: string[];
    reference?: string;
}
export interface ChatSummary { id: string; title: string; updatedAt: string; count: number }

export function taskTurn(task: AnyTask): ChatTurn | undefined {
    const state = task.reuse_state;
    if (task.media_type === "image" && (isLayerTask(task) || state?.editor_internal || state?.edit_uploaded_source)) return;
    const value = state?.original_prompt ?? state?.edit_instruction ?? task.prompt;
    const base = "/api/download/" + encodeURIComponent(task.task_id);
    let results: string[];
    if (task.media_type === "video") {
        results = [...(task.video_urls ?? [])];
        if (task.video_path) results[0] = base + "?inline=1";
    } else {
        results = Array.from({ length: Math.max(task.result_paths?.length ?? 0, task.result_urls?.length ?? 0) }, (_, i) =>
            task.result_paths?.[i] || task.result_urls?.[i]?.startsWith("data:") ? base + "?index=" + i : task.result_urls?.[i] ?? "");
    }
    return { id: task.task_id, createdAt: task.created_at, mediaType: task.media_type,
        prompt: typeof value === "string" ? value.replace(/\r\n?/g, "\n") : "",
        status: task.status ?? task.freepik_status ?? "", results: results.map(url => /^(https?:\/\/|\/api\/download\/)/.test(url) ? url : ""),
        reference: typeof state?.chat_reference === "string" ? state.chat_reference : undefined };
}

export function chatHistory(chats: GenerationChat[], tasks: Iterable<AnyTask>, query = "") {
    // Deleted threads keep only a marker so their media never resurfaces as legacy chat history.
    const deleted = new Set(chats.filter(chat => chat.deleted).map(chat => chat.id));
    const groups = new Map(chats.filter(chat => !chat.deleted).map(chat => [chat.id, [] as ChatTurn[]]));
    const legacy = new Map<string, ChatTurn>();
    for (const task of tasks) {
        const chatId = String(task.reuse_state?.chat_id ?? "");
        if (deleted.has(chatId)) continue;
        const turn = taskTurn(task);
        if (!turn) continue;
        const group = groups.get(chatId);
        if (group) group.push(turn);
        else legacy.set(turn.id, turn);
    }
    const term = query.trim().toLocaleLowerCase();
    const summaries: ChatSummary[] = [];
    for (const chat of chats) {
        if (chat.deleted) continue;
        const turns = groups.get(chat.id)!;
        const seed = legacy.get(chat.seedTaskId ?? "");
        if (seed) turns.push(seed);
        turns.sort((a,b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
        const title = chat.title || turns.find(t => t.prompt.trim())?.prompt.trim().replace(/\s+/g, " ").slice(0,80) || "Nuevo chat";
        if (title.toLocaleLowerCase().includes(term) || turns.some(t => t.prompt.toLocaleLowerCase().includes(term))) {
            const lastTurnAt = turns.at(-1)?.createdAt ?? "";
            const lastActivity = lastTurnAt > chat.createdAt ? lastTurnAt : chat.createdAt;
            summaries.push({ id: chat.id, title, count: turns.length, updatedAt: lastActivity });
        }
    }
    summaries.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
    return { summaries, groups, legacy };
}
