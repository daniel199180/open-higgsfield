import fs from "node:fs/promises";
import { z } from "zod";
import { NextResponse } from "next/server";
import { workflowStore } from "@/workflows/store";
import { getTask, initStore } from "./task-store";
import { taskTurn, type GenerationChat } from "./generation-chats";
import { detectGeneratedMediaType, downloadPublicMedia } from "./media-download";
import type { AnyTask, MediaType } from "@/types";

async function resultFile(task: AnyTask, index: number) {
    const limit = (task.media_type === "video" ? 30 : 20) * 1024 * 1024;
    const path = task.media_type === "image" ? task.result_paths?.[index] : index === 0 ? task.video_path : undefined;
    const url = task.media_type === "image" ? task.result_urls?.[index] : task.video_urls?.[index];
    let data: Buffer | undefined;
    if (path) {
        const stat = await fs.stat(path).catch(() => undefined);
        if (stat?.isFile() && stat.size <= limit) data = await fs.readFile(path);
        if (stat && stat.size > limit) throw new Error("size");
    }
    if (!data && url?.startsWith("data:") && url.length <= limit * 4 / 3 + 128) {
        const match = /^data:[^;,]+;base64,([\s\S]+)$/.exec(url);
        if (match) data = Buffer.from(match[1], "base64");
    }
    if (!data && url?.startsWith("https://")) data = (await downloadPublicMedia(url)).data;
    const mime = data && detectGeneratedMediaType(data);
    if (!data || data.length > limit || !mime?.startsWith(task.media_type + "/")) throw new Error("unavailable");
    return new File([new Uint8Array(data)], "referencia." + mime.split("/")[1], { type: mime });
}

export async function generationChatInput(form: FormData, mode: MediaType, slots: { id: string; kind: string }[]) {
    if (!form.has("chat_id")) return {};
    const id = form.get("chat_id");
    const chat = typeof id === "string" && z.uuid().safeParse(id).success ? await workflowStore().read<GenerationChat>("generation-chat:" + id) : undefined;
    if (!chat || chat.deleted) return NextResponse.json({ error: "Chat no disponible." }, { status: 404 });
    const reference = form.get("chat_reference");
    if (reference === null) return { chat_id: chat.id };
    const match = typeof reference === "string" && /^([^#]{1,250})#(\d{1,6})$/.exec(reference);
    await initStore();
    const task = match ? getTask(match[1]) : undefined;
    const index = match ? Number(match[2]) : -1;
    if (!task || (task.reuse_state?.chat_id !== id && task.task_id !== chat.seedTaskId) || !taskTurn(task)?.results[index]) {
        return NextResponse.json({ error: "Esta referencia no está disponible en el chat." }, { status: 400 });
    }
    const slot = slots.find(s => s.id === form.get("chat_slot") && s.kind === task.media_type);
    if (!slot) return NextResponse.json({ error: "El modelo no admite esta referencia." }, { status: 400 });
    try {
        form.append((mode === "video" ? "file_" : "slot_") + slot.id, await resultFile(task, index));
    } catch {
        return NextResponse.json({ error: "No se pudo leer la referencia. Comprueba que está disponible y cabe en el límite de entrada del modelo." }, { status: 400 });
    }
    return { chat_id: chat.id, chat_reference: reference };
}
