import "server-only";
import { requireUpload, uploadImage, uploadSchema } from "./mcp-upload";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { workflowStore } from "@/workflows/store";
import { saveInputLocally } from "@/lib/upload";
import { saveAsset } from "@/workflows/assets";
import { importGalleryImage } from "@/workflows/gallery-import";
import { downloadPublicMedia } from "./media-download";
import { getTask, initStore } from "./task-store";
import { taskBelongsToServer } from "./mcp-runtime";
import type { McpServerConfig } from "./mcp-server-store";
import { brandIdentityPrompt, MAX_BRAND_LOGOS } from "@/social/brand";
import {
  characterIdentityPrompt,
  MAX_CHARACTER_REFERENCES,
} from "@/social/characters";
import { brandForGeneration } from "@/social/visual-references";
import {
  attachBrandImageReferences,
  attachCharacterImageReferences,
} from "@/social/references";
import type { Character, BrandSystem } from "@/social/types";
import type { ImageModelCapability } from "@/models/capabilities/image";
import type { ModelCapabilities } from "@/models/capabilities/types";
import { providerImageReference } from "./image-reference";
import { normalizeImageReference } from "./media-upload";
import type { CanonicalMediaInputs, CanonicalParams } from "@/models/canonical";

type Owned = { mcpOwnerId?: string };
type Server = Pick<McpServerConfig, "id" | "sharedLibrary">;
const photo = z.union([
  z.strictObject({ image_id: z.uuid() }),
  z.strictObject({
    task_id: z.string().regex(/^[\w-]{1,100}$/),
    index: z.number().int().min(0).max(9).optional(),
  }),
  z.strictObject({ url: z.string().url().startsWith("https://").max(2000) }),
]);
const name = z.string().trim().min(1).max(80);
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const visual_rules = z.string().trim().max(1000).optional();
const schemas = {
  upload_image: uploadSchema,
  list_characters: z.strictObject({}),
  list_design_systems: z.strictObject({}),
  create_character: z.strictObject({
    name,
    description: z.string().trim().min(10).max(1200),
    visual_rules,
    references: z.array(photo).min(1).max(MAX_CHARACTER_REFERENCES),
    design_system_id: z.uuid().optional(),
  }),
  create_design_system: z.strictObject({
    name,
    primary_color: color,
    secondary_color: color,
    accent_color: color,
    heading_font: name.optional(),
    body_font: name.optional(),
    voice: z.string().max(500).optional(),
    visual_rules,
    negative_prompt: z.string().max(2000).optional(),
    logos: z.array(photo).max(MAX_BRAND_LOGOS).optional(),
  }),
};
const descriptions = {
  upload_image: "Sube una foto a la galería sin URL. Envía base64 real del archivo, nunca una ruta. Devuelve image_id reutilizable en este MCP para generar imágenes y videos, personajes y logos.",
  list_characters: "Lista personajes disponibles para character_id.",
  list_design_systems:
    "Lista sistemas de diseño disponibles para design_system_id.",
  create_character:
    "Guarda un personaje. La primera referencia es la portada. Usa image_id de upload_image, URL HTTPS o task_id de este MCP.",
  create_design_system:
    "Crea un sistema de diseño con colores hexadecimales, fuentes, voz, reglas y logos opcionales mediante image_id de upload_image, task_id o URL HTTPS.",
};
export const libraryTools = Object.entries(schemas).map(([name, schema]) => ({
  name,
  description: descriptions[name as keyof typeof descriptions],
  inputSchema: z.toJSONSchema(schema, { target: "draft-7" }),
}));
function allowed(server: Server, item?: Owned) {
  return (
    item && (item.mcpOwnerId === server.id || server.sharedLibrary === true)
  );
}
async function importPhotos(server: Server, inputs: z.infer<typeof photo>[]) {
  const ids: string[] = [];
  for (const ref of inputs) {
    if ("image_id" in ref) {
      ids.push(await requireUpload(server.id, ref.image_id));
    } else if ("url" in ref) {
      const file = await downloadPublicMedia(ref.url, 0, 12 * 1024 * 1024);
      if (!file.mimeType.startsWith("image/")) throw new Error("invalid image");
      ids.push((await saveAsset(file.data, "image")).id);
    } else {
      await initStore();
      const task = getTask(ref.task_id);
      if (!task || !taskBelongsToServer(task, server.id))
        throw new Error("unknown task");
      ids.push(
        (await importGalleryImage(`task:${ref.task_id}:${ref.index ?? 0}`)).id,
      );
    }
  }
  return [...new Set(ids)];
}

