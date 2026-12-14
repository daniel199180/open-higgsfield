import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { authorizeRequest, limitRequest, readJsonBody } from "@/lib/api-security";
import { downloadPublicMedia } from "@/lib/media-download";

export const runtime = "nodejs";

// Return an actual file for the composer's multipart inputs, without saving it to the gallery.
export async function POST(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    const limited = await limitRequest("attachment-url", 20); if (limited) return limited;
    try {
        const body = await readJsonBody(req) as { url?: unknown };
        if (typeof body?.url !== "string" || !/^https:\/\//i.test(body.url)) throw new Error("Invalid URL");
        const { data, mimeType } = await downloadPublicMedia(body.url, 0, 20 * 1024 * 1024);
        if (!mimeType.startsWith("image/")) throw new Error("Invalid image");
        await sharp(data, { limitInputPixels: 40_000_000 }).metadata();
        return new NextResponse(new Uint8Array(data), { headers: {
            "Content-Type": mimeType, "Cache-Control": "private, no-store",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        } });
    } catch (error) {
        if (error instanceof Error && error.message === "ERR_MEDIA_TOO_LARGE") {
            return NextResponse.json({ error: "La imagen supera los 20 MB." }, { status: 413 });
        }
        return NextResponse.json({ error: "No se pudo abrir la imagen. Usa un enlace HTTPS público y directo a la imagen." }, { status: 400 });
    }
}
