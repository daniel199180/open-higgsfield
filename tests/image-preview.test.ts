import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { imagePreview } from "../src/lib/image-preview";

test("image previews are small, reused and do not alter the original", async () => {
    const original = await sharp({ create: { width: 1600, height: 800, channels: 3, background: "#ca2424" } }).png().toBuffer();
    let reads = 0;
    const load = async () => { reads++; return original; };
    const [first, second] = await Promise.all([imagePreview("test-preview", load), imagePreview("test-preview", load)]);
    assert.equal(reads, 1);
    assert.deepEqual(first, second);
    const previewMeta = await sharp(first).metadata();
    assert.equal(previewMeta.format, "webp");
    assert.equal(previewMeta.width, 480);
    assert.equal(previewMeta.height, 240);
    const originalMeta = await sharp(original).metadata();
    assert.equal(originalMeta.width, 1600);
});
