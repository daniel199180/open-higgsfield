import { DELETE as deleteImage } from "@/app/api/image-tasks/[taskId]/route";
import { authorizeRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import { getTask, deleteTask, initStore } from "@/lib/task-store";

export const runtime = "nodejs";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ taskId: string }> }
) {
  const denied = await authorizeRequest(req); if (denied) return denied;
  const { taskId } = await params;
  await initStore();
  const task = getTask(taskId);
  if (task?.media_type === "image") return deleteImage(req, { params });
  if (!task) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }
  await deleteTask(taskId);
  return NextResponse.json({ ok: true });
}
