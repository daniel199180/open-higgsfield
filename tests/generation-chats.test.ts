import assert from "node:assert/strict";
import test from "node:test";
import { chatHistory, taskTurn } from "../src/lib/generation-chats";
import type { AnyTask } from "../src/types";

const first = { id: "A", title: "", createdAt: "2026-01-01T00:00:00Z" };
const second = { ...first, id: "B", title: "Verano", seedTaskId: "legacy" };
function task(id: string, prompt: string, day: number, chat?: string): AnyTask {
    return { task_id: id, prompt, created_at: new Date(Date.UTC(2026, 0, day)).toISOString(), media_type: "image", model_id: "test", reuse_state: { chat_id: chat } };
}

test("keeps repeated turns in order, searches titles and prompts, and seeds only from the chosen generation", () => {
    const tasks = [task("2", "Flores", 4, "A"), task("1", "Flores", 2, "A"), task("3", "Texto agregado", 5, "B"), task("legacy", "Foto original", 1), task("other", "Otra campaña", 1)];
    tasks[2].reuse_state!.original_prompt = "Cambia el cielo";
    const history = chatHistory([first, second], tasks);
    assert.deepEqual(history.summaries.map(c => [c.title, c.count]), [["Verano", 2], ["Flores", 2]]);
    assert.deepEqual(history.groups.get("A")?.map(t => t.id), ["1", "2"]);
    assert.deepEqual(history.groups.get("B")?.map(t => t.id), ["legacy", "3"]);
    for (const term of ["VERANO","foto original","EL CIELO"]) assert.deepEqual(chatHistory([first, second], tasks, term).summaries.map(c => c.id), ["B"]);
    assert.deepEqual([...history.legacy.keys()], ["legacy", "other"]);
});
test("projects available image and video results, removes embedded bytes and skips internal resources", () => {
    const base = task("foto", "a", 1);
    assert.deepEqual(taskTurn({ ...base, result_paths:["file.png"],result_urls:["data:image/png;base64,x","https://example.org/b.png"] })?.results, ["/api/download/foto?index=0","https://example.org/b.png"]);
    assert.deepEqual(taskTurn({ ...base, media_type:"video",video_path:"local.mp4",video_urls:["https://example.org/a.mp4","https://example.org/b.mp4"] })?.results, ["/api/download/foto?inline=1","https://example.org/b.mp4"]);
    assert.equal(taskTurn({ ...base, internal_kind:"layer",media_type:"image" }),undefined);
});
