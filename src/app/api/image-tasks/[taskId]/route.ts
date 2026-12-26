import { imageDetails } from "@/lib/image-details";
import { authorizeRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import { getTask, deleteTask, initStore } from "@/lib/task-store";
import { ImageDeletionError } from "@/lib/image-deletion";

export async function GET(req: NextRequest, { params }: { params: Promise<{ taskId: string }> }) {
  const denied = await authorizeRequest(req); if (denied) return denied;
  await initStore();
  const task = getTask((await params).taskId);
  if (task?.media_type !== "image") return NextResponse.json({ error: "Imagen no encontrada." }, { status: 404 });
  return NextResponse.json(imageDetails(task), { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ taskId: string }> }) {
  const denied = await authorizeRequest(req); if (denied) return denied;
  const { taskId } = await params;
  await initStore();
  const task = getTask(taskId);
  if (task?.media_type !== "image") return NextResponse.json({ error: "Imagen no encontrada." }, { status: 404 });
  const raw = req.nextUrl.searchParams.get("index");
  if (raw !== null && (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))) {
    return NextResponse.json({ error: "Índice inválido." }, { status: 400 });
  }
  try {
    await deleteTask(taskId, raw === null ? undefined : Number(raw));
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ImageDeletionError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "No se pudo confirmar el borrado. Vuelve a intentarlo." }, { status: 500 });
  }
}
