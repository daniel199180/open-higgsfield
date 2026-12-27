import { NextRequest, NextResponse } from "next/server";
import {
  authorizeRequest,
  limitRequest,
  readLimitedBody,
  securityError,
} from "@/lib/api-security";
import {
  improvePrompt,
  improvementSchema,
  ImprovementError,
} from "@/prompts/improve-server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const denied =
      (await authorizeRequest(req)) ||
      (await limitRequest("improve-prompt", 20));
    if (denied) return denied;
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      throw new Error("ERR_INVALID_BODY");
    const bytes = await readLimitedBody(req, 96 * 1024);
    let data: unknown;
    try {
      data = JSON.parse(Buffer.from(bytes).toString("utf8"));
    } catch {
      throw new Error("ERR_INVALID_BODY");
    }
    const parsed = improvementSchema.safeParse(data);
    if (!parsed.success) throw new Error("ERR_INVALID_BODY");
    return NextResponse.json(
      { prompt: await improvePrompt(parsed.data) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof ImprovementError)
      return NextResponse.json({ error: error.message }, { status: 422 });
    return securityError(error);
  }
}
