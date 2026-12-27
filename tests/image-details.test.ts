import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { imageDetails } from "../src/lib/image-details";

const base = {
    task_id: "photo", media_type: "image" as const, model_id: "demo", created_at: "2026-12-25",
    status: "COMPLETED" as const, prompt: "Montaña\n\nReglas de marca", result_urls: ["one"], events: [], _done: true,
};
test("never guesses the original from a composed prompt, and exposes only private reference URLs", () => {
    assert.equal(imageDetails(base).original, null);
    assert.equal(imageDetails({ ...base, reuse_state: { original_prompt: "" } }).original, null);
    const data = imageDetails({ ...base, reuse_state: {
        original_prompt: "Montaña", slotLocalUrls: {
            a: ["https://example.org/path?signature=secret", "/api/uploaded/../other.jpg", "/api/uploaded/photo.png"],
            b: [null, "/api/uploaded/sound.mp3", "/api/uploaded/second.jpg"],
        },
    } });
    assert.deepEqual(data, { original: "Montaña", full: base.prompt, missingReference: false,
        references: ["/api/uploaded/photo.png", "/api/uploaded/second.jpg"] });
    const edit = imageDetails({ ...base, reuse_state: { edit_parent_task_id: "previous", edit_parent_index: 2,
        edit_instruction: "Fondo verde", edit_comments: [{ text: "Más luz" }], edit_has_reference: true } });
    assert.equal(edit.original, "Fondo verde\nMás luz");
    assert.deepEqual(edit.references, ["/api/download/previous?index=2"]);
    assert.ok(edit.missingReference);
    assert.equal(imageDetails({ ...base, reuse_state: { edit_mode: "remove-background", edit_instruction: "Quitar fondo" } }).original, null);
});

test("private photo library includes linked inputs and uploads, with search, paging and provider separation", async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "private-photos-"));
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
    const headers = { Cookie: `${auth.COOKIE_NAME}=${admin.token}`, Origin: origin };
    const tasks = await import("../src/lib/task-store");
    const { GET: details } = await import("../src/app/api/image-tasks/[taskId]/route");
    const { GET: list } = await import("../src/app/api/gallery/resources/route");
    const { POST: upload } = await import("../src/app/api/gallery/images/route");
    const { GET: uploaded } = await import("../src/app/api/uploaded/[filename]/route");
    await tasks.initStore();
    const photo = "/api/uploaded/photo.png";
    tasks.setTask({ ...base, reuse_state: { original_prompt: "Montaña", slotLocalUrls: { input: [photo, photo] } } });
    tasks.setTask({ ...base, task_id: "special", provider_id: "openuncensored", reuse_state: { original_prompt: "Especial", slotLocalUrls: { input: ["/api/uploaded/hidden.png"] } } });
    tasks.setTask({ ...base, task_id: "source", reuse_state: { edit_uploaded_source: true } });
    tasks.setTask({ ...base, task_id: "deleted", result_urls: [""], reuse_state: { edit_uploaded_source: true } });
    const png = await sharp({ create: { width: 450, height: 320, channels: 3, background: "#1496dd" } }).png().toBuffer();
    await fs.mkdir(path.join(dir, "uploads"), { recursive: true });
    for (const name of ["photo.png", "unlinked.png"]) await fs.writeFile(path.join(dir, "uploads", name), png);
    const params = { params: Promise.resolve({ taskId: "photo" }) };
    const file = { params: Promise.resolve({ filename: "photo.png" }) };
    const url = origin + "/api/gallery/resources?kind=image&source=uploads";
    assert.equal((await list(new NextRequest(url))).status, 401);
    assert.equal((await details(new NextRequest(origin), params)).status, 401);
    assert.equal((await uploaded(new NextRequest(origin + photo), file)).status, 401);
    const detail = await details(new NextRequest(origin, { headers }), params);
    assert.equal((await detail.json()).original, "Montaña");
    assert.match(detail.headers.get("cache-control")!, /no-store/);
    const thumb = await uploaded(new NextRequest(origin + photo + "?preview=thumb", { headers }), file);
    assert.equal((await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).width, 192);
    const page = async (query = "") => (await list(new NextRequest(url + query, { headers }))).json();
    assert.equal((await page()).total, 2);
    assert.equal((await page("&q=montaña")).resources[0].url, photo);
    assert.equal((await page("&q=Especial")).total, 0);
    assert.equal((await page("&folder=openuncensored")).total, 1);
    const response = await upload(new NextRequest(origin + "/api/gallery/images", {
        method: "POST", body: new Uint8Array(png), headers: { ...headers, "Content-Type": "image/png" },
    }));
    assert.equal(response.status, 201);
    const after = await page("&limit=1");
    assert.equal(after.total, 2);
    assert.equal(after.resources.length, 1);
    const saved = (await response.json()).image.url;
    assert.equal(after.resources[0].url, saved);
    assert.equal(after.resources[0].uses, 1);
    const { saveUploadedPhoto } = await import("../src/workflows/assets");
    const { saveInputLocally } = await import("../src/lib/upload");
    const { photoHash } = await import("../src/lib/photo-storage");
    assert.equal("/api/workflows/assets/" + (await saveUploadedPhoto(png)).id, saved);
    const again = await Promise.all(Array.from({ length: 4 }, () => saveInputLocally(png, ".png")));
    assert.equal(new Set(again).size, 1);
    const copy = "/api/uploaded/copy.png";
    await fs.writeFile(path.join(dir, "uploads/copy.png"), png);
    tasks.setTask({ ...base, task_id: "second", reuse_state: {
        original_prompt: "Bosque", slotLocalUrls: { input: [copy, again[0]] }, photoReferences: [{ url: copy, automatic: true }],
    } });
    const jpg = await sharp(png).jpeg().toBuffer();
    const converted = await saveInputLocally(jpg, ".jpg");
    tasks.setTask({ ...base, task_id: "third", reuse_state: {
        original_prompt: "Río", slotLocalUrls: { input: [converted] },
        photoReferences: [{ url: converted, automatic: false, originalHash: photoHash(png) }],
    } });
    const auto = await page("&origin=automatic&q=bosque");
    assert.equal(auto.total, 1);
    assert.equal(auto.resources[0].uses, 3);
    assert.equal(auto.resources[0].copies, 5);
    assert.equal((await page("&origin=manual&q=montaña")).resources[0].url, saved);
    assert.equal((await page("&q=río")).total, 1);
    assert.equal((await page("&folder=openuncensored")).resources[0].uses, 1);
    assert.equal((await fs.stat(path.join(dir, "uploads/photo.png"))).ino, (await fs.stat(path.join(dir, "uploads/copy.png"))).ino);
    assert.deepEqual(await fs.readFile(path.join(dir, "uploads/copy.png")), png);
    assert.deepEqual(await fs.readFile(path.join(dir, "uploads", path.basename(converted))), jpg);
    assert.deepEqual((await (await details(new NextRequest(origin, { headers }), params)).json()).references, [photo, photo]);
});
