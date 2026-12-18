import "server-only";
import crypto from "node:crypto";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { atomicJson, readJson, SECURITY_DIR, withSecurityLock } from "./security-store";
import { authorizeRequest, limitRequest, readLimitedBody, securityError } from "./api-security";
import { publicErrorMessage } from "./public-error";

interface Entry { fingerprint: string; at: number; path?: string; status?: number; body?: unknown }
const file = path.join(SECURITY_DIR, "generation-requests.json");
const maxAge = 24 * 60 * 60 * 1000;

/** Look up a lost response without sending a second generation request. */
export async function generationReceipt(req: NextRequest) {
    try {
        const denied = await authorizeRequest(req) || await limitRequest("generation-receipts", 60);
        if (denied) return denied;
        const supplied = req.headers.get("idempotency-key") ?? "";
        if (!/^[a-zA-Z0-9_-]{16,100}$/.test(supplied)) throw new Error("ERR_INVALID_BODY");
        const key = crypto.createHash("sha256").update(supplied).digest("hex");
        const entry = (await readJson<Record<string, Entry>>(file))?.[key];
        const headers = { "Cache-Control": "private, no-store" };
        if (!entry || entry.path !== req.nextUrl.pathname || entry.at < Date.now() - maxAge) {
            return NextResponse.json({ received: false }, { status: 404, headers });
        }
        if (!entry.status) return NextResponse.json({ received: true }, { status: 202, headers });
        return NextResponse.json(entry.body, { status: entry.status, headers });
    } catch (error) { return securityError(error); }
}

export async function generationEndpoint(req: NextRequest, handler: (req: NextRequest) => Promise<NextResponse>) {
    try {
        const denied = await authorizeRequest(req) || await limitRequest("generations", 10);
        if (denied) return denied;
        const bytes = await readLimitedBody(req, 32 * 1024 * 1024);
        const length = req.headers.get("content-length");
        if (length !== null && bytes.byteLength !== Number(length)) {
            return NextResponse.json({ error: "La carga llegó incompleta. Vuelve a adjuntar el archivo. No se solicitó la generación." }, { status: 400 });
        }
        const fingerprint = crypto.createHash("sha256").update(req.nextUrl.pathname).update(bytes).digest("hex");
        const supplied = req.headers.get("idempotency-key");
        if (supplied && !/^[a-zA-Z0-9_-]{16,100}$/.test(supplied)) throw new Error("ERR_INVALID_BODY");
        const key = crypto.createHash("sha256").update(supplied || fingerprint).digest("hex");
        const existing = await withSecurityLock("generation", async () => {
            const entries = await readJson<Record<string, Entry>>(file) ?? {};
            for (const id of Object.keys(entries)) if (entries[id].at < Date.now() - maxAge) delete entries[id];
            if (entries[key]) return entries[key];
            entries[key] = { fingerprint, at: Date.now(), path: req.nextUrl.pathname };
            await atomicJson(file, entries);
            return undefined;
        });
        if (existing) {
            if (existing.fingerprint !== fingerprint || !existing.status) return NextResponse.json({ error: "Esta solicitud ya está en curso o su resultado es incierto. Revisa el historial antes de generar otra vez." }, { status: 409 });
            return NextResponse.json(existing.body, { status: existing.status });
        }
        let response: NextResponse;
        try {
            response = await handler(new NextRequest(req.url, { method: "POST", headers: req.headers, body: Buffer.from(bytes) }));
        } catch (error) {
            response = error instanceof Error && error.message === "ERR_PUBLIC_REFERENCE_ORIGIN_REQUIRED"
                ? securityError(error)
                : NextResponse.json({ error: publicErrorMessage(error) }, { status: 500 });
        }
        const body = await response.clone().json();
        await withSecurityLock("generation", async () => {
            const entries = await readJson<Record<string, Entry>>(file) ?? {};
            entries[key] = { fingerprint, at: Date.now(), path: req.nextUrl.pathname, status: response.status, body };
            await atomicJson(file, entries);
        });
        return response;
    } catch (error) { return securityError(error); }
}
