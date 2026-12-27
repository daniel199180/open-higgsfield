import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, limitRequest, readJsonBody, securityError } from "@/lib/api-security";
import { getStoredConnection } from "@/lib/connection-store";
import { createMcpServer, deleteMcpServer, listMcpServers, updateMcpServer } from "@/lib/mcp-server-store";
import { mcpModels } from "@/lib/mcp-models";
import { recordSecurityEvent } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const serverSchema = z.object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).default(""),
    promptModelId: z.string().max(2000).optional(),
    sharedLibrary: z.boolean().default(false),
    enabled: z.boolean().default(true),
    connectionId: z.string().refine(id => id === "all" || z.uuid().safeParse(id).success).optional(),
    modelAccess: z.enum(["all", "selected"]).optional(),
    imageModelIds: z.array(z.string().min(1).max(500)).max(50).default([]),
    videoModelIds: z.array(z.string().min(1).max(500)).max(50).default([]),
    rotateToken: z.boolean().optional(),
}).strict().transform(input => ({
    ...input,
    // New servers follow the catalog. An incomplete legacy edit must never broaden permissions.
    connectionId: input.connectionId ?? (input.id ? "" : "all"),
    modelAccess: input.modelAccess ?? (input.id || input.imageModelIds.length || input.videoModelIds.length ? "selected" as const : "all" as const),
}));

async function validateSelection(input: z.infer<typeof serverSchema>) {
    const hasSelection = input.imageModelIds.length + input.videoModelIds.length > 0;
    if (input.connectionId !== "all") {
        const connection = await getStoredConnection(input.connectionId);
        if (!connection?.enabled) throw new Error("ERR_MCP_CONNECTION_INVALID");
    }
    if (input.modelAccess === "all") {
        if (hasSelection) throw new Error("ERR_MCP_MODELS_INVALID");
        return;
    }
    if (input.connectionId === "all" || !hasSelection) throw new Error("ERR_MCP_MODELS_INVALID");
    await Promise.all((["image", "video"] as const).map(async type => {
        const ids = type === "image" ? input.imageModelIds : input.videoModelIds;
        if (!ids.length) return;
        if (new Set(ids).size !== ids.length || (await mcpModels(input, type)).length !== ids.length) {
            throw new Error("ERR_MCP_MODELS_INVALID");
        }
    }));
}

export async function GET(req: NextRequest) {
    try {
        const denied = await authorizeRequest(req); if (denied) return denied;
        return NextResponse.json({ servers: await listMcpServers() }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) { return securityError(error); }
}

export async function POST(req: NextRequest) {
    try {
        const denied = await authorizeRequest(req) || await limitRequest("mcp-servers", 30); if (denied) return denied;
        const parsed = serverSchema.safeParse(await readJsonBody(req));
        if (!parsed.success) throw new Error("ERR_INVALID_BODY");
        await validateSelection(parsed.data);
        const { id, rotateToken, ...values } = parsed.data;
        const result = id
            ? await updateMcpServer(id, { ...values, rotateToken })
            : await createMcpServer(values);
        await recordSecurityEvent(`mcp-server.${id ? "updated" : "created"}:${result.server.id}`);
        return NextResponse.json(result, { status: id ? 200 : 201, headers: { "Cache-Control": "no-store" } });
    } catch (error) { return securityError(error); }
}

export async function DELETE(req: NextRequest) {
    try {
        const denied = await authorizeRequest(req) || await limitRequest("mcp-servers", 30); if (denied) return denied;
        const id = req.nextUrl.searchParams.get("id") ?? "";
        if (!z.string().uuid().safeParse(id).success) throw new Error("ERR_INVALID_BODY");
        await deleteMcpServer(id);
        await recordSecurityEvent(`mcp-server.deleted:${id}`);
        return NextResponse.json({ ok: true });
    } catch (error) { return securityError(error); }
}
