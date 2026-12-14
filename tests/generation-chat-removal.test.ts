import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";

test("deleting one or all generation chats persists without deleting media or exposing old turns", async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "chat-removal-"));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const origin = "http://localhost:3000";
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = dir;
    process.env.OPEN_HIGGSFIELD_APP_ORIGIN = origin;
    process.env.OPEN_HIGGSFIELD_SETUP_TOKEN = crypto.randomUUID();
    delete process.env.WORKFLOWS_DATABASE_URL;
    delete process.env.DATABASE_URL;
    const auth = await import("../src/lib/admin-auth");
    await auth.initializeAdminSetup();
    const admin = await auth.createAdmin(crypto.randomUUID(), process.env.OPEN_HIGGSFIELD_SETUP_TOKEN);
    const headers = { Cookie: `${auth.COOKIE_NAME}=${admin.token}`, Origin: origin, "Content-Type": "application/json" };
    const { GET, POST } = await import("../src/app/api/generation-chats/route");
    const { generationChatInput } = await import("../src/lib/generation-chat-input");
    const tasks = await import("../src/lib/task-store");
    await tasks.initStore();
    const endpoint = origin + "/api/generation-chats";
    const command = (body: object, cookie = headers.Cookie) => POST(new NextRequest(endpoint, {
        method: "POST", headers: { ...headers, Cookie: cookie }, body: JSON.stringify(body),
    }));
    const read = (query = "") => GET(new NextRequest(endpoint + query, { headers }));
    const first = crypto.randomUUID(), second = crypto.randomUUID();
    for (const id of [first, second]) {
        assert.equal((await command({ action: "create", id })).status, 200);
        tasks.setTask({ task_id: "image-" + id, model_id: "test", media_type: "image", created_at: new Date().toISOString(),
            status: "COMPLETED", events: [], _done: true, result_urls: ["https://example.com/image.png"], reuse_state: { chat_id: id } });
    }
    assert.equal((await command({ action: "delete", id: first }, "")).status, 401);
    assert.equal((await command({ action: "clear" })).status, 400);
    assert.equal((await (await read()).json()).items.length, 2);
    const remove = { action: "delete", id: first };
    assert.equal((await (await command(remove)).json()).deleted, 1);
    assert.equal((await (await command(remove)).json()).deleted, 0);
    assert.equal((await read("?id=" + first)).status, 404);
    assert.equal((await read("?id=" + second)).status, 200);
    assert.equal((await command({ action: "rename", id: first, title: "Reabrir" })).status, 404);
    assert.equal((await command({ action: "create", id: first })).status, 404);
    const form = new FormData();
    form.set("chat_id", first);
    const rejected = await generationChatInput(form, "image", []);
    assert.ok(rejected instanceof Response && rejected.status === 404);
    assert.equal((await (await command({ action: "clear", confirm: true })).json()).deleted, 1);
    assert.deepEqual((await (await read()).json()).items, []);
    assert.deepEqual((await (await read("?legacy=1")).json()).items, []);
    assert.equal(tasks.getImageTasks().length, 2);
    assert.equal((await command({ action: "create", id: crypto.randomUUID() })).status, 200);
    assert.equal((await (await read()).json()).items.length, 1);
});
