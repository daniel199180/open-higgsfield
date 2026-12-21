import type { Metadata } from "next";
import { Manrope, Space_Grotesk } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { TooltipProvider } from "@/components/ui/tooltip";
import "@/app/globals.css";
import { headers } from "next/headers";

const manrope = Manrope({
    subsets: ["latin"],
    variable: "--font-manrope",
    weight: ["400", "500", "600", "700", "800"],
});

const spaceGrotesk = Space_Grotesk({
    subsets: ["latin"],
    variable: "--font-space-grotesk",
    weight: ["500", "700"],
});

export const metadata: Metadata = {
    metadataBase: new URL(process.env.OPEN_HIGGSFIELD_APP_ORIGIN || "http://localhost:3000"),
    title: {
        default: "OpenCreativity",
        template: "%s | OpenCreativity",
    },
    description: "Estudio de código abierto para generar imágenes y videos con IA usando Freepik, Gemini, Vertex AI y Vercel AI Gateway.",
    keywords: ["generador de imágenes con IA", "generador de videos con IA", "estudio de código abierto", "OpenCreativity", "Gemini", "Veo", "Vertex AI", "Vercel AI Gateway", "Freepik", "Flux", "Kling"],
    authors: [{ name: "TechBe", url: "https://techbe.me" }],
    creator: "TechBe",
    applicationName: "OpenCreativity",
    alternates: {
        canonical: "/es",
        languages: {
            es: "/es",
        },
    },
    openGraph: {
        type: "website",
        url: "/es",
        siteName: "OpenCreativity",
        title: "OpenCreativity",
        description: "Genera imágenes y videos con distintos proveedores de IA desde un solo estudio.",
        images: [{ url: "/opencreativity.png", width: 1200, height: 630, alt: "Estudio de imágenes y videos con IA de OpenCreativity" }],
    },
    twitter: {
        card: "summary_large_image",
        title: "OpenCreativity",
        description: "Genera imágenes y videos con distintos proveedores de IA desde un solo estudio.",
        images: ["/opencreativity.png"],
    },
    appleWebApp: { capable: true, title: "OpenCreativity", statusBarStyle: "black" },
    icons: { icon: "/opencreativity.svg", apple: { url: "/app-180.png", sizes: "180x180", type: "image/png" } },
};

export default async function LocaleLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    await headers(); // Per-request CSP nonce; do not statically cache this document.
    const messages = await getMessages();

    return (
        <html lang="es" className="dark" suppressHydrationWarning>
            <body className={`${manrope.variable} ${spaceGrotesk.variable}`}>
                <NextIntlClientProvider messages={messages}>
                    <TooltipProvider>{children}</TooltipProvider>
                </NextIntlClientProvider>
            </body>
        </html>
    );
}
