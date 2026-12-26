import { inMediaFolder } from "@/lib/media-folder";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, limitRequest, readLimitedBody, securityError } from "@/lib/api-security";
import { workflowStore } from "@/workflows/store";
import { WorkflowError } from "@/workflows/types";
import { initStore } from "@/lib/task-store";
import type { CompanyFolder } from "@/library/types";
import type { BrandSystem } from "@/social/types";
import { currentPost, postView, profileKey, saveDraft, writePost } from "@/social/post-store";
import {
    backgroundKey,
    draftSchema,
    postImagePrompt,
    postSlot,
    incompatiblePostModel,
    type Post,
    type Profile,
} from "@/social/post";
import { suggestPost } from "@/social/post-assistant";
import { findCapability } from "@/providers/catalog";
import type { ImageModelCapability } from "@/models/capabilities/image";
import { brandForGeneration } from "@/social/visual-references";
import { readAsset } from "@/workflows/assets";
import { POST as generateImage } from "@/app/api/generate-image/route";

export const runtime = "nodejs";
export const maxDuration = 300;
const version = { id: z.uuid(), revision: z.number().int().nonnegative() };
const command = z.discriminatedUnion("action", [
    z.strictObject({ ...version, action: z.literal("save"), draft: draftSchema, remember: z.boolean().default(false) }),
    z.strictObject({ ...version, action: z.literal("suggest"), request: z.string().trim().min(1).max(4000) }),
    z.strictObject({ ...version, action: z.literal("generate"), confirmed: z.literal(true) }),
    z.strictObject({ ...version, action: z.literal("approve") }),
    z.strictObject({ ...version, action: z.literal("restore"), target: z.number().int().positive() }),
    z.strictObject({ ...version, action: z.literal("reset-background") }),
]);
const json = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
function failure(error: unknown) {
    if (error instanceof WorkflowError) return json({ error: error.message }, error.status);
    if (error instanceof SyntaxError || error instanceof z.ZodError)
        return json({ error: "Revisa el formato y la longitud de los campos del posteo." }, 400);
    if (error instanceof Error && error.message === "ERR_BODY_TOO_LARGE") return securityError(error);
    return json({ error: "No se completó la operación. Revisa la conexión y el modelo seleccionado." }, 502);
}
export async function GET(req: NextRequest) {
    const denied = await authorizeRequest(req);
    if (denied) return denied;
    try {
        const query = req.nextUrl.searchParams;
        const store = workflowStore();
        if (query.has("profile")) {
            const optional = z.union([z.uuid(), z.literal("")]);
            const key = profileKey(optional.parse(query.get("company")), optional.parse(query.get("brand")));
            return json({ profile: await store.read<Profile>(key) });
        }
        await initStore();
        if (query.has("id")) {
            const post = await store.read<Post>("post:" + z.uuid().parse(query.get("id")));
            return post ? json({ post: postView(post) }) : json({ error: "Posteo no encontrado." }, 404);
        }
        const posts = (await store.list<Post>("post:", true)).sort((a, b) => b.updatedAt - a.updatedAt);
        return json({
            posts: posts.map((p) => {
                const {
                    id,
                    updatedAt,
                    revision,
                    status,
                    imageUrl,
                    hidden,
                    draft: { name, brandId, companyId, channel },
                } = postView(p);
                const preview =
                    imageUrl ||
                    (p.draft.assetId ? "/api/workflows/assets/" + p.draft.assetId + "?preview=gallery" : undefined);
                return {
                    id,
                    updatedAt,
                    revision,
                    status,
                    imageUrl: preview,
                    hidden,
                    name,
                    brandId,
                    companyId,
                    channel,
                };
            }).filter(row => inMediaFolder(row.hidden, query.get("folder"))),
        });
    } catch (e) {
        return failure(e);
    }
}

