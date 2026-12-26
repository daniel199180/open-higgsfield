import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  distDir: process.env.OPEN_HIGGSFIELD_BUILD_DIR || ".next",
  output: process.env.VERCEL ? undefined : "standalone",
  agentRules: false,
  env: { NEXT_PUBLIC_APP_BUILD: Date.now().toString(36) },
  poweredByHeader: false,
  // Proxy clones multipart bodies before the API checks its own 32 MiB limit.
  // Keep one extra byte so an oversized chunked request can be rejected.
  experimental: { proxyClientMaxBodySize: 32 * 1024 * 1024 + 1 },
  async redirects() {
    return ["en", "pt-BR"].map(locale => ({
      source: `/${locale}/:path*`,
      destination: "/es/:path*",
      permanent: true,
    }));
  },
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      { source: "/:path*", headers: [
      { key: "X-Robots-Tag", value: "noindex, nofollow, noimageindex, noarchive, nosnippet" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
  serverExternalPackages: ["formidable", "sharp", "pg"],
};

export default withNextIntl(nextConfig);
