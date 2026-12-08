import { requireAdminRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import { getTask, deleteTask, initStore, saveTasks } from "@/lib/task-store";
import { DOWNLOADS_IMAGES_DIR } from "@/lib/upload";
import path from "node:path";
import fs from "node:fs/promises";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ taskId: string }> }
) {
    const denied = await requireAdminRequest(); if (denied) return denied;
  const { taskId } = await params;
  await initStore();
  const task = getTask(taskId);
  if (!task || task.media_type !== "image") {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }
  const indexParam = req.nextUrl.searchParams.get("index");
  if (indexParam !== null) {
    const index = Number(indexParam);
    if (!/^\d+$/.test(indexParam) || !Number.isSafeInteger(index) || index >= Math.max(task.result_paths?.length ?? 0, task.result_urls?.length ?? 0) || (!task.result_paths?.[index] && !task.result_urls?.[index])) return NextResponse.json({ error: "Imagen no encontrada." }, { status: 404 });
    const imagePath = task.result_paths?.[index];
    if (imagePath) {
      const resolved = path.resolve(imagePath);
      if (path.dirname(resolved) !== path.resolve(DOWNLOADS_IMAGES_DIR)) return NextResponse.json({ error: "No se pudo eliminar el archivo." }, { status: 400 });
      try { await fs.unlink(resolved); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return NextResponse.json({ error: "No se pudo eliminar el archivo." }, { status: 500 }); }
    }
    if (task.result_paths) task.result_paths[index] = "";
    if (task.result_urls) task.result_urls[index] = "";
    await saveTasks();
    return NextResponse.json({ ok: true });
  }
  await deleteTask(taskId);
  return NextResponse.json({ ok: true });
}
