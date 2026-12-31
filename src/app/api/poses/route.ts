import { NextRequest, NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/api-security";
import { poses } from "@/poses/server";

export const runtime = "nodejs";
export async function GET(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    return NextResponse.json({ poses }, { headers: { "Cache-Control": "private, no-store" } });
}
