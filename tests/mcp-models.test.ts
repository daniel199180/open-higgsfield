import sharp from "sharp";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";

test("MCP discovers active models at call time and keeps legacy servers isolated", async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oc-mcp-"));
    const origin = "https://studio.example.org";
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = dir;
    process.env.OPEN_HIGGSFIELD_APP_ORIGIN = origin;
    process.env.OPEN_HIGGSFIELD_SETUP_TOKEN = randomUUID();
    for (const key of [
        "OPENROUTER_API_KEY",
        "OPENAI_API_KEY",
        "APIMART_API_KEY",
        "HIGGSFIELD_API_KEY",
        "HF_CREDENTIALS",
        "API_MARKET_API_KEY",
        "OPENUNCENSORED_API_KEY",
    ])
        delete process.env[key];
    t.after(async () => {
        await fs.rm(dir, { recursive: true, force: true });
    });
    const auth = await import("../src/lib/admin-auth");
    const { NextRequest } = await import("next/server");
    const admin = await import("../src/app/api/admin/mcp-servers/route");
    const { POST } = await import("../src/app/api/mcp/[serverId]/route");
    const { upsertProviderConnection } = await import("../src/lib/connection-store");
    const { createMcpServer } = await import("../src/lib/mcp-server-store");
    const { stopPolling } = await import("../src/lib/poller");
    await auth.initializeAdminSetup();
    const session = await auth.createAdmin(randomUUID(), process.env.OPEN_HIGGSFIELD_SETUP_TOKEN);
    const create = (values: object) =>
        admin.POST(
            new NextRequest(origin + "/api/admin/mcp-servers", {
                method: "POST",
                headers: { origin, cookie: auth.COOKIE_NAME + "=" + session.token, "Content-Type": "application/json" },
                body: JSON.stringify({ name: "Prueba", ...values }),
            }),
        );
    function client(id: string, token: string) {
        return async (name: string, args: object = {}) => {
            const method = name === "tools/list" ? name : "tools/call";
            const response = await POST(
                new NextRequest(origin + "/api/mcp/" + id, {
                    method: "POST",
                    headers: { Authorization: "Bearer " + token },
                    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { name, arguments: args } }),
                }),
                { params: Promise.resolve({ serverId: id }) },
            );
            const { result, error } = await response.json();
            if (error) return { error: error.code };
            if (method === "tools/list") return result.tools;
            return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
        };
    }
    const png = await sharp(randomBytes(256 * 256 * 3), { raw: { width: 256, height: 256, channels: 3 } }).png().toBuffer();
    const base64 = png.toString("base64");
    const edits: FormData[] = [];
    const calls: string[] = [];
    const requests: Array<{messages?: Array<{role:string;content:string}>;prompt?:string}> = [];
    t.mock.method(globalThis, "fetch", async (_url: URL, options: RequestInit) => {
        if (String(_url).endsWith("/v1/models")) return Response.json({ data: [{ id: "gpt-image-2.5-sunburst" }] });
        if (options.body instanceof FormData) {
            edits.push(options.body);
            return Response.json({ data: [{ b64_json: base64 }] });
        }
        const payload = JSON.parse(String(options.body));
        requests.push(payload);
        if (payload.messages) return Response.json({choices:[{finish_reason:"stop",message:{content:"Una taza en primer plano"}}]});
        calls.push(new Headers(options.headers).get("authorization") ?? "");
        return Response.json({ request_id: randomUUID(), status: "queued" });
    });
    const add = (name: string, id?: string, enabled = true) =>
        upsertProviderConnection({
            provider: "higgsfield",
            name,
            id,
            enabled,
            credentials: { apiKey: "fixture-" + name },
        });
    const a = await add("A");
    const created = await create({});
    assert.equal(created.status, 201);
    const { server, token } = await created.json();
    assert.equal(server.modelAccess, "all");
    assert.equal(server.connectionId, "all");
    const call = client(server.id, token);
    assert.equal((await client(server.id, "wrong")("list_models")).error, -32001);
    const tools = await call("tools/list");
    assert.ok(tools.some((tool: { name: string }) => tool.name === "list_models"));
    for (const tool of tools.filter((item: { name: string }) => item.name.startsWith("generate_"))) {
        assert.deepEqual(tool.inputSchema.required, ["prompt"]);
        assert.equal(tool.inputSchema.properties.model.enum, undefined);
    }
    const before = await call("list_models", { type: "image" });
    assert.ok(before.total > 1);
    const first = before.models[0];
    const b = await add("B");
    const after = await call("list_models", { type: "image", limit: 1, offset: before.total });
    assert.equal(after.total, before.total * 2);
    assert.equal(after.next_offset, before.total + 1);
    assert.equal(after.models.length, 1);
    const second = after.models[0];
    assert.notEqual(first.id, second.id);
    assert.equal((await call("list_models", { query: first.alias })).total, 2);
    assert.ok((await call("generate_image", { model: first.alias, prompt: "test" })).error);
    assert.equal(calls.length, 0);
    const scoped = await (await create({ connectionId: a.id })).json();
    const onlyA = client(scoped.server.id, scoped.token);
    assert.equal((await onlyA("list_models", { type: "image" })).total, before.total);
    assert.ok((await onlyA("generate_image", { model: second.id, prompt: "test" })).error);
    assert.equal((await create({ connectionId: a.id, imageModelIds: [second.id] })).status, 400);
    const legacy = await createMcpServer({
        name: "Antiguo",
        description: "",
        enabled: true,
        connectionId: a.id,
        imageModelIds: [first.id],
        videoModelIds: [],
    });
    const previous = client(legacy.server.id, legacy.token);
    assert.equal((await previous("list_models")).total, 1);
    assert.ok((await previous("generate_video", { prompt: "test" })).error);
    assert.ok((await previous("generate_image", { model: before.models[1].id, prompt: "test" })).error);
    assert.equal((await create({ id: legacy.server.id, connectionId: a.id })).status, 400);
    assert.equal((await create({ id: legacy.server.id, modelAccess: "all" })).status, 400);
    assert.equal(calls.length, 0);
    const saved = await create({ id: legacy.server.id, connectionId: a.id, modelAccess: "all" });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).token, undefined);
    assert.equal((await previous("list_models", { type: "image" })).total, before.total);
    const image = await call("generate_image", { model: second.id, prompt: "test" });
    assert.ok(image.task_id);
    stopPolling(image.task_id);
    assert.equal(image.model, second.id);
    assert.ok((await onlyA("get_generation", { task_id: image.task_id })).error);
    assert.ok((await onlyA("generate_video", { prompt: "test", duration: 1000 })).error);
    const video = await onlyA("generate_video", { prompt: "test", duration: 8 });
    assert.ok(video.task_id);
    stopPolling(video.task_id);
    assert.ok(video.model.includes(a.id));
    assert.match(video.model, /kling-video/);
    assert.deepEqual(calls, ["Key fixture-B", "Key fixture-A"]);
    await add("B", b.id, false);
    assert.equal((await call("list_models", { type: "image" })).total, before.total);
    assert.ok((await call("generate_image", { model: second.id, prompt: "test" })).error);
    assert.equal(calls.length, 2);

    assert.ok((await call("improve_prompt",{prompt:"Una taza"})).error);
    assert.ok((await call("generate_image",{model:first.id,prompt:"Una taza",improve_prompt:true})).error);
    assert.equal(calls.length,2);
    const text = await upsertProviderConnection({provider:"openrouter",name:"Texto",enabled:true,credentials:{apiKey:"fixture-only"}});
    const enabled = await (await create({connectionId:a.id,promptModelId:`openrouter:text:${text.id}:test-model`})).json();
    const assisted = client(enabled.server.id,enabled.token);
    const suggestion = await assisted("improve_prompt",{prompt:"Una taza"});
    assert.equal(suggestion.original,"Una taza");
    assert.equal(suggestion.prompt,"Una taza en primer plano");
    const brand = await assisted("create_design_system",{name:"Privada",primary_color:"#ff1234",secondary_color:"#ffffff",accent_color:"#123456",visual_rules:"Regla privada"});
    assert.ok(brand.design_system_id);
    const generated = await assisted("generate_image",{model:first.id,prompt:"Una taza",improve_prompt:true,design_system_id:brand.design_system_id,negative_prompt:"Excluir privado"});
    assert.ok(generated.task_id,generated.error);
    stopPolling(generated.task_id);
    const messages = requests.at(-2)?.messages;
    assert.equal(messages?.length,2);
    assert.deepEqual(messages?.[1],{role:"user",content:"Una taza"});
    assert.doesNotMatch(JSON.stringify(messages),/privad|ff1234|ortograf/i);
    assert.match(requests.at(-1)?.prompt ?? "",/^Una taza en primer plano[\s\S]*Regla privada/);

    assert.ok(tools.some((tool: { name: string }) => tool.name === "upload_image"));
    assert.ok((await call("upload_image", { base64: "abc!" })).error);
    assert.ok((await call("upload_image", { base64: Buffer.from("<svg/>").toString("base64") })).error);
    assert.equal((await call("generate_image", { prompt: base64 })).error, -32602);
    const uploaded = await call("upload_image", { base64 });
    assert.ok(uploaded.image_id, uploaded.error);
    assert.deepEqual(await call("upload_image", { base64: "data:image/png;base64," + base64 }), uploaded);
    const ref = { image_id: uploaded.image_id };
    const person = { name: "Sara", description: "Personaje ilustrado", references: [ref] };
    assert.ok((await onlyA("create_character", person)).error);
    assert.ok((await call("create_character", person)).character_id);
    assert.ok((await call("create_design_system", { name: "Logo", primary_color: "#ffaa00", secondary_color: "#111111", accent_color: "#ffffff", logos: [ref] })).design_system_id);
    const frame = { prompt: "Giro", input_image_id: ref.image_id };
    assert.ok((await onlyA("generate_video", frame)).error);
    assert.ok((await call("generate_video", { ...frame, input_image_url: "https://example.org/test.png" })).error);
    const clip = await call("generate_video", frame);
    assert.ok(clip.task_id, clip.error);
    stopPolling(clip.task_id);
    assert.match(JSON.stringify(requests.at(-1)), /api\/provider-input\//);

    const openai = await upsertProviderConnection({ provider: "openai", name: "Test", enabled: true, credentials: { apiKey: "fixture-only" } });
    const model = `openai:image:${openai.id}:gpt-image-2.5-sunburst`;
    const edit = await call("generate_image", { model, prompt: "Fondo azul", reference_image_ids: [ref.image_id] });
    assert.ok(edit.task_id, edit.error);
    stopPolling(edit.task_id);
    const input = edits[0].get("image[]") as File;
    assert.equal(input.type, "image/png");
    assert.deepEqual(await sharp(Buffer.from(await input.arrayBuffer())).raw().toBuffer(), await sharp(png).raw().toBuffer());
    const { getTask } = await import("../src/lib/task-store");
    assert.deepEqual(getTask(edit.task_id)?.reuse_state?.photoReferences, [{ url: "/api/workflows/assets/" + ref.image_id, automatic: false }]);
    assert.ok(!JSON.stringify(getTask(edit.task_id)?.reuse_state).includes(base64));
});
