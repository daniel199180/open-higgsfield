import assert from "node:assert/strict";
import test from "node:test";
import { waitForImageEdit } from "../src/lib/wait-for-image-edit";

test("pending edits wait for the final event, report failures and close the stream", async () => {
    const original = globalThis.EventSource;
    const streams: FakeSource[] = [];
    class FakeSource {
        closed = false;
        onmessage!: (event: { data: string }) => void;
        constructor(url: string) {
            assert.equal(url, "/api/events/task%2F1");
            streams.push(this);
        }
        emit(type: string) { this.onmessage({ data: JSON.stringify({ type, message: "ERR_APIMART_GENERATION_FAILED" }) }); }
        close() { this.closed = true; }
    }
    globalThis.EventSource = FakeSource as unknown as typeof EventSource;
    try {
        const controller = new AbortController();
        const follow = () => waitForImageEdit("task/1", controller.signal);
        const first = follow();
        streams.at(-1)!.emit("status");
        assert.equal(streams.at(-1)!.closed, false);
        streams.at(-1)!.emit("completed");
        await first;
        assert.equal(streams.at(-1)!.closed, true);
        for (const type of ["failed", "error", "timeout"]) {
            const result = follow();
            streams.at(-1)!.emit(type);
            await assert.rejects(result, type === "timeout" ? /confirmar/ : /ERR_APIMART_GENERATION_FAILED/);
            assert.equal(streams.at(-1)!.closed, true);
        }
        const last = follow();
        controller.abort();
        await assert.rejects(last, /confirmar/);
        assert.equal(streams.at(-1)!.closed, true);
    } finally {
        if (original) globalThis.EventSource = original;
        else Reflect.deleteProperty(globalThis, "EventSource");
    }
});
