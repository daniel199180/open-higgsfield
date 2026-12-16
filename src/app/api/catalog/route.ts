import { requireAdminRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import { getCatalog, getDynamicCatalog } from "@/providers/catalog";
import type { ProviderId } from "@/providers/types";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
    const denied = await requireAdminRequest(); if (denied) return denied;
    const mediaType = req.nextUrl.searchParams.get("mediaType") === "video" ? "video" : "image";
    const provider = req.nextUrl.searchParams.get("provider");
    const allowed = ["openrouter", "openai", "higgsfield", "api-market", "apimart", "openuncensored"];
    if (provider && !allowed.includes(provider)) return NextResponse.json({ error: "Proveedor inválido." }, { status: 400 });
    const models = provider ? await getDynamicCatalog(mediaType, provider as ProviderId) : await getCatalog(mediaType);
    return NextResponse.json({ models, groups: [...new Set(models.map((model) => model.group))] });
}
