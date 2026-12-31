import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import catalog from "./catalog.json";
import { poseImageUrl, poseReferenceSlots, type Pose, type SelectedPose } from "./types";
import { getEditVariant } from "@/models/capabilities/image-helpers";
import type { ImageModelCapability } from "@/models/capabilities/image";
import { WorkflowError } from "@/workflows/types";

export const poses = catalog as Pose[];
const byId = new Map(poses.map(pose => [pose.id, pose]));
const selectionSchema = z.object({
    id: z.string().regex(/^[a-z0-9-]{1,100}$/),
    style: z.enum(["maniqui-3d", "dibujo-lineal", "mapa-profundidad"]),
    angle: z.enum(["frontal", "tres-cuartos", "lateral"]),
}).strict();

/** Resolve from our catalog, never from client-provided paths or descriptions. */
export function resolvePoseSelection(value: FormDataEntryValue | null): SelectedPose | undefined {
    if (value === null) return;
    try {
        if (typeof value !== "string" || value.length > 500) throw new Error();
        const selection = selectionSchema.parse(JSON.parse(value));
        const pose = byId.get(selection.id);
        if (pose) return { ...selection, pose };
    } catch { /* Return one actionable validation error. */ }
    throw new WorkflowError("La pose seleccionada no es válida. Abre el selector y vuelve a elegirla.", 400);
}

export async function attachPoseImageReference(form: FormData, model: ImageModelCapability, selected: SelectedPose): Promise<void> {
    const slots = poseReferenceSlots([...model.media_slots, ...(getEditVariant(model)?.slots ?? [])]);
    if (!slots.length) throw new WorkflowError("Este modelo no admite imágenes de referencia para la pose. Elige otro modelo o quita la pose.", 400);
    const count = (id: string) => form.getAll(`slot_${id}`).filter(item => item instanceof File && item.size > 0).length;
    if (model.provider?.startsWith("google") && slots.reduce((total, slot) => total + count(slot.id), 0) >= 14) {
        throw new WorkflowError("La pose necesita una imagen de referencia adicional. Este modelo admite hasta 14 entre adjuntos, personaje, marca y pose.", 400);
    }
    const hasRoom = (slot: typeof slots[number]) => count(slot.id) < (slot.multiple ? slot.maxItems ?? Infinity : 1);
    const slot = slots.find(item => item.multiple && hasRoom(item)) ?? slots.find(hasRoom);
    if (!slot) throw new WorkflowError("No hay una entrada libre para la pose. Quita una referencia o elige un modelo que admita más imágenes.", 400);
    // Only a catalog-resolved pose can reach this path. Assets ship with the app.
    const filename = path.join(process.cwd(), "public", poseImageUrl(selected.pose, selected));
    let data: Buffer;
    try { data = await fs.readFile(filename); }
    catch { throw new WorkflowError("No se pudo cargar la imagen de la pose. Vuelve a intentarlo.", 503); }
    form.append(`slot_${slot.id}`, new File([new Uint8Array(data)], `pose-${selected.id}-${selected.angle}.webp`, { type: "image/webp" }));
}
