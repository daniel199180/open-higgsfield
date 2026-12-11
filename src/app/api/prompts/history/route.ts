import { NextRequest, NextResponse } from "next/server";
import { requireAdminRequest } from "@/lib/api-security";
import { promptHistoryPage } from "@/lib/prompt-history";
import { getStore, initStore } from "@/lib/task-store";

export async function GET(request: NextRequest) {
    const denied = await requireAdminRequest();
    if (denied) return denied;
    const params = request.nextUrl.searchParams;
    const filter = params.get("type") || "";
    const page = Number(params.get("page") ?? "1");
    if ((filter && filter !== "image" && filter !== "video") || !Number.isSafeInteger(page) || page < 1) {
        return NextResponse.json({ error: "Filtro o página inválidos." }, { status: 400 });
    }
    await initStore();
    return NextResponse.json(promptHistoryPage(getStore().values(), filter, params.get("q") ?? "", page), {
        headers: { "Cache-Control": "private, no-store" },
    });
}
