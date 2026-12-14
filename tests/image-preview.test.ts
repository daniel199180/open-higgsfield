import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { imagePreview, previewSize } from "../src/lib/image-preview";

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

test("gallery thumbnails are cached independently of larger previews, preserve proportions and never upscale", async () => {
    const load = async () => sharp({ create: { width: 500, height: 1000, channels: 4, background: "#ff000080" } }).png().toBuffer();
    const big = await imagePreview("portrait", load);
    const thumb = await imagePreview("portrait", load, "thumb");
    assert.equal((await sharp(big).metadata()).height, 480);
    const meta = await sharp(thumb).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.hasAlpha, true);
    assert.deepEqual([meta.width, meta.height], [96, 192]);
    assert.equal(await imagePreview("portrait", async () => assert.fail("cache miss"), "thumb"), thumb);
    const small = await imagePreview("tiny", async () => sharp(thumb).resize(24, 48).png().toBuffer(), "thumb");
    assert.equal((await sharp(small).metadata()).height, 48);
});

test("a failed thumbnail can be retried", async () => {
    await assert.rejects(imagePreview("retry", async () => Buffer.from("invalid"), "thumb"));
    const valid = await imagePreview("retry", async () => sharp({ create: { width: 64, height: 64, channels: 3, background: "#abcdef" } }).png().toBuffer(), "thumb");
    assert.equal((await sharp(valid).metadata()).format, "webp");
});

test("explicit downloads always bypass all image preview presets", () => {
    for (const preview of ["thumb", "gallery", "1"]) {
        const params = new URLSearchParams({ preview, index: "2" });
        assert.equal(previewSize(params), preview === "1" ? "preview" : preview);
        params.set("download", "1");
        assert.equal(previewSize(params), undefined);
    }
    assert.equal(previewSize(new URLSearchParams("index=0")), undefined);
});
