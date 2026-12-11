const labels = new Map<string, string>([
    ["auto", "Automático"], ["none", "Ninguno"], ["default", "Predeterminado"],
    ["low", "Baja"], ["medium", "Media"], ["high", "Alta"], ["standard", "Estándar"],
    ["opaque", "Opaco"], ["transparent", "Transparente"], ["solid", "Sólido"],
    ["customize", "Personalizado"], ["intelligent", "Inteligente"],
    ["image", "Imagen"], ["video", "Video"], ["clay", "Plastilina"], ["comic", "Cómic"],
    ["anime", "Anime"], ["3d", "3D"], ["cyberpunk", "Ciberpunk"],
    ["Generate", "Generar"], ["Generate / Edit", "Generar o editar"],
]);

export function modelOptionLabel(value: string): string {
    const ratio = value.match(/_(\d+)_(\d+)$/);
    return ratio ? `${ratio[1]}:${ratio[2]}` : labels.get(value) ?? value;
}
