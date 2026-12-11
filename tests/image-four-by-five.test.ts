import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { FluxAdapter } from "../src/models/adapters/image/flux";
import { IMAGE_CAPABILITIES } from "../src/models/capabilities/image";
import { imageOutputRatios, providerImageAspect } from "../src/models/capabilities/image-helpers";
import type { ImageTask } from "../src/types";

test("4:5 uses exact FLUX dimensions, native enum values or the closest advertised canvas", () => {
    const adapter = new FluxAdapter();
    const [pro, turbo, klein] = adapter.familyModels;
    for (const id of [pro, turbo, klein]) {
        const model = IMAGE_CAPABILITIES[id];
        assert.deepEqual(imageOutputRatios(model).filter(([value]) => value === "4:5"), [["4:5", "4:5"]]);
        assert.equal(providerImageAspect(model, "4:5"), "4:5");
        const payload = adapter.buildPayload(id, { model_id: id, prompt: "Foto", aspect_ratio: "4:5" }, {});
        if (id === klein) assert.equal(payload.aspect_ratio, "social_post_4_5");
        else {
            const dimensions = (id === pro ? payload : payload.image_size) as { width: number; height: number };
            assert.equal(dimensions.width * 5, dimensions.height * 4);
            assert.ok(dimensions.width > 0);
        }
    }
    const other = IMAGE_CAPABILITIES.v1__ai__text_to_image__seedream_v4_5;
    assert.equal(providerImageAspect(other, "4:5"), "3:4");
    assert.deepEqual(imageOutputRatios(other).at(-1), ["4:5", "4:5 (recorte centrado)"]);
    assert.equal(providerImageAspect(other, "16:9"), "16:9");
    assert.equal(providerImageAspect(IMAGE_CAPABILITIES.v1__ai__text_to_image__z_image, "4:5"), "");
});

test("downloads contain a 4:5 image and preserve native 4:5 bytes and other selections", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "higis-format-"));
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = dir;
    try {
        const { attachGeneratedAssets } = await import("../src/lib/generated-assets");
        const png = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: "transparent" } }).png().toBuffer();
        const original = await png(900, 1200);
        const exact = await png(1080, 1350);
        const task: ImageTask = { task_id: "test", created_at: "", media_type: "image", model_id: "test", reuse_state: {output_aspect_ratio:"4:5"} };
        await attachGeneratedAssets(task, [{data:original}, {data:exact}]);
        const cropped = await sharp(await readFile(task.result_paths![0])).metadata();
        assert.deepEqual([cropped.width, cropped.height, cropped.hasAlpha], [900, 1125, true]);
        assert.deepEqual(await readFile(task.result_paths![1]), exact);
        delete task.reuse_state;
        await attachGeneratedAssets(task, [{data:original}]);
        assert.deepEqual(await readFile(task.result_paths![0]), original);
    } finally { await rm(dir, { recursive: true, force: true }); }
});
