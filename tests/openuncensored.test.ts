import assert from "node:assert/strict";
import test from "node:test";
import type { ProviderConnection } from "../src/lib/connection-store";
import { testProviderConnection } from "../src/providers/test-connection";

const connection: ProviderConnection = {
    id: "openuncensored-test",
    provider: "openuncensored",
    name: "OpenUncensored",
    enabled: true,
    isDefault: true,
    config: {},
    credentials: { apiKey: "ou-secret" },
    createdAt: "2026-12-07T00:00:00.000Z",
    updatedAt: "2026-12-07T00:00:00.000Z",
};

test("OpenUncensored connection uses the official available-model catalog", async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = "";
    let requestedHeaders: Headers | undefined;
    globalThis.fetch = async (input, init) => {
        requestedUrl = String(input);
        requestedHeaders = new Headers(init?.headers);
        return Response.json({ data: [{ id: "example/model" }, { id: "example/other" }] });
    };
    try {
        const result = await testProviderConnection(connection);
        assert.equal(requestedUrl, "https://api.openuncensored.com/v1/models?available=true");
        assert.equal(requestedHeaders?.get("authorization"), "Bearer ou-secret");
        assert.equal(requestedHeaders?.get("x-title"), "Open-Higgsfield");
        assert.equal(result.message, "OpenUncensored conectado · 2 modelos disponibles");
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("OpenUncensored connection failures remain provider-specific", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(null, { status: 401 });
    try {
        await assert.rejects(testProviderConnection(connection), /ERR_OPENUNCENSORED_CONNECTION_FAILED: 401/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});
