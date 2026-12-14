import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { imageCapabilityReply } from "../src/chat/identity";
import { blankDraft, emptyIdea, type PostView } from "../src/social/post";

test("direct image capability questions explain the real action without hijacking creation requests", () => {
    assert.match(imageCapabilityReply("¿Puedes crear imágenes?")!, /Crear posteo/);
    assert.match(imageCapabilityReply("puedes generar una imagen")!, /OpenCreativity/);
    assert.equal(imageCapabilityReply("¿Puedes crear imágenes de mi producto?"), undefined);
});

test("posts isolate profiles, persist AI suggestions, validate versions and require approval", async (t) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "oc-posts-"));
    const origin = "http://localhost:3000";
    process.env.OPEN_HIGGSFIELD_STORAGE_DIR = directory;
    process.env.OPEN_HIGGSFIELD_APP_ORIGIN = origin;
    process.env.OPEN_HIGGSFIELD_SETUP_TOKEN = crypto.randomUUID();
    process.env.OPENROUTER_API_KEY = "test-only";
    delete process.env.WORKFLOWS_DATABASE_URL;
    delete process.env.DATABASE_URL;
    const original = globalThis.fetch;
    t.after(async () => {
        globalThis.fetch = original;
        await fs.rm(directory, { force: true, recursive: true });
    });
    const auth = await import("../src/lib/admin-auth");
    await auth.initializeAdminSetup();
    const admin = await auth.createAdmin(crypto.randomUUID(), process.env.OPEN_HIGGSFIELD_SETUP_TOKEN);
    const headers = {
        Cookie: auth.COOKIE_NAME + "=" + admin.token,
        Origin: origin,
        "Content-Type": "application/json",
    };
    const { GET, POST } = await import("../src/app/api/posts/route");
    const { workflowStore } = await import("../src/workflows/store");
    const { parsePostReply } = await import("../src/social/post-assistant");
    const companyId = crypto.randomUUID(),
        other = crypto.randomUUID(),
        id = crypto.randomUUID();
    const brandId = crypto.randomUUID();
    await workflowStore().transaction((docs) => {
        for (const folder of [companyId, other])
            docs.set("company:" + folder, {
                id: folder,
                name: folder === companyId ? "Empresa Uno" : "Empresa Dos",
                createdAt: 0,
                updatedAt: 0,
            });
        docs.set("brand:" + brandId, {
            id: brandId,
            name: "Marca A",
            primaryColor: "#000000",
            secondaryColor: "#ffffff",
            accentColor: "#10ccf2",
            headingFont: "Manrope",
            bodyFont: "Manrope",
            voice: "Cercana",
            visualRules: "Minimalista",
            createdAt: 1,
            updatedAt: 1,
        });
    });
    const url = origin + "/api/posts";
    const command = (revision: number, action: string, fields: object = {}) =>
        POST(
            new NextRequest(url, {
                method: "POST",
                headers,
                body: JSON.stringify({ id, revision, action, ...fields }),
            }),
        );
    const read = (query: string) => GET(new NextRequest(url + "?" + query, { headers })).then((r) => r.json());
    const result = async (response: Response): Promise<PostView> => {
        const data = await response.json();
        assert.equal(response.status, 200, JSON.stringify(data));
        return data.post;
    };
    assert.equal((await GET(new NextRequest(url))).status, 401);
    assert.throws(() => parsePostReply('{"message":"mal","ideas":[{}]}'));
    const draft = {
        ...blankDraft("openrouter:text:env%3Aopenrouter:demo"),
        companyId,
        brandId,
        name: "Diseño",
        brief: "Haz un posteo",
    };
    draft.profile.audience = "Restaurantes";
    const p = await result(await command(0, "save", { draft, remember: true }));
    assert.equal(p.revision, 1);
    assert.equal((await read("profile=1&company=" + companyId + "&brand=" + brandId)).profile.audience, "Restaurantes");
    assert.equal((await read("profile=1&company=" + other + "&brand=" + brandId)).profile, undefined);
    assert.equal((await command(1, "save", { draft: { ...draft, companyId: other } })).status, 400);
    assert.equal((await command(1, "approve")).status, 400);
    assert.equal((await command(1, "generate")).status, 400);
    assert.equal((await command(0, "save", { draft })).status, 409);
    let calls = 0,
        prompt = "";
    const ideas = ["Problema", "Beneficio", "Oferta"].map((angle) => ({
        ...emptyIdea,
        angle,
        headline: "Tu menú",
        visual: "Plato de comida",
        captions: { Instagram: "Conoce el menú", Facebook: "Tu nuevo menú", LinkedIn: "Para restaurantes" },
    }));
    globalThis.fetch = async (input, options) => {
        calls++;
        assert.match(String(input), /chat\/completions/);
        prompt = String(options?.body);
        const content = JSON.stringify({ message: "Elige un enfoque", ideas });
        const frame = "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\ndata: [DONE]";
        const bytes = new TextEncoder().encode(frame);
        return new Response(
            new ReadableStream({
                start(controller) {
                    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
                    controller.close();
                },
            }),
        );
    };
    const suggested = await result(await command(1, "suggest", { request: "Haz un posteo" }));
    assert.equal(suggested.draft.ideas.length, 3);
    assert.equal(suggested.messages.length, 2);
    assert.equal(suggested.draft.brief, "");
    assert.match(prompt, /Restaurantes/);
    assert.match(prompt, /Marca A/);
    assert.doesNotMatch(prompt, /Empresa Dos/);
    assert.equal(calls, 1);
    const designed = await result(
        await command(suggested.revision, "save", { draft: { ...suggested.draft, template: true, selected: 1 } }),
    );
    assert.equal(designed.status, "review");
    const approved = await result(await command(designed.revision, "approve"));
    assert.equal((await read("id=" + id)).post.status, "approved");
    const changed = await result(
        await command(approved.revision, "save", { draft: { ...approved.draft, selected: 2 } }),
    );
    assert.equal(changed.status, "review");
    const restored = await result(await command(changed.revision, "restore", { target: approved.revision }));
    assert.equal(restored.draft.selected, 1);
    assert.equal(restored.status, "review");
    assert.equal(restored.messages.length, 2);
    assert.equal(calls, 1);
});
