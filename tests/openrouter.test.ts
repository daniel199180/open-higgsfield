import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { OpenRouterBudgetError, OpenRouterInputError, openRouterFailure } from "../src/providers/openrouter-errors";
import { publicErrorMessage } from "../src/lib/public-error";
import type { ProviderGenerationRequest } from "../src/providers/types";
import sharp from "sharp";
import { createTranslator } from "use-intl/core";
import { generationErrorText } from "../src/lib/generation-error-text";
import messages from "../src/messages/es.json";

test("OpenRouter errors expose only closed codes, never upstream secrets", () => {
    const cases: [number, string][] = [
        [400, "PARAMETERS"], [401, "AUTH"], [402, "CREDITS"], [403, "FORBIDDEN"],
        [404, "MODEL_UNAVAILABLE"], [408, "TIMEOUT"], [422, "PARAMETERS"],
        [429, "RATE_LIMIT"], [500, "PROVIDER_UNAVAILABLE"], [502, "PROVIDER_UNAVAILABLE"], [504, "TIMEOUT"],
    ];
    for (const [status, suffix] of cases) {
        const diagnostic = openRouterFailure(status, { error: { code: status, message: "secret-api-key prompt private", metadata: { raw: "secret" } } });
        assert.equal(diagnostic.code, `ERR_OPENROUTER_${suffix}`);
        assert.equal(publicErrorMessage(new Error(diagnostic.code)), diagnostic.code);
        assert.equal(JSON.stringify(diagnostic).includes("secret"), false);
    }
    assert.equal(openRouterFailure(200, { error: { code: 402 } }).code, "ERR_OPENROUTER_CREDITS");
    assert.equal(openRouterFailure(404, { error: { message: "No endpoints found matching your data policy" } }).code, "ERR_OPENROUTER_PRIVACY");
});

test("OpenRouter separates account reservations from key and workspace limits without leaking metadata", () => {
    const translate = createTranslator({ locale: "es", messages, namespace: "errors" });
    const cases: [number, string, string, string, RegExp][] = [
        [402, "openrouter_credits", "weight_exceeds_budget", "REQUEST_BUDGET", /saldo positivo/],
        [402, "openrouter_credits", "", "AVAILABLE_CREDITS", /créditos disponibles/],
        [402, "openrouter_in_flight_budget", "in_flight_budget_exhausted", "IN_FLIGHT", /reservado/],
        [402, "openrouter_key_limit", "", "KEY_LIMIT", /esta clave/],
        [403, "openrouter_key_limit", "", "KEY_LIMIT", /esta clave/],
        [403, "openrouter_workspace_budget", "", "WORKSPACE_BUDGET", /espacio de trabajo/],
        [403, "openrouter_guardrail_budget", "", "GUARDRAIL_BUDGET", /Guardrails/],
        [402, "secret", "secret", "CREDITS", /sin indicar la causa/],
    ];
    for (const [status, limit_source, reason, suffix, expected] of cases) {
        const result = openRouterFailure(status, { error: { metadata: { limit_source, reason, remedy_hint: "secret" } } });
        assert.equal(result.code, "ERR_OPENROUTER_" + suffix);
        assert.equal(result.budget?.status, status);
        assert.match(generationErrorText({ error: result.code }, translate)!, expected);
        assert.doesNotMatch(JSON.stringify(result), /secret/);
    }
    assert.equal(openRouterFailure(403, {}).budget, undefined);
    assert.equal(openRouterFailure(429, { error: { metadata: { limit_source: "openrouter_key_limit" } } }).budget, undefined);
});

test("generator and editor display the field, reference limit and searchable ID in Spanish", () => {
    const t = createTranslator({ locale: "es", messages, namespace: "errors" });
    assert.match(generationErrorText({ error: "ERR_OPENROUTER_INVALID_OPTION", field: "quality" }, t)!, /quality/);
    assert.match(generationErrorText({ error: "ERR_OPENROUTER_REFERENCE_LIMIT", limit: 14 }, t)!, /14/);
    assert.match(generationErrorText({ error: "ERR_OPENROUTER_PARAMETERS", reference: "HIG-123" }, t)!, /Hig ID HIG-123/);
    assert.equal(generationErrorText({ error: "Existing error" }, t), "Existing error");
});

