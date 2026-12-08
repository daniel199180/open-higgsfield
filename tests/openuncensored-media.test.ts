import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ProviderGenerationRequest } from "../src/providers/types";

test("OpenUncensored media catalog and generation use the documented API", async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openuncensored-media-test-"));
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = dir;
    t.after(async () => { await fs.rm(dir, { recursive: true, force: true }); });
    const { upsertProviderConnection } = await import("../src/lib/connection-store");
    const { getDynamicCatalog } = await import("../src/providers/catalog");
    const { mergeRuntimeCatalog } = await import("../src/lib/runtime-catalog");
    const { IMAGE_CAPABILITIES } = await import("../src/models/capabilities/image");
    const { VIDEO_CAPABILITIES } = await import("../src/models/capabilities/video");
    const { OpenUncensoredProvider } = await import("../src/providers/openuncensored");
    const connection = await upsertProviderConnection({ provider: "openuncensored", name: "test", credentials: { apiKey: "ou-test" } });

    await t.test("discovers and displays image and video catalog entries", async (t) => {
        const fetchMock = t.mock.method(globalThis, "fetch", async (url: URL) => {
            if (url.pathname === "/v1/images/models") return Response.json({ data: [{ id: "image-1", name: "Image", operations: ["generate", "edit"] }] });
            assert.equal(url.pathname, "/v1/videos/models");
            return Response.json({ data: [{ id: "video-1", seconds: [5, 8], default_seconds: 5, resolutions: ["720p"] }] });
        });
        const images = await getDynamicCatalog("image", "openuncensored");
        const videos = await getDynamicCatalog("video", "openuncensored");
        assert.equal(images.length, 1);
        assert.equal(videos.length, 1);
        assert.deepEqual(videos[0].duration, { options: ["5", "8"], default: "5" });
        assert.equal(videos[0].media_slots[0].required, true);
        mergeRuntimeCatalog([...images, ...videos]);
        assert.ok(IMAGE_CAPABILITIES[images[0].id]);
        assert.ok(VIDEO_CAPABILITIES[videos[0].id]);
        await Promise.all([getDynamicCatalog("image", "openuncensored"), getDynamicCatalog("video", "openuncensored")]);
        assert.equal(fetchMock.mock.callCount(), 2, "repeated reads use the cached catalog");
        await upsertProviderConnection({ id: connection.id, provider: "openuncensored", name: "test", credentials: { apiKey: "ou-rotated" } });
        await getDynamicCatalog("image", "openuncensored");
        assert.equal(fetchMock.mock.callCount(), 3, "rotating credentials invalidates the cache");
        await upsertProviderConnection({ id: connection.id, provider: "openuncensored", name: "test", credentials: { apiKey: "ou-test" } });
        mergeRuntimeCatalog([]);
        assert.equal(IMAGE_CAPABILITIES[images[0].id], undefined);
    });

    const provider = new OpenUncensoredProvider();
    const input = { mediaType: "image", modelId: "image", providerModelId: "image-1", connectionId: connection.id, capabilities: {} as ProviderGenerationRequest["capabilities"], params: { model_id: "image", prompt: "A landscape" }, media: {} } as ProviderGenerationRequest;
    await t.test("submits image generation and preserves private edit references", async (t) => {
        t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
            assert.equal(url.pathname, "/v1/images/edits");
            assert.equal(new Headers(init.headers).get("authorization"), "Bearer ou-test");
            assert.deepEqual(JSON.parse(String(init.body)).images, ["data:image/png;base64,YWJj"]);
            return Response.json({ data: [{ b64_json: "YWJj" }] });
        });
        const result = await provider.submit({ ...input, media: { images: { reference_images: "data:image/png;base64,YWJj" } } });
        assert.equal(result.status, "COMPLETED");
    });
    await t.test("submits a video and handles a failed job without retrying submission", async (t) => {
        let calls = 0;
        t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
            calls++;
            if (url.pathname === "/v1/videos") {
                assert.equal(JSON.parse(String(init?.body)).seconds, 5);
                return Response.json({ id: "video-123", status: "queued" });
            }
            return Response.json({ id: "video-123", status: "failed", error: { message: "failed" } });
        });
        const submitted = await provider.submit({ ...input, mediaType: "video", params: { ...input.params, duration: "5" }, media: { images: { start_image: "data:image/png;base64,YWJj" } } });
        assert.equal(submitted.status, "CREATED");
        const result = await provider.poll({ mediaType: "video", providerModelId: "video-1", operation: submitted.operation });
        assert.equal(result.status, "FAILED");
        assert.equal(calls, 2);
    });
});
