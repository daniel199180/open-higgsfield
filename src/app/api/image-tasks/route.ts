import { requireAdminRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import { isLayerTask } from "@/lib/image-layer-task";
import { getImageTasks, initStore } from "@/lib/task-store";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const denied = await requireAdminRequest(); if (denied) return denied;
  await initStore();
  const allTasks = getImageTasks();
  const gallery = request.nextUrl.searchParams.get("scope") === "gallery";
  const filtered = gallery
    ? allTasks.filter(task => !isLayerTask(task) && !task.reuse_state?.editor_internal)
    : allTasks;
  const requestedLimit = request.nextUrl.searchParams.get("limit");
  const parsedLimit = Number.parseInt(requestedLimit ?? "", 10);
  const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 24;
  const page = requestedLimit === null ? filtered : filtered.slice(0, limit);
  const tasks = page.map(task => {
    const result_urls = task.result_urls?.map((url, index) => url?.startsWith("data:image/")
      ? `/api/download/${encodeURIComponent(task.task_id)}?index=${index}` : url);
    if (!gallery) return { ...task, events: undefined, result_urls };
    // The grid does not need the provider payloads, editor state or source file paths.
    const { task_id, model_id, provider_id, media_type, created_at, status, freepik_status, prompt, error_message, _done } = task;
    return { task_id, model_id, provider_id, media_type, created_at, status, freepik_status, prompt, error_message, _done, result_urls };
  });
  return NextResponse.json(requestedLimit === null ? tasks : { tasks, total: filtered.length });
}
