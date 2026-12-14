import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "OpenCreativity - Estudio de imágenes y videos con IA",
        short_name: "OpenCreativity",
        description: "Estudio de código abierto para generar imágenes y videos con distintos proveedores de IA.",
        lang: "es",
        start_url: "/es",
        display: "standalone",
        background_color: "#000000",
        theme_color: "#000000",
        icons: [{ src: "/opencreativity.svg", sizes: "any", type: "image/svg+xml" }],
    };
}
