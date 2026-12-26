import { previewResponse, previewSize } from "@/lib/image-preview";
import { authorizeRequest } from "@/lib/api-security";
import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs";
import mime from "mime-types";
import { STORAGE_ROOT } from "@/lib/storage-paths";

const UPLOADS_DIR = path.join(STORAGE_ROOT, "uploads");

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const denied = await authorizeRequest(req); if (denied) return denied;
  const { filename } = await params;
  // Prevent path traversal
  const safe = path.basename(filename);
  const filePath = path.join(UPLOADS_DIR, safe);

  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const mimeType = mime.lookup(filePath) || "application/octet-stream";
  const size = previewSize(req.nextUrl.searchParams);
  if (size && mimeType.startsWith("image/")) {
    try { return await previewResponse("upload:" + safe, () => fs.promises.readFile(filePath), size); }
    catch { return NextResponse.json({ error: "Vista previa no disponible." }, { status: 404 }); }
  }
  const buf = await fs.promises.readFile(filePath);

  return new NextResponse(buf, {
    headers: {
      "Content-Type": mimeType,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": /^(image\/(png|jpeg|gif|webp|avif)|video\/|audio\/)/.test(mimeType) ? "inline" : "attachment",
    },
  });
}
