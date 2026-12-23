import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import sharp from "sharp";
import type { WorkflowRun } from "../src/workflows/types";

test("Open Uncensored media is listed only inside its virtual folder", async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "media-folder-"));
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
    const headers = { Cookie: `${auth.COOKIE_NAME}=${admin.token}` };
    const tasks = await import("../src/lib/task-store");
    const { workflowStore } = await import("../src/workflows/store");
    const { GET: images } = await import("../src/app/api/image-tasks/route");
    const { GET: videos } = await import("../src/app/api/tasks/route");
    const { GET: resources } = await import("../src/app/api/gallery/resources/route");
    const { GET: picker } = await import("../src/app/api/gallery/images/route");
    const { GET: library } = await import("../src/app/api/library/route");
    const { GET: history } = await import("../src/app/api/generation-chats/route");
    const special = "folder=openuncensored";
    async function read(route: typeof images, query = "") {
        const response = await route(new NextRequest(origin + "/api/?" + query, { headers }));
        assert.equal(response.status, 200);
        return response.json();
    }
    await tasks.initStore();
    const company = crypto.randomUUID();
    const chat = crypto.randomUUID();
    const base = { media_type: "image" as const, model_id: "demo", prompt: "General", company_id: company,
        created_at: "2026-01-01", status: "COMPLETED" as const, _done: true, events: [], result_urls: ["one"] };
    const privateImage = { ...base, task_id: "special", prompt: "Reservada", provider_id: "openuncensored" as const,
        created_at: "2026-01-02", result_urls: ["one", "two"], reuse_state: { chat_id: chat } };
    tasks.setTask(privateImage);
    tasks.setTask({ ...privateImage, task_id: "pending", status: "CREATED", created_at: "2026-01-03", result_urls: [], _done: false });
    tasks.setTask({ ...privateImage, task_id: "layers", internal_kind: "layer" });
    tasks.setTask({ ...privateImage, task_id: "editor", reuse_state: { editor_internal: true } });
    tasks.setTask({ ...base, task_id: "old-video", media_type: "video", model_id: "openuncensored:video:old", video_urls: ["private.mp4"] });
    assert.deepEqual(await read(images, "scope=gallery&limit=24"), { tasks: [], total: 0 });
    assert.deepEqual(await read(videos), []);
    tasks.setTask({ ...base, task_id: "general", reuse_state: { chat_id: chat } });
    tasks.setTask({ ...base, task_id: "video", media_type: "video", video_urls: ["regular.mp4"] });
    await workflowStore().transaction(docs => docs.set("generation-chat:" + chat, { id: chat, title: "", createdAt: "2026-01-01" }));

    await t.test("filters before limits, including unfinished tasks and old model IDs", async () => {
        assert.equal((await images(new NextRequest(origin + "/api/image-tasks?" + special))).status, 401);
        const home = await read(images, "scope=gallery&limit=1");
        assert.equal(home.total, 1);
        assert.equal(home.tasks[0].task_id, "general");
        const folder = await read(images, special + "&scope=gallery&limit=1");
        assert.equal(folder.total, 2);
        assert.equal(folder.tasks[0].task_id, "pending");
        assert.equal((await read(videos, "limit=1")).tasks[0].task_id, "video");
        assert.equal((await read(videos, special))[0].task_id, "old-video");
        assert.equal((await read(images, "taskId=special"))[0].task_id, "special");
        assert.equal((await read(images, "scope=gallery&taskId=special"))[0].task_id, "general");
        assert.equal((await read(images, "editorSource=general")).length, 1);
    });

    await t.test("separates mixed chats, chat titles, legacy results and searches", async () => {
        assert.equal((await read(history, "id=" + chat)).turns.length, 1);
        assert.equal((await read(history, special + "&id=" + chat)).turns.length, 2);
        assert.equal((await read(history, "legacy=1")).items.length, 1);
        assert.equal((await read(history, "q=reservada")).items.length, 0);
        assert.equal((await read(history, special + "&q=reservada")).items[0].count, 2);
        const other = crypto.randomUUID();
        await workflowStore().transaction(docs => docs.set("generation-chat:" + other, {
            id: other, title: "Video separado", seedTaskId: "old-video", createdAt: "2026-01-02",
        }));
        assert.equal((await read(history)).items.length, 1);
        assert.equal((await read(history, special)).items.length, 2);
    });

    await t.test("keeps company ownership and excludes names, links and counts from ordinary folders", async () => {
        const home = await read(library);
        assert.equal(home.counts.all, 2);
        assert.equal(home.counts[company], 2);
        assert.equal(home.counts.openuncensored, 4);
        assert.equal((await read(library, "folder=" + company + "&query=Reservada")).page.total, 0);
        assert.equal((await read(library, special + "&kind=image&query=reservada")).page.total, 3);
        assert.equal((await read(library, special + "&kind=video")).items[0].id, "old-video");
        assert.equal(tasks.getTask("special")?.company_id, company);
        assert.equal((await read(resources, "q=reservada")).total, 0);
        assert.equal((await read(resources, special + "&limit=1&offset=1&kind=image")).resources[0].url, "/api/download/special?index=1");
        assert.equal((await read(picker)).images.length, 1);
        assert.equal((await read(picker, special)).images.length, 2);
    });

    await t.test("covers prior workflow outputs, newly stored media and copies imported from a task", async () => {
        const { persistGeneratedAssets, saveAsset } = await import("../src/workflows/assets");
        const { importGalleryImage } = await import("../src/workflows/gallery-import");
        const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#468ace" } }).png().toBuffer();
        const previous = await saveAsset(png, "image");
        const ordinary = await saveAsset(png, "image");
        const [fresh] = await persistGeneratedAssets([{ data: png }], "image", "openuncensored");
        tasks.setTask({ ...privateImage, result_urls: ["data:image/png;base64," + png.toString("base64")] });
        const copy = await importGalleryImage("task:special:0");
        const run = { id: "mixed", name: "Mixed", createdAt: 1,
            capabilities: { b: { id: "openuncensored:image:test" } },
            nodes: { a: { value: { assetIds: [ordinary.id] } }, b: { value: { assetIds: [previous.id, fresh, previous.id] } } },
        } as unknown as WorkflowRun;
        await workflowStore().transaction(docs => docs.set("run:mixed", run));
        for (const [route, field] of [[picker, "images"], [resources, "resources"]] as const) {
            const home = (await read(route))[field];
            const folder = (await read(route, special))[field];
            assert.ok(home.some(item => item.id === "asset:" + ordinary.id));
            for (const id of [previous.id, fresh, copy.id]) {
                assert.ok(!home.some(item => item.id === "asset:" + id));
                assert.ok(folder.some(item => item.id === "asset:" + id));
            }
        }
        assert.equal((await read(library, "kind=workflow")).page.total, 0);
        const workflows = await read(library, special + "&kind=workflow");
        assert.equal(workflows.page.total, 2);
        assert.match(workflows.items[0].preview, new RegExp(previous.id));
        assert.match(workflows.items[1].preview, new RegExp(fresh));
    });
});
