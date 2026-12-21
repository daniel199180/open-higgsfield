import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  authorizeRequest,
  limitRequest,
  readJsonBody,
  securityError,
} from "@/lib/api-security";
import {
  configurePush,
  subscriptionSchema,
  testPush,
} from "@/lib/push-notifications";

export async function POST(req: NextRequest) {
  try {
    const denied =
      (await authorizeRequest(req)) ||
      (await limitRequest("notifications", 40));
    if (denied) return denied;
    const parsed = z
      .object({
        action: z.enum(["enable", "disable", "status", "test"]),
        device: subscriptionSchema.nullish(),
      })
      .safeParse(await readJsonBody(req));
    if (
      !parsed.success ||
      (!parsed.data.device && parsed.data.action !== "status")
    )
      throw new Error("ERR_INVALID_BODY");
    const { action, device } = parsed.data;
    if (action === "test" && device) {
      await testPush(device);
      return NextResponse.json({ sent: true });
    }
    return NextResponse.json(
      await configurePush(
        action === "test" ? "status" : action,
        device ?? undefined,
      ),
    );
  } catch (error) {
    return securityError(error);
  }
}
