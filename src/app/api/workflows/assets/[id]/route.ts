import { NextRequest, NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/api-security";
import { previewResponse, previewSize } from "@/lib/image-preview";
import { assetSource } from "@/workflows/assets";
import { workflowError } from "@/workflows/http";

export const runtime = "nodejs";
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    try {
        const { asset, load } = await assetSource((await params).id);
        const preview = previewSize(req.nextUrl.searchParams);
        if (preview) {
            if (asset.kind !== "image") return NextResponse.json({ error: "Se requiere una imagen." }, { status: 400 });
            return await previewResponse(`asset:${asset.id}:${asset.createdAt}`, load, preview);
        }
        const data = await load();
        const extension = asset.mime === "video/mp4" ? "mp4" : asset.mime === "video/webm" ? "webm" : asset.mime === "image/svg+xml" ? "svg" : asset.mime === "audio/mpeg" ? "mp3" : asset.mime === "audio/wav" ? "wav" : "png";
        const headers: Record<string, string> = {
            "Content-Type": asset.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox", "Accept-Ranges": "bytes",
            "Content-Disposition": `${asset.kind === "vector" || req.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${asset.id}.${extension}"`,
        };
        const range = req.headers.get("range");
        if (range) {
            const match = /^bytes=(\d+)-(\d*)$/.exec(range);
            const start = match ? Number(match[1]) : -1, end = match?.[2] ? Number(match[2]) : data.length - 1;
            if (start < 0 || start > end || end >= data.length) return new NextResponse(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${data.length}` } });
            return new NextResponse(data.subarray(start, end + 1), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${data.length}`, "Content-Length": String(end - start + 1) } });
        }
        return new NextResponse(data, { headers: { ...headers, "Content-Length": String(data.length) } });
    } catch (error) { return workflowError(error); }
}
