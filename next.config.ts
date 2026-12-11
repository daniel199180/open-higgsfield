import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  distDir: process.env.OPEN_HIGGSFIELD_BUILD_DIR || ".next",
  output: process.env.VERCEL ? undefined : "standalone",
  agentRules: false,
  poweredByHeader: false,
  async redirects() {
    return ["en", "pt-BR"].map(locale => ({
      source: `/${locale}/:path*`,
      destination: "/es/:path*",
      permanent: true,
    }));
  },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
  serverExternalPackages: ["formidable", "sharp", "pg"],
};

export default withNextIntl(nextConfig);
