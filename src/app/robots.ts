import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
    // Crawlers must be able to see noindex on the public entry page.
    // Private media still requires a session or a valid expiring signature.
    return { rules: { userAgent: "*", disallow: "/api/" } };
}
