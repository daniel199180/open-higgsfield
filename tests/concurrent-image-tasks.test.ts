import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { ImageTask } from "../src/types";

test("concurrent image completions persist every result in its original chat", async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "hig-images-"));
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = directory;
    delete process.env.DATABASE_URL;
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const { initStore, setTask, saveTasks } = await import("../src/lib/task-store");
    await initStore();

    const prompts = ["Montaña", "Lago", "Playa"];
    const writes = prompts.map((prompt, index) => {
        setTask({
            task_id: String(index), media_type: "image", model_id: "test", prompt,
            created_at: new Date().toISOString(), status: "COMPLETED", _done: true,
            reuse_state: { chat_id: "chat-" + index }, events: [], result_paths: [index + ".png"],
        });
        return saveTasks();
    });
    await Promise.all(writes);

    const file = await fs.readFile(path.join(directory, "tasks_history.json"), "utf8");
    const saved = JSON.parse(file) as ImageTask[];
    assert.equal(saved.length, prompts.length);
    for (const [index, prompt] of prompts.entries()) {
        const task = saved.find(item => item.prompt === prompt);
        assert.equal(task?.reuse_state?.chat_id, "chat-" + index);
        assert.deepEqual(task?.result_paths, [index + ".png"]);
    }
});
