import assert from "node:assert/strict";
import test from "node:test";
import { submitVideo } from "../src/lib/submit-video";

test("a lost mobile response triggers a read with the same key, never another POST", async t => {
    const requests: RequestInit[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        requests.push(init);
        if (requests.length === 1) throw new TypeError("Load failed");
        return Response.json({ task_id: "recovered" });
    });
    const result = await submitVideo(new FormData(), () => {});
    assert.equal(result.task_id, "recovered");
    assert.deepEqual(requests.map(r => r.method), ["POST", "GET"]);
    assert.equal(requests[1].body, undefined);
    assert.equal(new Headers(requests[0].headers).get("idempotency-key"), new Headers(requests[1].headers).get("idempotency-key"));
});

test("the video client keeps a provider rejection and handles a proxy size error without resubmitting", async t => {
    const rejected = { error: "ERR_OPENROUTER_PARAMETERS", reference: "HIG-test" };
    const mock = t.mock.method(globalThis, "fetch", async () => Response.json(rejected, { status: 400 }));
    assert.deepEqual(await submitVideo(new FormData(), () => {}), rejected);
    mock.mock.mockImplementation(async () => new Response("too large", { status: 413 }));
    assert.match((await submitVideo(new FormData(), () => {})).error!, /30 MB/);
    assert.equal(mock.mock.callCount(), 2);
});
