import { isLayerTask } from "./image-layer-task";
import type { AnyTask } from "@/types";

export interface PromptHistoryEntry {
    id: string;
    mediaType: "image" | "video";
    prompt: string;
    createdAt: string;
}

// The composer can append brand or format instructions before posting the form.
export function originalGenerationPrompt(submitted: string, original: FormDataEntryValue | null, beforeImprovement?: FormDataEntryValue | null): string {
    // An AI rewrite changes the entire prefix. Keep the original draft for reuse.
    if (typeof beforeImprovement === "string" && beforeImprovement.length <= 20000 && beforeImprovement.trim()) return beforeImprovement.trim();
    if (typeof original !== "string") return submitted;
    const text = original.trim();
    if (!text || submitted === text) return text;
    const suffix = submitted.slice(text.length);
    return submitted.startsWith(text) && /^\s*\r?\n\r?\n/.test(suffix) ? text : submitted;
}

export function promptHistoryPage(tasks: Iterable<AnyTask>, filter: string, query: string, page: number) {
    const entries: PromptHistoryEntry[] = [];
    const search = query.trim().toLocaleLowerCase();
    for (const task of tasks) {
        if (filter && task.media_type !== filter) continue;
        const state = task.reuse_state;
        if (task.media_type === "image" && (isLayerTask(task) || state?.editor_internal || state?.edit_uploaded_source)) continue;
        const prompt = state?.original_prompt ?? state?.edit_instruction ?? task.prompt;
        if (typeof prompt !== "string" || !prompt.trim() || !prompt.toLocaleLowerCase().includes(search)) continue;
        entries.push({ id: task.task_id, mediaType: task.media_type, prompt: prompt.replace(/\r\n?/g, "\n"), createdAt: task.created_at });
    }
    entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const seen = new Set<string>();
    const unique = entries.filter(entry => {
        const key = entry.mediaType + ":" + entry.prompt;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    const pageSize = 25;
    const pages = Math.max(1, Math.ceil(unique.length / pageSize));
    const current = Math.min(page, pages);
    return { entries: unique.slice((current - 1) * pageSize, current * pageSize), page: current, pages };
}
