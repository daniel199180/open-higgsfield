import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "Open-Higgsfield - Estudio de imágenes y videos con IA",
        short_name: "Open-Higgsfield",
        description: "Estudio de código abierto para generar imágenes y videos con distintos proveedores de IA.",
        lang: "es",
        start_url: "/es",
        display: "standalone",
        background_color: "#000000",
        theme_color: "#000000",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
    };
}
