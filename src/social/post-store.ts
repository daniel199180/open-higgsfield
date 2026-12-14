import "server-only";
import { workflowStore, type Documents } from "@/workflows/store";
import { WorkflowError, type Asset } from "@/workflows/types";
import type { BrandSystem } from "./types";
import { getTask } from "@/lib/task-store";
import { backgroundKey, type Post, type PostDraft, type PostView, type PostVersion } from "./post";

export function profileKey(company: string, brand: string) {
    return `post-profile:${company || "-"}:${brand || "-"}`;
}

export function postView(post: Post): PostView {
    const task = post.taskId ? getTask(post.taskId) : undefined;
    const hidden = task?.provider_id === "openuncensored" || task?.model_id.startsWith("openuncensored:");
    const hasImage =
        task?.media_type === "image" &&
        task.status === "COMPLETED" &&
        (task.result_urls?.[0] || task.result_paths?.[0]);
    const imageUrl = hasImage ? `/api/download/${encodeURIComponent(task!.task_id)}?index=0` : undefined;
    const running = post.pendingAt ? Date.now() - post.pendingAt < 360000 : task && !task._done;
    const error =
        post.pendingAt && !running
            ? "No se pudo confirmar el envío. Revisa la galería antes de volver a generar."
            : post.error ||
              (post.taskId && !running && !imageUrl
                  ? "El fondo falló o se eliminó de la galería. Puedes elegir otro."
                  : undefined);
    const ready = imageUrl || post.draft.assetId || post.draft.template;
    return {
        ...post,
        hidden,
        imageUrl,
        error,
        status: running
            ? "generating"
            : error
              ? "failed"
              : ready && post.approved
                ? "approved"
                : ready
                  ? "review"
                  : "draft",
    };
}

export function currentPost(docs: Documents, id: string, revision: number) {
    const p = docs.get("post:" + id) as Post | undefined;
    if (!p) throw new WorkflowError("No se encontró el posteo.", 404);
    if (p.revision !== revision)
        throw new WorkflowError("El posteo cambió en otra pestaña. Vuelve a abrirlo para continuar.", 409);
    return p;
}

export function writePost(docs: Documents, post: Post, changes: Partial<Post>, snapshot = true) {
    const { revision, updatedAt, draft, taskId, approved } = post;
    const version: PostVersion = { revision, updatedAt, draft, taskId, approved };
    const history = snapshot && revision ? [version, ...post.history].slice(0, 20) : post.history;
    const updated: Post = {
        ...post,
        approved: false,
        error: undefined,
        pendingAt: undefined,
        ...changes,
        history,
        revision: revision + 1,
        updatedAt: Date.now(),
    };
    docs.set("post:" + post.id, updated);
    return updated;
}

export function saveDraft(id: string, revision: number, draft: PostDraft, remember: boolean) {
    return workflowStore().transaction((docs) => {
        const previous = docs.get("post:" + id) as Post | undefined;
        const post: Post = previous || { id, revision: 0, updatedAt: 0, draft, messages: [], history: [] };
        if (revision !== post.revision)
            throw new WorkflowError("Versión desactualizada. Vuelve a abrir el posteo.", 409);
        if (postView(post).status === "generating") throw new WorkflowError("Espera a que termine la generación.", 409);
        if (post.draft.companyId !== draft.companyId || post.draft.brandId !== draft.brandId)
            throw new WorkflowError("Crea otro posteo para cambiar la empresa o marca.");
        if (draft.companyId && !docs.has("company:" + draft.companyId))
            throw new WorkflowError("La empresa ya no está disponible.");
        const brand = docs.get("brand:" + draft.brandId) as BrandSystem | undefined;
        if (draft.brandId && !brand && !post.style) throw new WorkflowError("La marca ya no está disponible.");
        if (draft.assetId && (docs.get("asset:" + draft.assetId) as Asset | undefined)?.kind !== "image")
            throw new WorkflowError("La imagen de referencia ya no está disponible.");
        if (remember && (draft.companyId || draft.brandId))
            docs.set(profileKey(draft.companyId, draft.brandId), draft.profile);
        if (!post.style && brand) {
            const {
                name,
                accentColor,
                headingFont,
                bodyFont,
                headingFontWeight,
                bodyFontWeight,
                logoAssetId,
                logoAssetIds,
            } = brand;
            post.style = {
                name,
                accentColor,
                headingFont,
                bodyFont,
                headingFontWeight,
                bodyFontWeight,
                logoAssetId,
                logoAssetIds,
            };
        }
        const keep = backgroundKey(draft) === backgroundKey(post.draft);
        return writePost(docs, post, { draft, taskId: keep ? post.taskId : undefined });
    });
}
