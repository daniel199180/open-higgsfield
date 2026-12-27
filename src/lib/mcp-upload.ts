import "server-only";
import { z } from "zod";
import { saveUploadedPhoto } from "@/workflows/assets";
import { workflowStore } from "@/workflows/store";

const maxEncoded = 16 * 1024 * 1024; // 12 MiB of binary data
export const uploadSchema = z.strictObject({
    base64: z.string().min(4).max(maxEncoded + 32).describe("Base64 estándar o data URI de una imagen PNG, JPEG, WebP o AVIF de hasta 12 MiB."),
});

export class McpUploadError extends Error {}

// Permissions are separate from the asset. Identical images share storage but
// knowing an asset ID never grants a different MCP access to the file.
function grantKey(serverId: string, imageId: string) {
    return `mcp-upload:${serverId}:${imageId}`;
}

export async function requireUpload(serverId: string, imageId: string) {
    const grant = await workflowStore().read(grantKey(serverId, imageId));
    if (!grant) throw new McpUploadError("image_id desconocido. Usa upload_image en este mismo MCP.");
    return imageId;
}

export async function uploadImage(serverId: string, args: unknown) {
    const input = uploadSchema.safeParse(args);
    const encoded = input.success ? input.data.base64.replace(/^data:image\/(?:png|jpeg|webp|avif);base64,/i, "") : "";
    if (!encoded || encoded.length > maxEncoded || encoded.length % 4 || /[^a-zA-Z0-9+/=]/.test(encoded))
        throw new McpUploadError("Envía base64 válido de una imagen de hasta 12 MiB.");
    const data = Buffer.from(encoded, "base64");
    if (data.toString("base64") !== encoded) throw new McpUploadError("Base64 inválido.");
    // The same decoder and size limits as the gallery validate actual bytes,
    // strip metadata and keep transparency before granting access.
    const asset = await saveUploadedPhoto(data).catch(() => {
        throw new McpUploadError("No se pudo guardar la foto. Usa PNG, JPEG, WebP o AVIF de hasta 12 MiB y 40 megapíxeles. El PNG procesado debe pesar hasta 20 MiB.");
    });
    await workflowStore().transaction(docs => {
        docs.set(grantKey(serverId, asset.id), { mcpUploadId: asset.id, serverId });
    });
    return { image_id: asset.id, mime_type: asset.mime, bytes: asset.bytes };
}
