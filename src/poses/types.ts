import type { MediaSlotCapability } from "@/models/capabilities/types";

export const poseCategories = {
    standing: "De pie", fashion: "Moda", glamour: "Glamour y pin-up", boudoir: "Boudoir",
    couple: "Parejas", everyday: "Vida diaria", "sitting-chair": "Sentado en una silla",
    "sitting-floor": "Sentado en el suelo", kneeling: "De rodillas y en cuclillas",
    lying: "Tumbado", "upper-body": "Medio cuerpo", duo: "Dos personas",
    action: "Deporte y acción", dance: "Baile", dynamic: "Heroicas y cinematográficas",
} as const;
export const poseStyles = { "maniqui-3d": "Maniquí 3D", "dibujo-lineal": "Dibujo lineal", "mapa-profundidad": "Mapa de profundidad" } as const;
export const poseAngles = { frontal: "Frontal", "tres-cuartos": "Tres cuartos", lateral: "Lateral" } as const;
export interface Pose {
    id: string;
    category: keyof typeof poseCategories;
    name: string;
    description: string;
    tags: string[];
}
export interface PoseSelection {
    id: string;
    style: keyof typeof poseStyles;
    angle: keyof typeof poseAngles;
}
export interface SelectedPose extends PoseSelection { pose: Pose }

export function poseImageUrl(pose: Pick<Pose, "id" | "category">, selection: Pick<PoseSelection, "style" | "angle">): string {
    return `/poses/wavespeed-v1/${pose.category}/${pose.id}/${selection.style}-${selection.angle}.webp`;
}

/** A pose is a visual reference, never a mask or an auxiliary control image. */
export function poseReferenceSlots(slots: MediaSlotCapability[]): MediaSlotCapability[] {
    return [...new Map(slots.filter(slot => slot.kind === "image" && !/mask|depth|canny/i.test(`${slot.id} ${slot.type ?? ""}`)).map(slot => [slot.id, slot])).values()];
}

export function poseDirections({ pose, style, angle }: SelectedPose): string {
    return [
        `POSE DE REFERENCIA: «${pose.name}». Vista: ${poseAngles[angle]}. Guía visual: ${poseStyles[style]}.`,
        pose.description,
        `La descripción corresponde a la pose; la imagen adjunta define el punto de vista ${poseAngles[angle].toLowerCase()}. Respeta la postura, la posición relativa de brazos y piernas y la orientación del cuerpo que muestra esa imagen.`,
        "Usa esta referencia solo para la pose y el ángulo de cámara. Conserva la identidad, rostro, ropa, estilo y entorno definidos por el usuario, el personaje y las demás referencias. No conviertas al sujeto en un maniquí ni copies el fondo blanco, el dibujo, la escala de grises o los materiales de esta guía. No añadas rótulos ni texto de la referencia.",
        ...(style === "mapa-profundidad" ? ["Interpreta los tonos claros como zonas cercanas y los oscuros como zonas alejadas; no los reproduzcas como colores del resultado."] : []),
    ].join("\n");
}