export async function callLibrary(server: Server, tool: string, args: unknown) {
  if (tool === "upload_image") return { ...await uploadImage(server.id, args) };
  const store = workflowStore();
  if (tool === "list_characters") {
    schemas.list_characters.parse(args ?? {});
    return {
      characters: (await store.list<Character & Owned>("character:"))
        .filter((c) => !c.archivedAt && allowed(server, c))
        .map((c) => ({
          character_id: c.id,
          name: c.name,
          description: c.description,
        })),
    };
  }
  if (tool === "list_design_systems") {
    schemas.list_design_systems.parse(args ?? {});
    return {
      design_systems: (await store.list<BrandSystem & Owned>("brand:"))
        .filter((b) => allowed(server, b))
        .map((b) => ({
          design_system_id: b.id,
          name: b.name,
          colors: [b.primaryColor, b.secondaryColor, b.accentColor],
        })),
    };
  }
  const id = randomUUID(),
    now = Date.now();
  const base = { id, mcpOwnerId: server.id, createdAt: now, updatedAt: now };
  if (tool === "create_character") {
    const input = schemas.create_character.parse(args);
    const refs = await importPhotos(server, input.references);
    const character: Character & Owned = {
      ...base,
      name: input.name,
      description: input.description,
      visualRules: input.visual_rules ?? "",
      version: 1,
      brandId: input.design_system_id,
      referenceAssetIds: refs,
      coverAssetId: refs[0],
    };
    await store.transaction((docs) => {
      if (
        input.design_system_id &&
        !allowed(
          server,
          docs.get("brand:" + input.design_system_id) as BrandSystem & Owned,
        )
      )
        throw new Error("unknown brand");
      if (
        [...docs.keys()].filter((k) => k.startsWith("character:")).length >= 200
      )
        throw new Error("limit");
      docs.set("character:" + id, character);
    });
    return { character_id: id, name: character.name };
  }
  if (tool !== "create_design_system") throw new Error("unknown tool");
  const input = schemas.create_design_system.parse(args);
  const logos = await importPhotos(server, input.logos ?? []);
  const brand: BrandSystem & Owned = {
    ...base,
    name: input.name,
    primaryColor: input.primary_color,
    secondaryColor: input.secondary_color,
    accentColor: input.accent_color,
    headingFont: input.heading_font ?? "Inter",
    bodyFont: input.body_font ?? "Inter",
    voice: input.voice ?? "",
    visualRules: input.visual_rules ?? "",
    negativePrompt: input.negative_prompt,
    logoAssetIds: logos,
    logoAssetId: logos[0],
  };
  await store.transaction((docs) => {
    if ([...docs.keys()].filter((k) => k.startsWith("brand:")).length >= 50)
      throw new Error("limit");
    docs.set("brand:" + id, brand);
  });
  return { design_system_id: id, name: brand.name };
}

export async function applyLibrary(
  server: Server,
  input: { character_id?: string; design_system_id?: string },
  cap: ModelCapabilities,
  params: CanonicalParams,
  media: CanonicalMediaInputs,
  video: boolean,
  slotLocalUrls?: Record<string, string[]>,
) {
  if (!input.character_id && !input.design_system_id) return;
  const form = new FormData();
  const prompts = [params.prompt];
  const slots = cap.media_slots.filter(
    (s) =>
      s.kind === "image" && (!video || s.type === "reference" || s.multiple),
  );
  const model = { ...cap, media_slots: slots } as ImageModelCapability;
  if (input.design_system_id) {
    const saved = await workflowStore().read<BrandSystem & Owned>(
      "brand:" + input.design_system_id,
    );
    if (!saved || !allowed(server, saved)) throw new Error("unknown brand");
    const brand = brandForGeneration(saved, video ? undefined : "post");
    prompts.push(brandIdentityPrompt(brand, params.aspect_ratio));
    await attachBrandImageReferences(form, model, brand);
  }
  if (input.character_id) {
    const saved = await workflowStore().read<Character & Owned>(
      "character:" + input.character_id,
    );
    if (!saved || saved.archivedAt || !allowed(server, saved))
      throw new Error("unknown character");
    prompts.push(characterIdentityPrompt(saved));
    await attachCharacterImageReferences(form, model, saved);
  }
  params.prompt = prompts.join("\n\n");
  if (params.prompt.length > (cap.prompt_max ?? 20000))
    throw new Error("prompt limit");
  for (const key of new Set(form.keys())) {
    const slot = slots.find((s) => "slot_" + s.id === key);
    const files = form.getAll(key);
    if (
      !slot ||
      (!slot.multiple && (media.images?.[slot.id] || files.length > 1)) ||
      files.length + (media.reference_images?.length ?? 0) >
        (slot.maxItems ?? 14)
    )
      throw new Error("reference limit");
    const converted: string[] = [];
    for (const file of files) {
      if (!(file instanceof File)) throw new Error("invalid file");
      const normalized = await normalizeImageReference(
        Buffer.from(await file.arrayBuffer()),
      );
      const url = await providerImageReference(
        cap.provider,
        normalized.data,
        normalized.mimeType,
        cap.provider_model_id,
      );
      if (slotLocalUrls) (slotLocalUrls[slot.id] ??= []).push(await saveInputLocally(normalized.data, normalized.extension));
      converted.push(url);
    }
    if (video) (media.reference_images ??= []).push(...converted);
    else
      (media.images ??= {})[slot.id] = slot.multiple
        ? (converted as unknown as string)
        : converted[0];
  }
}
