import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { NextRequest } from "next/server";

test("private attachment gallery pages contain originals and serve separate compressed thumbnails", async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "attachment-gallery-"));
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
    const { saveAsset, readAsset } = await import("../src/workflows/assets");
    const { GET: getAsset } = await import("../src/app/api/workflows/assets/[id]/route");
    const { GET: list } = await import("../src/app/api/gallery/resources/route");
    const { POST: fromUrl } = await import("../src/app/api/gallery/from-url/route");
    const tasks = await import("../src/lib/task-store");
    await tasks.initStore();
    const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#468ace" } }).png().toBuffer();
    const asset = await saveAsset(png, "image");
    const original = (await readAsset(asset.id)).data;
    const params = { params: Promise.resolve({ id: asset.id }) };
    const url = `${origin}/api/workflows/assets/${asset.id}`;
    const thumbUrl = url + "?preview=thumb";
    assert.equal((await getAsset(new NextRequest(thumbUrl), params)).status, 401);
    const preview = await getAsset(new NextRequest(thumbUrl, { headers }), params);
    assert.equal(preview.headers.get("content-type"), "image/webp");
    assert.equal((await sharp(Buffer.from(await preview.arrayBuffer())).metadata()).width, 192);
    const gallery = await getAsset(new NextRequest(url + "?preview=gallery", { headers }), params);
    const metadata = await sharp(Buffer.from(await gallery.arrayBuffer())).metadata();
    assert.deepEqual([metadata.format, metadata.width, metadata.height], ["webp", 320, 213]);
    const download = await getAsset(new NextRequest(url + "?preview=gallery&download=1", { headers }), params);
    assert.match(download.headers.get("content-disposition") ?? "", /^attachment/);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), original);
    const full = await getAsset(new NextRequest(url, { headers }), params);
    assert.deepEqual(Buffer.from(await full.arrayBuffer()), original);

    const base = { events: [], _done: true, media_type: "image" as const, model_id: "demo", status: "COMPLETED" as const, prompt: "Prueba", created_at: new Date(asset.createdAt + 1000).toISOString(), result_urls: ["one", "two"] };
    tasks.setTask({ ...base, task_id: "main" });
    tasks.setTask({ ...base, task_id: "internal", internal_kind: "layer" });
    tasks.setTask({ ...base, task_id: "snapshot", reuse_state: { editor_internal: true } });
    const page = async (query: string) => (await list(new NextRequest(origin + "/api/gallery/resources?kind=image&" + query, { headers }))).json();
    const second = await page("limit=1&offset=1");
    assert.equal(second.total, 3);
    assert.equal(second.resources.length, 1);
    assert.equal(second.resources[0].url, "/api/download/main?index=1");
    assert.equal((await page("limit=12&q=prUEba")).total, 2);
    assert.equal((await page("")).resources.length, 3);

    const remote = (url: string, cookie = headers.Cookie) => fromUrl(new NextRequest(origin + "/api/gallery/from-url", {
        method: "POST", headers: { ...headers, Cookie: cookie }, body: JSON.stringify({ url }),
    }));
    assert.equal((await remote("https://example.org/file.jpg", "")).status, 401);
    assert.equal((await remote("file:///photo.png")).status, 400);
    assert.equal((await remote("https://127.0.0.1/photo.png")).status, 400);
});
