import { inMediaFolder, isOpenUncensoredTask, OPEN_UNCENSORED } from "@/lib/media-folder";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, limitRequest, readLimitedBody } from "@/lib/api-security";
import { chatHistory, taskTurn, type GenerationChat } from "@/lib/generation-chats";
import { getStore, getTask, initStore } from "@/lib/task-store";
import { workflowStore } from "@/workflows/store";

const prefix = "generation-chat:";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    await initStore();
    const params = req.nextUrl.searchParams;
    const q = params.get("q") ?? "";
    const id = params.get("id");
    const folder = params.get("folder");
    const store = getStore();
    const tasks = [...store.values()].filter(task => inMediaFolder(isOpenUncensoredTask(task), folder));
    if (id) {
        const chat = await workflowStore().read<GenerationChat>(prefix + id);
        if (!chat || chat.deleted) return json({ error: "Chat no encontrado." }, 404);
        const thread = tasks.filter(task => task.reuse_state?.chat_id === id || task.task_id === chat.seedTaskId);
        const { groups, summaries } = chatHistory([chat], thread);
        return json({ chat: summaries[0], turns: groups.get(id) });
    }
    const chats = await workflowStore().list<GenerationChat>(prefix, true);
    const { summaries, legacy } = chatHistory(chats, tasks, q);
    const term = q.trim().toLocaleLowerCase();
    // Keep genuinely new chats in the main list, without empty entries for chats in the other folder.
    const occupied = new Set([...store.values()].map(task => task.reuse_state?.chat_id));
    const empty = new Set(chats.filter(chat => !occupied.has(chat.id) && !store.has(chat.seedTaskId ?? "")).map(chat => chat.id));
    const rows = params.get("legacy") === "1"
        ? [...legacy.values()].filter(t => t.prompt.toLocaleLowerCase().includes(term)).sort((a,b) => b.createdAt.localeCompare(a.createdAt))
        : summaries.filter(chat => chat.count > 0 || (folder !== OPEN_UNCENSORED && empty.has(chat.id)));
    const pages = Math.max(1, Math.ceil(rows.length / 25));
    const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
    return json({ items: rows.slice((page-1)*25, page*25), pages, page });
}

const command = z.discriminatedUnion("action", [
    z.object({ action: z.literal("delete"), id: z.uuid() }).strict(),
    z.object({ action: z.literal("clear"), confirm: z.literal(true) }).strict(),
    z.object({ action: z.literal("create"), id: z.uuid(), seedTaskId: z.string().min(1).max(250).optional() }),
    z.object({ action: z.literal("rename"), id: z.uuid(), title: z.string().trim().min(1).max(80) }),
]);
export async function POST(req: NextRequest) {
    const denied = await authorizeRequest(req) || await limitRequest("generation-chats", 90); if (denied) return denied;
    let input: z.infer<typeof command>;
    try { input = command.parse(JSON.parse(Buffer.from(await readLimitedBody(req, 4096)).toString())); }
    catch { return json({ error: "Revisa los datos del chat." }, 400); }
    if (input.action === "create" && input.seedTaskId) {
        await initStore();
        const seed = getTask(input.seedTaskId);
        if (!seed || seed.reuse_state?.chat_id || !taskTurn(seed)) return json({ error: "Generación anterior no disponible." }, 404);
    }
    if (input.action === "delete" || input.action === "clear") {
        const target = input.action === "delete" ? prefix + input.id : null;
        const deleted = await workflowStore().transaction(docs => {
            let count = 0;
            for (const [key, value] of docs) {
                if (!key.startsWith(prefix) || (target && key !== target)) continue;
                const chat = value as GenerationChat;
                if (chat.deleted) continue;
                docs.set(key, { id: chat.id, createdAt: chat.createdAt, title: "", deleted: true });
                count++;
            }
            return count;
        });
        return json({ deleted });
    }
    const chat = await workflowStore().transaction(docs => {
        const key = prefix + input.id;
        const existing = docs.get(key) as GenerationChat | undefined;
        if (existing?.deleted || (input.action === "rename" && !existing)) return null;
        const next = existing ?? { id: input.id, title: "", createdAt: new Date().toISOString(), seedTaskId: input.action === "create" ? input.seedTaskId : undefined };
        if (input.action === "rename") next.title = input.title;
        docs.set(key, next);
        return next;
    });
    return chat ? json({ chat }) : json({ error: "Chat no encontrado." }, 404);
}