test("OpenRouter adapter: request contract, responses, safe failures and no retries", async (t) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "higgsfield-openrouter-test-"));
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = directory;
    t.after(async () => { await fs.rm(directory, { recursive: true, force: true }); });
    const { upsertProviderConnection } = await import("../src/lib/connection-store");
    const { OpenRouterProvider } = await import("../src/providers/openrouter");
    const connection = await upsertProviderConnection({ provider: "openrouter", name: "test", credentials: { apiKey: "dummy-test-key" } });
    const provider = new OpenRouterProvider();
    const request = {
        mediaType: "image", modelId: "test", providerModelId: "black-forest-labs/flux.2-pro",
        connectionId: connection.id, capabilities: {},
        params: { model_id: "test", prompt: "A ceramic mug", aspect_ratio: "1:1", field_values: {} }, media: {},
    } as ProviderGenerationRequest;
    await t.test("sends native images payload and decodes output", async (t) => {
        const mock = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
            assert.equal(url.href, "https://openrouter.ai/api/v1/images");
            assert.equal(options.redirect, "error");
            assert.deepEqual(JSON.parse(options.body as string), { model: request.providerModelId, prompt: "A ceramic mug", aspect_ratio: "1:1", n: 1 });
            return Response.json({ data: [{ b64_json: Buffer.from("test-image").toString("base64"), media_type: "image/webp" }], usage: { prompt_tokens: 15, completion_tokens: 1290, total_tokens: 1305, cost: 0.039 } });
        });
        const result = await provider.submit(request);
        assert.equal(result.status, "COMPLETED");
        assert.deepEqual(result.usage, { inputTokens: 15, outputTokens: 1290, totalTokens: 1305, costUsd: 0.039 });
        if (result.status === "COMPLETED") assert.equal(Buffer.from(result.assets[0].data!).toString(), "test-image");
        assert.equal(mock.mock.callCount(), 1);
    });
    await t.test("generator sends the displayed GPT quality, including an untouched default", async (t) => {
        const { withImageQuality } = await import("../src/models/capabilities/image-helpers");
        const model = { ...request.capabilities, provider_model_id: "openai/gpt-image-2.6-sunburst", has_edit_variant: false,
            custom_fields: [{ id: "quality", label: "Quality", type: "select" as const, default: "auto", options: ["auto", "high", "max"] }] };
        const sent: string[] = [];
        t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
            sent.push(JSON.parse(String(options.body)).quality);
            return Response.json({ data: [{ b64_json: "dGVzdA==" }] });
        });
        for (const fields of [{}, { quality: "high" }, { quality: "max" }]) {
            await provider.submit({ ...request, providerModelId: model.provider_model_id,
                params: { ...request.params, field_values: withImageQuality(model, fields) } });
        }
        assert.deepEqual(sent, ["auto", "high", "max"]);
    });
    await t.test("invalid image options and excess references stop before sending", async (t) => {
        const mock = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected request"); });
        const caps = { ...request.capabilities, custom_fields: [
            { id: "quality", label: "Quality", type: "select" as const, options: ["auto", "high"] },
            { id: "n", label: "Images", type: "number" as const, minimum: 1, maximum: 1 },
        ], media_slots: [{ id: "input_references", label: "References", kind: "image" as const, maxItems: 1 }] };
        for (const field_values of [{ quality: "unknown" }, { n: 2 }]) {
            await assert.rejects(provider.submit({ ...request, capabilities: caps, params: { ...request.params, field_values } }),
                (e: unknown) => e instanceof OpenRouterInputError && e.rejectedLocally && e.body.field === Object.keys(field_values)[0]);
        }
        await assert.rejects(provider.submit({ ...request, capabilities: caps, media: { images: { source: "first", logo: "second" } } }),
            (e: unknown) => e instanceof OpenRouterInputError && e.body.limit === 1 && e.rejectedLocally);
        assert.equal(mock.mock.callCount(), 0);
    });
    await t.test("preserves safe upstream evidence and gives an opaque failure a local reference", async (t) => {
        const id = "gen-img-1796917686-X2PlujdyOhEPKqNM5cDK";
        const raw = JSON.stringify({ error: { param: "input_references[1].image_url.url", message: "private prompt" } });
        const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ id, error: { metadata: { raw } } }, { status: 400 }));
        const logs: unknown[][] = [];
        t.mock.method(console, "warn", (...args: unknown[]) => { logs.push(args); });
        await assert.rejects(provider.submit(request), (e: unknown) => e instanceof OpenRouterInputError &&
            e.body.reference === id && e.body.field === "input_references" && e.body.error === "ERR_OPENROUTER_FIELD_REJECTED");
        mock.mock.mockImplementation(async () => Response.json({ id: "private prompt", error: { param: "private prompt" } }, { status: 400 }));
        await assert.rejects(provider.submit(request), (e: unknown) => e instanceof OpenRouterInputError &&
            e.body.error === "ERR_OPENROUTER_PARAMETERS" && !e.body.field && /^HIG-/.test(e.body.reference ?? "") && JSON.stringify(logs).includes(e.body.reference!));
        assert.equal(mock.mock.callCount(), 2);
        assert.equal(JSON.stringify(logs).includes("private prompt"), false);
        assert.equal(openRouterFailure(400, { error: { code: "invalid_image_format" } }).field, "input_references");
        assert.equal(openRouterFailure(400, { error: { metadata: { raw: { param: "image[0]" } } } }).field, "input_references");
        assert.equal(openRouterFailure(422, { error: { metadata: { raw: { error: { code: "content_policy_violation" } } } } }).code, "ERR_OPENROUTER_CONTENT_REJECTED");
    });
    await t.test("passes GPT Image 2.6 controls through the unified image API", async (t) => {
        const mock = t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
            const payload = JSON.parse(options.body as string);
            assert.equal(payload.model, "openai/gpt-image-2.6-sunburst");
            assert.equal(payload.complexity, "high");
            assert.equal(payload.output_format, "png");
            assert.equal(payload.background, "opaque");
            assert.equal(payload.output_compression, 80);
            assert.equal(payload.frame_count, 8);
            assert.equal(payload.frame_duration_ms, 120);
            return Response.json({ data: [{ b64_json: Buffer.from("gpt-image-2.6").toString("base64"), media_type: "image/png" }] });
        });
        const result = await provider.submit({
            ...request,
            providerModelId: "openai/gpt-image-2.6-sunburst",
            params: {
                ...request.params,
                field_values: {
                    complexity: "high", output_format: "png", background: "opaque",
                    output_compression: 80, frame_count: 8, frame_duration_ms: 120,
                },
            },
        });
        assert.equal(result.status, "COMPLETED");
        assert.equal(mock.mock.callCount(), 1);
    });
    await t.test("reuses a private image as a reference for a second format without Cloudinary", async (t) => {
        const { imageReferenceForProvider } = await import("../src/lib/image-reference");
        const source = Buffer.from("test-reference-image");
        const reference = await imageReferenceForProvider("openrouter", source);
        assert.equal(reference, `data:image/jpeg;base64,${source.toString("base64")}`);
        const mock = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
            assert.equal(url.href, "https://openrouter.ai/api/v1/images");
            const payload = JSON.parse(options.body as string);
            assert.equal(payload.aspect_ratio, "9:16");
            assert.deepEqual(payload.input_references, [{ type: "image_url", image_url: { url: reference } }]);
            return Response.json({ data: [{ b64_json: Buffer.from("second-format").toString("base64") }] });
        });
        const result = await provider.submit({
            ...request,
            params: { ...request.params, aspect_ratio: "9:16" },
            media: { images: { input_references: reference } },
        });
        assert.equal(result.status, "COMPLETED");
        assert.equal(mock.mock.callCount(), 1);
    });
    await t.test("image editing sends the original, painted guide and optional reference to OpenRouter", async (t) => {
        const images = {
            source: "data:image/png;base64,c291cmNl",
            region_guide: "data:image/png;base64,Z3VpZGU=",
            reference: "data:image/png;base64,cmVmZXJlbmNl",
        };
        const mock = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
            assert.equal(url.href, "https://openrouter.ai/api/v1/images");
            const payload = JSON.parse(options.body as string);
            assert.equal(payload.model, "openai/gpt-image-2.5-sunburst");
            assert.equal(payload.aspect_ratio, "2:3");
            assert.equal(payload.quality, "high");
            assert.equal(payload.n, 1);
            assert.equal(payload.mask, undefined);
            assert.deepEqual(payload.input_references.map((item: { image_url: { url: string } }) => item.image_url.url), Object.values(images));
            return Response.json({ data: [{ b64_json: Buffer.from("edited-image").toString("base64"), media_type: "image/png" }] });
        });
        const result = await provider.submit({ ...request, providerModelId: "openai/gpt-image-2.5-sunburst", params: { ...request.params, aspect_ratio: "2:3", field_values: { quality: "high", n: 1 } }, media: { images } });
        assert.equal(result.status, "COMPLETED");
        assert.equal(mock.mock.callCount(), 1);
    });
    await t.test("reads typed and legacy reference inputs without confusing frames or generated audio with references", async t => {
        const { getDynamicCatalog } = await import("../src/providers/catalog");
        const types = ["text", "image", "video", "audio"].map(type => ({ type }));
        t.mock.method(globalThis, "fetch", async () => Response.json({ data: [
            { id: "meta/muse-video-2", input_modalities: types, required_input_modalities: ["text"], supported_frame_images: [] },
            { id: "test/mixed", input_modalities: types, supported_frame_images: ["first_frame", "last_frame"] },
            { id: "test/legacy", architecture: { input_modalities: ["text", "video"] }, generate_audio: true },
            { id: "test/frame", input_modalities: [{ type: "image", supported_inputs: { role: { values: ["first_frame"] } } }],
                required_input_modalities: ["text", "image"] },
            { id: "test/avatar", input_modalities: [{ type: "image" }, { type: "audio" }], required_input_modalities: ["image", "audio"] },
            { id: "test/text", input_modalities: [null, { type: "text" }], generate_audio: true },
            { id: "bytedance/seedance-2.5" },
        ] }));
        const [muse, mixed, legacy, frame, avatar, textOnly, seedance] = await getDynamicCatalog("video", "openrouter");
        const references = ["input_references", "reference_video", "reference_audio"];
        assert.deepEqual(muse.media_slots.map(slot => slot.id), references);
        assert.ok(muse.media_slots.every(slot => slot.type === "reference" && slot.multiple && !slot.required));
        assert.equal(muse.media_slots[0].maxItems, 20);
        assert.deepEqual(mixed.media_slots.map(slot => slot.id), [...references, "start_image", "end_image"]);
        assert.deepEqual(legacy.media_slots.map(slot => slot.id), ["reference_video"]);
        assert.deepEqual(frame.media_slots.map(slot => slot.id), ["start_image"]);
        assert.equal(frame.media_slots[0].required, true);
        assert.equal(avatar.prompt_required, false);
        assert.deepEqual(avatar.media_slots.filter(slot => slot.required).map(slot => slot.kind), ["image", "audio"]);
        assert.deepEqual(textOnly.media_slots, []);
        assert.deepEqual(seedance.media_slots.map(slot => slot.id), references);
    });
    for (const model of ["meta/muse-video-2", "alibaba/happywan", "alibaba/happywan-prime", "bytedance/seedance-2.5"]) await t.test(`sends image, video and audio references for ${model}`, async (t) => {
        const mock = t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
            const payload = JSON.parse(options.body as string);
            assert.equal(payload.model, model);
            assert.equal(payload.frame_images, undefined);
            assert.equal(payload.task, model.startsWith("alibaba/happywan") ? "generate" : undefined);
            assert.equal(payload.generate_audio, model === "meta/muse-video-2" ? undefined : true);
            assert.deepEqual(payload.input_references, [
                { type: "image_url", image_url: { url: "https://cdn.example/style.png" } },
                { type: "image_url", image_url: { url: "https://cdn.example/character.png" } },
                { type: "video_url", video_url: { url: "https://cdn.example/motion.mp4" } },
                { type: "audio_url", audio_url: { url: "https://cdn.example/voice.wav" } },
            ]);
            return Response.json({ id: "video-job", status: "pending", polling_url: "/api/v1/videos/video-job" }, { status: 202 });
        });
        const result = await provider.submit({
            ...request,
            mediaType: "video",
            providerModelId: model,
            params: { ...request.params, duration: "5", field_values: { generate_audio: true } },
            media: {
                reference_images: ["https://cdn.example/style.png", "https://cdn.example/character.png"],
                reference_videos: ["https://cdn.example/motion.mp4"],
                reference_audios: ["https://cdn.example/voice.wav"],
            },
        });
        assert.equal(result.status, "CREATED");
        assert.equal(mock.mock.callCount(), 1);
    });
    await t.test("requests PNG transparency and rejects a visually opaque result", async (t) => {
        const transparent = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
        const opaque = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer();
        const mock = t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
            const payload = JSON.parse(options.body as string);
            assert.equal(payload.background, "transparent");
            assert.equal(payload.output_format, "png");
            assert.equal(payload.input_references[0].image_url.url, "data:image/png;base64,cG5n");
            return Response.json({ data: [{ b64_json: transparent.toString("base64"), media_type: "image/png" }] });
        });
        const editRequest = { ...request, media: { images: { input_references: "data:image/png;base64,cG5n" } }, params: { ...request.params, field_values: { background: "transparent", output_format: "png" } } };
        const result = await provider.submit(editRequest);
        assert.equal(result.status, "COMPLETED");
        mock.mock.mockImplementation(async () => Response.json({ data: [{ b64_json: opaque.toString("base64"), media_type: "image/png" }] }));
        await assert.rejects(provider.submit(editRequest), /ERR_OPENROUTER_IMAGE_NOT_TRANSPARENT/);
    });
    for (const status of [400, 402, 429, 502]) await t.test(`HTTP ${status} gives a safe error without retries`, async (t) => {
        const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: status, message: "dummy-test-key secret prompt" } }, { status }));
        const logs: unknown[][] = [];
        t.mock.method(console, "warn", (...args: unknown[]) => { logs.push(args); });
        await assert.rejects(provider.submit(request), new RegExp(openRouterFailure(status, {}).code));
        assert.equal(mock.mock.callCount(), 1);
        assert.equal(JSON.stringify(logs).includes("dummy-test-key"), false);
        assert.equal(JSON.stringify(logs).includes("secret prompt"), false);
    });
    await t.test("HappyWan 1080p preserves the budget rejection and never retries a billable video", async (t) => {
        const video = { ...request, mediaType: "video" as const, providerModelId: "alibaba/happywan",
            params: { ...request.params, duration: "7", resolution: "1080p", aspect_ratio: "9:16" },
            media: { reference_videos: ["https://cdn.example/ref.mp4"] } };
        const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: 402,
            metadata: { limit_source: "openrouter_in_flight_budget", remedy_hint: "secret" } } },
            { status: 402, headers: { "Retry-After": "23" } }));
        t.mock.method(console, "warn", () => {});
        const translate = createTranslator({ locale: "es", messages, namespace: "errors" });
        await assert.rejects(provider.submit(video), (error: unknown) => {
            assert.ok(error instanceof OpenRouterBudgetError);
            assert.equal(error.status, 402);
            assert.match(generationErrorText(error.body, translate)!, /23 s/);
            assert.doesNotMatch(JSON.stringify(error.body), /secret/);
            return true;
        });
        assert.equal(mock.mock.callCount(), 1);
        mock.mock.mockImplementation(async () => Response.json({ error: { code: 402,
            metadata: { limit_source: "openrouter_credits", reason: "weight_exceeds_budget" } } }));
        await assert.rejects(provider.submit(video), (error: unknown) => error instanceof OpenRouterBudgetError &&
            error.status === 402 && error.body.error === "ERR_OPENROUTER_REQUEST_BUDGET" && !error.body.retryAfter);
        assert.equal(mock.mock.callCount(), 2);
    });
    await t.test("handles embedded errors, malformed success and network timeout", async (t) => {
        const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: 402 } }));
        t.mock.method(console, "warn", () => {});
        await assert.rejects(provider.submit(request), /ERR_OPENROUTER_CREDITS/);
        mock.mock.mockImplementation(async () => new Response("not JSON"));
        await assert.rejects(provider.submit(request), /ERR_OPENROUTER_INVALID_RESPONSE/);
        mock.mock.mockImplementation(async () => Response.json({ data: {} }));
        await assert.rejects(provider.submit(request), /ERR_OPENROUTER_INVALID_RESPONSE/);
        mock.mock.mockImplementation(async () => Response.json({ data: [] }));
        await assert.rejects(provider.submit(request), /ERR_NO_IMAGE_GENERATED/);
        mock.mock.mockImplementation(async () => { throw new DOMException("private upstream detail", "TimeoutError"); });
        await assert.rejects(provider.submit(request), /ERR_OPENROUTER_TIMEOUT/);
    });
    await t.test("recovers completed video from job content without submitting again", async (t) => {
        const mp4 = Buffer.alloc(32);
        mp4.writeUInt32BE(24, 0);
        mp4.write("ftypisom", 4);
        mp4.write("mdat", 24);
        const mock = t.mock.method(globalThis, "fetch", async (url: URL) => {
            if (url.pathname.endsWith("/content")) return new Response(mp4, { headers: { "Content-Type": "application/octet-stream" } });
            assert.equal(url.pathname, "/api/v1/videos/existing-job");
            return Response.json({ id: "existing-job", status: "completed", unsigned_urls: ["https://expired.example/video.mp4"], usage: { cost: 0.12 } });
        });
        const result = await provider.poll({ mediaType: "video", providerModelId: "alibaba/wan-3.0", operation: { connectionId: connection.id, jobId: "existing-job" } });
        assert.equal(result.status, "COMPLETED");
        if (result.status === "COMPLETED") {
            assert.deepEqual(Buffer.from(result.assets[0].data!), mp4);
            assert.equal(result.assets[0].mimeType, "video/mp4");
        }
        assert.equal(mock.mock.callCount(), 2);
    });
});
