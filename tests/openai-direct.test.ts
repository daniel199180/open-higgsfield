import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { ImageModelCapability } from "../src/models/capabilities/image";

test("OpenAI direct connection separates chat and images and handles studio requests", async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openai-studio-"));
    const env = { ...process.env };
    const originalFetch = globalThis.fetch;
    t.after(async () => {
        globalThis.fetch = originalFetch;
        process.env = env;
        await fs.rm(dir, { recursive: true, force: true });
    });
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = dir;
    process.env.OPENAI_API_KEY = "sk-example-only";
    for (const key of ["OPENROUTER_API_KEY", "APIMART_API_KEY", "OPENUNCENSORED_API_KEY", "DEEPSEEK_API_KEY"]) delete process.env[key];
    const { listTextModels, streamTextCompletion } = await import("../src/chat/provider");
    const { getDynamicCatalog, findCapability, isRuntimeModel } = await import("../src/providers/catalog");
    const { getConnectionForProvider } = await import("../src/lib/connection-store");
    const { testProviderConnection } = await import("../src/providers/test-connection");
    const { isCarouselModel } = await import("../src/social/carousel-models");
    const { blankDraft, incompatiblePostModel } = await import("../src/social/post");
    const { readPostStream } = await import("../src/social/post-assistant");
    const { OpenAIProvider } = await import("../src/providers/openai");
    const image = "gpt-image-2.6-flare";
    const chat = "gpt-6.2-sol";
    const ids = [chat, "gpt-4.1-mini", image, "gpt-4o-audio-preview", "gpt-realtime", "text-embedding-3-small", "gpt-5-codex", "o3-deep-research", chat];
    globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "https://api.openai.com/v1/models");
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer sk-example-only");
        return Response.json({ data: ids.map(id => ({ id })) });
    };
    const connection = await getConnectionForProvider("openai");
    assert.ok(connection);
    const check = await testProviderConnection(connection);
    assert.match(check.message, /texto \(2\) e imagen \(1\)/);
    const texts = await listTextModels();
    assert.deepEqual(texts.map(model => model.providerModelId), [chat, "gpt-4.1-mini"]);
    const models = await getDynamicCatalog("image", "openai");
    assert.equal(models.length, 1);
    assert.equal(models[0].provider_model_id, image);
    assert.ok(!JSON.stringify([models, texts, check]).includes("sk-example-only"));
    assert.deepEqual(await getDynamicCatalog("video", "openai"), []);
    assert.ok(isRuntimeModel(models[0].id));
    const model = await findCapability("image", models[0].id) as ImageModelCapability;
    assert.ok(isCarouselModel(model));
    assert.ok(model.aspect_ratio && model.aspect_ratio.options?.every(([, ratio]) => /^\d+:\d+$/.test(ratio)));
    for (const ratio of ["1:1", "4:5", "9:16"] as const) {
        assert.equal(incompatiblePostModel(model, { ...blankDraft(), ratio }, true), undefined);
    }
    globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "https://api.openai.com/v1/chat/completions");
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer sk-example-only");
        const body = JSON.parse(String(init?.body));
        assert.equal(body.stream, true);
        assert.equal(body.store, false);
        assert.equal(body.reasoning_effort, body.model === chat ? "high" : undefined);
        assert.equal(body.messages[0].role, "system");
        const delta = { content: JSON.stringify({ message: "Propuesta de prueba", ideas: [] }) };
        return new Response("data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
    };
    for (const text of texts) {
        const result = await streamTextCompletion(text.id, [{ role: "user", content: "Hola" }], { reasoning: true, skillPrompt: "Diseño" });
        assert.equal((await readPostStream(result.response.body!)).message, "Propuesta de prueba");
    }
    await assert.rejects(streamTextCompletion(texts[0].id.replace(chat, image), []), /ERR_TEXT_MODEL_INVALID/);
    globalThis.fetch = async () => new Response("sk-example-only", {status: 401});
    await assert.rejects(streamTextCompletion(texts[0].id, []), {message: "ERR_OPENAI_KEY_REJECTED"});

    const png = await sharp({ create: { width: 32, height: 40, channels: 3, background: "#278" } }).png().toBuffer();
    const jpg = await sharp(png).jpeg().toBuffer();
    const provider = new OpenAIProvider();
    const request = { mediaType: "image" as const, capabilities: model, modelId: model.id, connectionId: connection.id,
        providerModelId: image, params: { model_id: model.id, prompt: "fondo", aspect_ratio: "4:5" }, media: {} };
    const response = () => Response.json({ data: [{ b64_json: png.toString("base64") }] });
    globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "https://api.openai.com/v1/images/generations");
        assert.deepEqual(JSON.parse(String(init?.body)), { model: image, size: "1024x1280", quality: "medium", n: 1, output_format: "png", prompt: "fondo" });
        return response();
    };
    assert.equal((await provider.submit(request)).status, "COMPLETED");
    globalThis.fetch = async (url, init) => {
        assert.equal(String(url), "https://api.openai.com/v1/images/edits");
        const form = init?.body as FormData;
        assert.deepEqual(form.getAll("image[]").map(file => (file as File).type), ["image/jpeg", "image/png"]);
        assert.equal(form.get("size"), "864x1536");
        return response();
    };
    const inputs = ["data:image/jpeg;base64," + jpg.toString("base64"), "data:image/png;base64," + png.toString("base64")];
    const withRefs = { ...request, params: { ...request.params, aspect_ratio: "9:16" }, media: { images: { reference_images: inputs as unknown as string } } };
    assert.equal((await provider.submit(withRefs)).status, "COMPLETED");
    await assert.rejects(provider.submit({ ...request, media: { reference_images: Array(17).fill(inputs[0]) } }), /ERR_OPENAI_INVALID_INPUT/);
    await assert.rejects(provider.submit({ ...request, media: { images: { mask: inputs[1] } } }), /ERR_OPENAI_INVALID_INPUT/);
    await assert.rejects(provider.submit({ ...request, media: { reference_images: ["https://example.com/image.png"] } }), /ERR_OPENAI_INVALID_INPUT/);
    delete process.env.OPENAI_API_KEY;
    assert.deepEqual(await getDynamicCatalog("image", "openai"), []);
    assert.deepEqual(await listTextModels(), []);
});
