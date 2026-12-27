import type { GalleryResource } from "@/app/api/gallery/resources/route";

const labels = { manual: "Manual", automatic: "Automática", unknown: "Sin clasificar" };

export function PhotoOriginFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return <select aria-label="Origen de la foto" value={value} onChange={event => onChange(event.target.value)}
        className="min-h-11 max-w-full rounded-xl border border-white/15 bg-[#141414] px-3 text-sm">
        <option value="">Todas las fotos</option>
        <option value="manual">Manuales</option>
        <option value="automatic">Automáticas</option>
        <option value="unknown">Sin clasificar</option>
    </select>;
}

export function photoStats(item: GalleryResource) {
    const source = item.origins?.map(origin => labels[origin]).join(" y ");
    return [source, `${item.uses ?? 0} ${item.uses === 1 ? "uso" : "usos"}`].filter(Boolean).join(" · ");
}
