import { requireAdminRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import { getImageTasks, initStore } from "@/lib/task-store";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
    const denied = await requireAdminRequest(); if (denied) return denied;
  await initStore();
  const allTasks = getImageTasks();
  const filtered = request.nextUrl.searchParams.get("scope") === "gallery"
    ? allTasks.filter((task) => task.internal_kind !== "layer" && !task.reuse_state?.editor_internal)
    : allTasks;
  const tasks = filtered.map(task => ({ ...task, events: undefined, result_urls: task.result_urls?.map((url, index) => url && url.startsWith("data:image/") ? `/api/download/${encodeURIComponent(task.task_id)}?index=${index}` : url) }));
  const requestedLimit = request.nextUrl.searchParams.get("limit");
  if (requestedLimit !== null) {
    const parsedLimit = Number.parseInt(requestedLimit, 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 24;
    return NextResponse.json({ tasks: tasks.slice(0, limit), total: tasks.length });
  }
  return NextResponse.json(tasks);
}
