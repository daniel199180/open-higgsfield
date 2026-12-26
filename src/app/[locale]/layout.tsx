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
    applicationName: "OpenCreativity",
    authors: [{ name: "TechBe", url: "https://techbe.me" }],
    creator: "TechBe",
    robots: {
        index: false, follow: false, noarchive: true, nosnippet: true, noimageindex: true,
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
