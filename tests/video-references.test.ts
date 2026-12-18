import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { referenceDirections, referenceProfile } from "../src/models/video-references";

const profile = (id: string) => referenceProfile({ provider: "openrouter", provider_model_id: id })!;
const muse = profile("meta/muse-video-2");
const wan = profile("alibaba/happywan-prime");

test("video directions keep user attachments ahead of the character and number modalities separately", () => {
    assert.equal(referenceDirections(0, 0, 0, 0, ""), "");
    const directions = referenceDirections(4, 2, 2, 1, "Gira la cámara");
    assert.match(directions, /personaje de @Image3, @Image4/);
    assert.match(directions, /@Image1, @Image2/);
    assert.match(directions, /@Video1, @Video2/);
    assert.match(directions, /@Audio1/);
    assert.doesNotMatch(referenceDirections(1, 1, 1, 0, "Toma solo la luz de @Video1"), /movimiento/);
    assert.equal(referenceProfile({ provider: "apimart", provider_model_id: "meta/muse-video-2" }), undefined);
    assert.equal(profile("alibaba/wan-3.0"), undefined);
    assert.deepEqual(profile("alibaba/happywan"), wan);
});

const binaries = ["ffmpeg", "ffprobe"].every(name => spawnSync(name, ["-version"]).status === 0);
test("Muse normalizes a portrait clip, HappyWan passes compatible MP4 through, both enforce duration", {
    skip: !binaries && "FFmpeg and FFprobe required",
}, async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "video-ref-test-"));
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = dir;
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const { prepareVideoReference } = await import("../src/lib/video-reference");
    const source = path.join(dir, "phone.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=blue:size=360x640:rate=30",
        "-f", "lavfi", "-i", "sine=frequency=300", "-t", "4", "-c:v", "libx264", "-c:a", "aac", source]);
    const original = await fs.readFile(source);
    assert.equal((await prepareVideoReference(original, wan, 0)).data, original);
    const converted = await prepareVideoReference(original, muse, 0);
    assert.equal(converted.seconds, 4);
    const result = path.join(dir, "converted.mp4");
    await fs.writeFile(result, converted.data);
    const { streams } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries",
        "stream=width,height,avg_frame_rate,codec_name", "-of", "json", result], { encoding: "utf8" }));
    assert.deepEqual([streams[0].width, streams[0].height, streams[0].avg_frame_rate, streams[0].codec_name, streams[1].codec_name],
        [720, 1280, "24/1", "h264", "aac"]);
    await assert.rejects(prepareVideoReference(original, muse, 27), /30 s en total/);
    await assert.rejects(prepareVideoReference(original, wan, 42), /45 s en total/);
    await assert.rejects(prepareVideoReference(Buffer.from("not a video"), wan, 0), /MP4/);
});