async function submitImage(req: NextRequest, post: Post, brand?: BrandSystem) {
    const d = post.draft;
    const model = (await findCapability("image", d.imageModel)) as ImageModelCapability | undefined;
    if (!model || !d.ideas[d.selected].visual.trim()) throw new WorkflowError("Elige un modelo y describe el fondo.");
    const reason = incompatiblePostModel(
        model,
        d,
        !!brand && !!brandForGeneration(brand, "post", "promotional").references?.length,
    );
    if (reason) throw new WorkflowError(reason);
    const form = new FormData();
    form.set("model_id", model.id);
    form.set("prompt", postImagePrompt(d));
    form.set("size_aspect", d.ratio);
    form.set("field_values", JSON.stringify({ n: 1 }));
    form.set("post_background", "1");
    form.set("post_brief", d.brief);
    form.set("reference_purpose", "promotional");
    if (d.brandId) form.set("brand_id", d.brandId);
    if (d.companyId) form.set("company_id", d.companyId);
    if (d.assetId) {
        const { data, asset } = await readAsset(d.assetId);
        form.set(
            "slot_" + postSlot(model)!.id,
            new File([new Uint8Array(data)], "referencia.png", { type: asset.mime }),
        );
    }
    // Use the same authenticated, rate-limited generation pipeline without an outbound HTTP hop.
    const headers = new Headers(req.headers);
    headers.delete("content-type");
    headers.delete("content-length");
    headers.set("Idempotency-Key", "post-" + post.id + "-" + post.revision);
    const response = await generateImage(
        new NextRequest(new URL("/api/generate-image", req.url), { method: "POST", headers, body: form }),
    );
    const result = await response.json();
    if (!response.ok || !result.task_id)
        throw new WorkflowError(
            result.error || "No se pudo generar el fondo.",
            response.status >= 400 ? response.status : 502,
        );
    return String(result.task_id);
}

export async function POST(req: NextRequest) {
    const denied = await authorizeRequest(req);
    if (denied) return denied;
    try {
        const input = command.parse(JSON.parse(Buffer.from(await readLimitedBody(req, 200000)).toString("utf8")));
        const limited = await limitRequest("post-" + input.action, input.action === "suggest" ? 15 : 60);
        if (limited) return limited;
        await initStore();
        const { id, revision } = input;
        const store = workflowStore();
        if (input.action === "save")
            return json({ post: postView(await saveDraft(id, revision, input.draft, input.remember)) });
        const post = await store.transaction((docs) => {
            const p = currentPost(docs, id, revision);
            const view = postView(p);
            if (view.status === "generating") throw new WorkflowError("Ya hay una generación en curso.", 409);
            if (input.action === "approve") {
                const idea = p.draft.ideas[p.draft.selected];
                if (view.status !== "review" || !idea.headline.trim() || !idea.captions[p.draft.channel].trim())
                    throw new WorkflowError("Revisa el titular, la imagen y el texto de publicación.");
                return writePost(docs, p, { approved: true });
            }
            if (input.action === "restore") {
                const v = p.history.find((v) => v.revision === input.target);
                if (!v) throw new WorkflowError("Esta versión ya no está disponible.", 404);
                return writePost(docs, p, { draft: v.draft, taskId: v.taskId });
            }
            if (input.action === "reset-background") return writePost(docs, p, { taskId: undefined });
            if (input.action === "generate") return writePost(docs, p, { pendingAt: Date.now() });
            return p;
        });
        if (input.action !== "generate" && input.action !== "suggest") return json({ post: postView(post) });
        const d = post.draft;
        if (input.action === "generate") {
            let taskId: string | undefined, error: string | undefined;
            try {
                const brand = d.brandId ? await store.read<BrandSystem>("brand:" + d.brandId) : undefined;
                taskId = await submitImage(req, post, brand);
            } catch (e) {
                error =
                    e instanceof WorkflowError && !e.message.startsWith("ERR_")
                        ? e.message
                        : "No se confirmó la generación. Revisa la galería y el proveedor antes de reintentar.";
            }
            const next = await store.transaction((docs) =>
                writePost(docs, currentPost(docs, id, post.revision), { taskId, error }, false),
            );
            return json({ post: postView(next) });
        }
        const [brand, company] = await Promise.all([
            d.brandId ? store.read<BrandSystem>("brand:" + d.brandId) : undefined,
            d.companyId ? store.read<CompanyFolder>("company:" + d.companyId) : undefined,
        ]);
        if ((d.brandId && !brand) || (d.companyId && !company))
            throw new WorkflowError("La marca o empresa ya no existe.");
        const suggestion = await suggestPost(post, input.request, brand, company?.name);
        let draft = { ...d, brief: "" };
        if (suggestion.ideas.length === 1)
            draft = { ...draft, ideas: d.ideas.map((item, i) => (i === d.selected ? suggestion.ideas[0] : item)) };
        if (suggestion.ideas.length > 1) draft = { ...draft, ideas: suggestion.ideas, selected: 0 };
        const next = await store.transaction((docs) =>
            writePost(docs, currentPost(docs, id, revision), {
                draft,
                taskId: backgroundKey(draft) === backgroundKey(d) ? post.taskId : undefined,
                messages: [
                    ...post.messages.slice(-38),
                    { role: "user", content: input.request },
                    { role: "assistant", content: suggestion.message },
                ],
            }),
        );
        return json({ post: postView(next) });
    } catch (e) {
        return failure(e);
    }
}
