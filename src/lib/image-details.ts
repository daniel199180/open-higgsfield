import type { AnyTask, ImageTask } from "@/types";

export type ImageDetails = {
    original: string | null;
    full: string;
    references: string[];
    missingReference: boolean;
};

// Only link to private media. Provider URLs can contain expiring credentials.
export function uploadedPhotos(task: AnyTask): string[] {
    const slots = task.reuse_state?.slotLocalUrls;
    if (!slots || typeof slots !== "object" || Array.isArray(slots)) return [];
    return Object.values(slots).flatMap(values => Array.isArray(values) ? values.filter(
        (url): url is string => typeof url === "string" && /^\/api\/uploaded\/[a-z0-9_-]+\.(?:jpe?g|png|webp|avif|gif)$/i.test(url)
    ) : []);
}

export function userPrompt(task: ImageTask): string | null {
    const state = task.reuse_state;
    if (state?.edit_uploaded_source || state?.edit_mode === "remove-background") return null;
    if (typeof state?.original_prompt === "string") {
        // Older automated jobs saved the entire template in both fields.
        if (state.original_prompt.startsWith("Crea una fotografía o ilustración de fondo para una publicación en redes sociales.\n")
            || state.original_prompt.startsWith("Crea un retrato de referencia nítido de un solo personaje, sin texto ni logos. Rasgos:")
            || state.original_prompt.includes("\n\nADAPTACIÓN DEL MISMO POST A ")) return null;
        return state.original_prompt.trim() || null;
    }
    const notes = Array.isArray(state?.edit_comments) ? state.edit_comments.map(note => note?.text) : [];
    const text = [state?.edit_instruction, ...notes].filter(value => typeof value === "string" && value.trim());
    return text.join("\n").trim() || null;
}

export function imageDetails(task: ImageTask): ImageDetails {
    const state = task.reuse_state;
    const references = uploadedPhotos(task);
    if (state?.mcpServerId && Array.isArray(state.photoReferences)) {
        for (const ref of state.photoReferences) {
            if (typeof ref?.url === "string" && /^\/api\/workflows\/assets\/[a-f0-9-]{36}$/i.test(ref.url)) references.push(ref.url);
        }
    }
    const missingReference = (!!state?.edit_has_reference && !references.length) || !!state?.external_references;
    const parent = state?.edit_parent_task_id;
    const index = state?.edit_parent_index;
    if (typeof parent === "string" && /^[a-z0-9_-]+$/i.test(parent) && typeof index === "number" && Number.isSafeInteger(index) && index >= 0) {
        references.unshift(`/api/download/${parent}?index=${index}`);
    }
    if (typeof state?.source_asset_id === "string" && /^[a-f0-9-]{36}$/i.test(state.source_asset_id)) {
        references.unshift(`/api/workflows/assets/${state.source_asset_id}`);
    }
    return { original: userPrompt(task), full: state?.edit_uploaded_source ? "" : task.prompt ?? "", references, missingReference };
}
