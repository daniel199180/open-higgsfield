import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
    return [
        { url: "https://openhiggs.techbe.me/es", changeFrequency: "weekly", priority: 1 },
    ];
}
