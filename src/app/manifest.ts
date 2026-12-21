import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: "OpenCreativity - Estudio de imágenes y videos con IA",
        short_name: "OpenCreativity",
        description: "Estudio de código abierto para generar imágenes y videos con distintos proveedores de IA.",
        lang: "es",
        id: "/es",
        scope: "/",
        start_url: "/es",
        display: "standalone",
        background_color: "#000000",
        theme_color: "#000000",
        icons: [
            { src: "/app-192.png", sizes: "192x192", type: "image/png" },
            { src: "/app-512.png", sizes: "512x512", type: "image/png" },
            { src: "/app-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    };
}
