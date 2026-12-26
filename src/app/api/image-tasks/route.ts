import { inMediaFolder, isOpenUncensoredTask } from "@/lib/media-folder";
import { authorizeRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import { isLayerTask } from "@/lib/image-layer-task";
import { getImageTasks, getTask, initStore } from "@/lib/task-store";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const denied = await authorizeRequest(request); if (denied) return denied;
  await initStore();
  const params = request.nextUrl.searchParams;
  const folder = params.get("folder");
  const gallery = params.get("scope") === "gallery";
  // Polling and editing an already selected image must work across providers.
  const taskId = params.get("taskId");
  const source = params.get("editorSource");
  const root = source && (getTask(source)?.reuse_state?.edit_root_task_id || source);
  const filtered = getImageTasks().filter(task => {
    if (gallery) {
      if (isLayerTask(task) || task.reuse_state?.editor_internal) return false;
    } else if (taskId) {
      return task.task_id === taskId;
    } else if (root) {
      return task.task_id === root || task.reuse_state?.edit_root_task_id === root
        || task.reuse_state?.layer_source_task_id === source;
    }
    if (task.reuse_state?.preserved_reference) return false;
    return inMediaFolder(isOpenUncensoredTask(task), folder);
  });
  const requestedLimit = params.get("limit");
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
