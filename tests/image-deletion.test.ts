import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { blankEditorSnapshot, type EditorDocument } from "../src/lib/editor-document";
import { imageDetails } from "../src/lib/image-details";
import type { TaskEntry } from "../src/lib/task-store";

test("permanent image deletion and reference lifetime", async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "hig-delete-"));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const origin = "http://localhost:3000";
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = root;
    process.env.OPEN_HIGGSFIELD_APP_ORIGIN = origin;
    process.env.OPEN_HIGGSFIELD_SETUP_TOKEN = crypto.randomUUID();
    delete process.env.WORKFLOWS_DATABASE_URL;
    delete process.env.DATABASE_URL;
    const auth = await import("../src/lib/admin-auth");
    await auth.initializeAdminSetup();
    const admin = await auth.createAdmin(crypto.randomUUID(), process.env.OPEN_HIGGSFIELD_SETUP_TOKEN);
    const headers = { Cookie: `${auth.COOKIE_NAME}=${admin.token}`, Origin: origin };
    const tasks = await import("../src/lib/task-store");
    const { acquireImageSources } = await import("../src/lib/image-activity");
    const { workflowStore } = await import("../src/workflows/store");
    const { DELETE: image } = await import("../src/app/api/image-tasks/[taskId]/route");
    const { DELETE: generic } = await import("../src/app/api/tasks/[taskId]/route");
    const { GET: list } = await import("../src/app/api/image-tasks/route");
    await tasks.initStore();
    const dir = path.join(root, "downloads/images");
    await fs.mkdir(dir, { recursive: true });
    const remove = (id: string, index?: string, route = image, authorized = true) => route(
        new NextRequest(origin + "/api/image-tasks/" + id + (index === undefined ? "" : "?index=" + index),
            { method: "DELETE", headers: authorized ? headers : { Origin: origin } }),
        { params: Promise.resolve({ taskId: id }) });
    const saved = async () => JSON.parse(await fs.readFile(path.join(root, "tasks_history.json"), "utf8")) as TaskEntry[];
    async function create(id: string, n = 1, state: Record<string, unknown> = {}) {
        const paths = Array.from({ length: n }, (_, i) => path.join(dir, id + "_" + i + ".png"));
        for (const file of paths) await fs.writeFile(file, path.basename(file));
        const urls = paths.map((_, i) => `/api/download/${id}?index=${i}`);
        tasks.setTask({ task_id: id, media_type: "image", model_id: "test", status: "COMPLETED",
            created_at: new Date().toISOString(), result_paths: paths, result_urls: urls,
            reuse_state: state, events: [{ type: "completed", result_urls: urls }], _done: true });
        return [...paths];
    }

    await t.test("rejects unauthenticated and malformed requests, keeps indexes and removes the last record", async () => {
        const files = await create("batch", 3);
        assert.equal((await remove("batch", "1", image, false)).status, 401);
        assert.equal((await remove("batch", "-1")).status, 400);
        assert.equal((await remove("batch", "9")).status, 404);
        assert.ok(files.every(file => existsSync(file)));
        assert.equal((await remove("batch", "1")).status, 200);
        assert.deepEqual(files.map(file => existsSync(file)), [true, false, true]);
        assert.equal(tasks.getTask("batch")?.events[0].result_urls?.[1], "");
        assert.deepEqual((await saved())[0].result_paths, [files[0], "", files[2]]);
        assert.equal((await remove("batch", "1")).status, 404);
        const results = await Promise.all([remove("batch", "2"), remove("batch", "0")]);
        assert.deepEqual(results.map(r => r.status), [200, 200]);
        assert.deepEqual(await saved(), []);
        assert.ok(files.every(file => !existsSync(file)));
    });

    await t.test("both routes remove all owned files but never shared paths, uploaded references or unrelated files", async () => {
        const [first, shared] = await create("multi", 2);
        const upload = path.join(root, "uploads", "source.png");
        await fs.mkdir(path.dirname(upload), { recursive: true });
        await fs.writeFile(upload, "source");
        await create("user", 0, { slotLocalUrls: { input: ["/api/uploaded/source.png"] } });
        tasks.getTask("user")!.result_paths = [shared];
        assert.equal((await remove("multi", undefined, generic)).status, 200);
        assert.ok(!existsSync(first) && existsSync(shared));
        assert.ok(!tasks.getTask("multi"));
        assert.equal((await remove("user")).status, 200);
        assert.ok(!existsSync(shared) && existsSync(upload));
        const [original] = await create("expand", 1, { edit_mode: "expand" });
        const expanded = path.join(dir, "expand_0-expanded.png");
        await fs.writeFile(expanded, "final");
        tasks.getTask("expand")!.result_paths = [expanded];
        assert.equal((await remove("expand", "0")).status, 200);
        assert.ok(!existsSync(original) && !existsSync(expanded));
    });

    await t.test("private parent survives once across edits, then disappears with the last consumer", async () => {
        const [sibling, source] = await create("source", 2, { mcpServerId: "server" });
        const links = { edit_parent_task_id: "source", edit_parent_index: 1, edit_root_task_id: "source", edit_root_index: 1 };
        await create("a", 1, links);
        await create("b", 1, links);
        const release = await acquireImageSources(["a"]);
        assert.equal((await remove("source", "1")).status, 409);
        release!();
        assert.equal((await remove("source", "1")).status, 200);
        assert.ok(!existsSync(source) && existsSync(sibling));
        const a = tasks.getTask("a")!;
        const ref = a.reuse_state?.edit_parent_task_id as string;
        assert.notEqual(ref, "source");
        assert.equal(tasks.getTask("b")?.reuse_state?.edit_root_task_id, ref);
        assert.equal(tasks.getTask(ref)?.reuse_state?.mcpServerId, undefined);
        if (a.media_type === "image") assert.equal(imageDetails(a).references[0], `/api/download/${ref}?index=1`);
        const copy = tasks.getTask(ref)!.result_paths![1];
        assert.equal(await fs.readFile(copy, "utf8"), "source_1.png");
        assert.ok((await saved()).find(t => t.task_id === ref)?.reuse_state?.preserved_reference);
        const response = await list(new NextRequest(origin + "/api/image-tasks", { headers }));
        assert.ok(!(await response.json()).some((row: TaskEntry) => row.task_id === ref));
        assert.equal((await remove(ref)).status, 404);
        assert.equal((await remove("a")).status, 200);
        assert.ok(existsSync(copy));
        assert.equal((await remove("b")).status, 200);
        assert.ok(!existsSync(copy) && !tasks.getTask(ref));
    });

    await t.test("rebinds saved editor snapshots, preserves provider folder and does not retain original download URLs", async () => {
        const [file] = await create("doc");
        tasks.getTask("doc")!.provider_id = "openuncensored";
        await workflowStore().transaction(docs => docs.set("editor:one", {
            id: "one", title: "Test", sourceTaskId: "doc", sourceIndex: 0, updatedAt: new Date().toISOString(), revision: 1, schemaVersion: 1,
            history: { cursor: "start", entries: [{ id: "start", parentId: "", createdAt: new Date().toISOString(),
                label: "Start", snapshot: blankEditorSnapshot("doc", 0) }] },
        }));
        assert.equal((await remove("doc")).status, 200);
        const doc = (await workflowStore().read<EditorDocument>("editor:one"))!;
        assert.notEqual(doc.sourceTaskId, "doc");
        assert.equal(doc.history.entries[0].snapshot.taskId, doc.sourceTaskId);
        assert.equal(doc.revision, 2);
        assert.equal(tasks.getTask(doc.sourceTaskId)?.provider_id, "openuncensored");
        assert.ok(!existsSync(file) && !tasks.getTask("doc"));
    });

    await t.test("preflights paths before deletion, refuses symlinks and never acknowledges persistence errors", async () => {
        const [file] = await create("bad");
        const outside = path.join(root, "other.png");
        await fs.writeFile(outside, "other");
        tasks.getTask("bad")!.result_paths!.push(outside);
        assert.equal((await remove("bad")).status, 409);
        const symlink = path.join(dir, "link.png");
        await fs.symlink(outside, symlink);
        tasks.getTask("bad")!.result_paths![1] = symlink;
        assert.equal((await remove("bad")).status, 409);
        assert.ok(existsSync(file) && existsSync(outside));
        await create("retry");
        const history = path.join(root, "tasks_history.json");
        await fs.rename(history, history + ".old");
        await fs.mkdir(history);
        assert.equal((await remove("retry")).status, 500);
        assert.ok(tasks.getTask("retry"));
        await fs.rmdir(history);
        assert.equal((await remove("retry")).status, 200);
        assert.ok(!tasks.getTask("retry"));
    });
});
