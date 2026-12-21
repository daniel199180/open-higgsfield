import { NextRequest, NextResponse } from "next/server";
import { referenceFields, referenceSchema } from "@/social/visual-references";
import { importGalleryImage } from "@/workflows/gallery-import";
import { compositionSchema } from "@/social/composition";
import { z } from "zod";
import crypto from "node:crypto";
import { authorizeRequest, limitRequest, readLimitedBody } from "@/lib/api-security";
import { workflowStore } from "@/workflows/store";
import { WorkflowError, type Asset } from "@/workflows/types";
import type { BrandSystem, SocialProject } from "@/social/types";
import { brandLogoAssetIds, brandMentionTokens, MAX_BRAND_LOGOS, MAX_BRAND_PALETTE_COLORS, MAX_BRAND_REFERENCES, MAX_BRAND_TYPOGRAPHIES } from "@/social/brand";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const brandSchema = z.object({
    mcpOwnerId: z.string().optional().transform(() => undefined),
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(80),
    primaryColor: z.string().regex(/^#[\da-fA-F]{6}$/),
    secondaryColor: z.string().regex(/^#[\da-fA-F]{6}$/),
    accentColor: z.string().regex(/^#[\da-fA-F]{6}$/),
    headingFont: z.string().trim().min(1).max(80),
    headingFontWeight: z.number().int().min(100).max(900).optional(),
    headingFontItalic: z.boolean().optional(),
    subheadingFont: z.string().trim().min(1).max(80).optional(),
    subheadingFontWeight: z.number().int().min(100).max(900).optional(),
    subheadingFontItalic: z.boolean().optional(),
    bodyFont: z.string().trim().min(1).max(80),
    bodyFontWeight: z.number().int().min(100).max(900).optional(),
    bodyFontItalic: z.boolean().optional(),
    secondaryBodyFont: z.string().trim().min(1).max(80).optional(),
    secondaryBodyFontWeight: z.number().int().min(100).max(900).optional(),
    secondaryBodyFontItalic: z.boolean().optional(),
    paletteColors: z.array(z.object({ id: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(80), color: z.string().regex(/^#[\da-fA-F]{6}$/) }).strict()).max(MAX_BRAND_PALETTE_COLORS).optional(),
    additionalTypographies: z.array(z.object({ id: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(80), family: z.string().trim().min(1).max(80), weight: z.number().int().min(100).max(900), italic: z.boolean().optional() }).strict()).max(MAX_BRAND_TYPOGRAPHIES).optional(),
    voice: z.string().trim().max(500),
    visualRules: z.string().trim().max(1000),
    composition: compositionSchema.optional(),
    negativePrompt: z.string().trim().max(2000).optional(),
    references: z.array(referenceSchema).max(MAX_BRAND_REFERENCES).optional(),
    logoAssetId: z.uuid().optional(),
    logoAssetIds: z.array(z.uuid()).max(MAX_BRAND_LOGOS).optional(),
    logoVectorAssetId: z.uuid().optional(),
}).strict();
const commandSchema = z.discriminatedUnion("action", [
    z.object({ action: z.literal("save-brand"), brand: brandSchema, expectedUpdatedAt: z.number().int().optional() }).strict(),
    z.strictObject({ action: z.literal("save-gallery-reference"), brandId: z.uuid(), galleryImageId: z.string().regex(/^task:[a-zA-Z0-9_-]{1,100}:(0|[1-9]\d{0,3})$/), reference: referenceFields }),
    z.object({ action: z.literal("duplicate-brand"), id: z.uuid() }).strict(),
    z.object({ action: z.literal("delete-brand"), id: z.uuid() }).strict(),
    z.object({ action: z.literal("save-project"), project: z.object({
        id: z.uuid().optional(), name: z.string().trim().min(1).max(100), brandId: z.uuid(),
        format: z.enum(["post-square", "post-portrait", "story", "carousel"]),
        language: z.literal("Español"),
        brief: z.string().trim().min(5).max(2000), modelId: z.string().min(1).max(500),
        slideCount: z.number().int().min(1).max(10), taskIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{6,100}$/)).max(10),
        status: z.enum(["draft", "generating", "completed", "partial"]),
    }).strict() }).strict(),
]);

export async function GET(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    try {
        const store = workflowStore();
        const [brands, projects, assets] = await Promise.all([
            store.list<BrandSystem>("brand:"), store.list<SocialProject>("social:"),
            req.nextUrl.searchParams.get("includeAssets") === "0" ? Promise.resolve([] as Asset[]) : store.list<Asset>("asset:"),
        ]);
        return NextResponse.json({
            brands: brands.sort((a, b) => b.updatedAt - a.updatedAt),
            projects: projects.sort((a, b) => b.updatedAt - a.updatedAt),
            assets: assets.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
            storage: process.env.WORKFLOWS_DATABASE_URL ? "PostgreSQL" : "SQLite local",
        }, { headers: { "Cache-Control": "no-store" } });
    } catch { return NextResponse.json({ error: "No se pudieron cargar las marcas y proyectos." }, { status: 500 }); }
}

export async function POST(req: NextRequest) {
    const denied = await authorizeRequest(req); if (denied) return denied;
    const limited = await limitRequest("social-design", 60); if (limited) return limited;
    try {
        if (!req.headers.get("content-type")?.startsWith("application/json")) throw new WorkflowError("Envía JSON.");
        const input = commandSchema.parse(JSON.parse(Buffer.from(await readLimitedBody(req, 32 * 1024)).toString("utf8")));
        const store = workflowStore();
        if (input.action === "save-gallery-reference") {
            const limited = await limitRequest("workflow-upload", 12); if (limited) return limited;
            const key = `brand:${input.brandId}`;
            const validate = (brand?: BrandSystem) => {
                if (!brand) throw new WorkflowError("No se encontró el sistema de diseño.", 404);
                if ((brand.references?.length ?? 0) >= MAX_BRAND_REFERENCES) throw new WorkflowError(`Esta marca ya tiene ${MAX_BRAND_REFERENCES} referencias. Quita una para añadir otra.`, 409);
                if (brandMentionTokens(brand).includes(input.reference.name)) throw new WorkflowError("Ya se usa ese nombre en la marca. Elige otro.", 409);
                return brand;
            };
            validate(await store.read<BrandSystem>(key));
            const asset = await importGalleryImage(input.galleryImageId);
            const brand = await store.transaction(docs => {
                // Re-read after the image copy so concurrent edits are never overwritten.
                const current = validate(docs.get(key) as BrandSystem | undefined);
                const references = [...(current.references ?? []), { ...input.reference, assetId: asset.id, approved: input.reference.approved ?? true }];
                const next = { ...current, references, updatedAt: Math.max(Date.now(), current.updatedAt + 1) };
                docs.set(key, next);
                return next;
            });
            return NextResponse.json({ brand }, { status: 201 });
        }
        if (input.action === "save-brand") {
            const saved = await store.transaction(docs => {
                const previous = input.brand.id ? docs.get(`brand:${input.brand.id}`) as BrandSystem | undefined : undefined;
                if (input.brand.id && !previous) throw new WorkflowError("No se encontró el sistema de diseño.", 404);
                if (previous && input.expectedUpdatedAt !== undefined && previous.updatedAt !== input.expectedUpdatedAt) {
                    throw new WorkflowError("La marca cambió en otra ventana. Vuelve a abrirla desde la biblioteca antes de guardar.", 409);
                }
                const references = input.brand.references?.map(reference => ({
                    ...previous?.references?.find(item => item.assetId === reference.assetId), ...reference,
                })) ?? previous?.references ?? [];
                const paletteColors = input.brand.paletteColors ?? previous?.paletteColors ?? [];
                const additionalTypographies = input.brand.additionalTypographies ?? previous?.additionalTypographies ?? [];
                if (new Set(references.map(item => item.name)).size !== references.length) throw new WorkflowError("Cada referencia debe tener un nombre único.");
                for (const reference of references) {
                    if ((docs.get(`asset:${reference.assetId}`) as Asset | undefined)?.kind !== "image") throw new WorkflowError(`Vuelve a subir la referencia @${reference.name}.`);
                }
                const logoAssetIds = brandLogoAssetIds(input.brand);
                const reserved = new Set(brandMentionTokens({ ...input.brand, references: [], logoAssetIds }));
                if (references.some(item => reserved.has(item.name) && !previous?.references?.some(old => old.name === item.name))) throw new WorkflowError("El nombre de una referencia coincide con otro elemento de la marca.");
                const mentions = [...input.brand.visualRules.matchAll(/@([a-z][a-z0-9_-]*)/gi)].map(match => match[1]);
                const mentionTokens = new Set(brandMentionTokens({ ...input.brand, references, logoAssetIds }));
                if (mentions.some(name => !mentionTokens.has(name.toLowerCase()))) throw new WorkflowError("Hay menciones en las reglas visuales que no corresponden a un texto, color, referencia o logo disponible. Corrígelas antes de guardar.");
                if (logoAssetIds.length > MAX_BRAND_LOGOS) throw new WorkflowError(`Puedes guardar hasta ${MAX_BRAND_LOGOS} logos por sistema de diseño.`);
                for (const id of logoAssetIds) {
                    const asset = docs.get(`asset:${id}`) as Asset | undefined;
                    if (asset?.kind !== "image") throw new WorkflowError("Vuelve a subir los logos que ya no están disponibles.");
                }
                if (input.brand.logoVectorAssetId) {
                    const vector = docs.get(`asset:${input.brand.logoVectorAssetId}`) as Asset | undefined;
                    if (vector?.kind !== "vector") throw new WorkflowError("El SVG seleccionado ya no está disponible.");
                }
                if (!previous && [...docs.keys()].filter(key => key.startsWith("brand:")).length >= 50) throw new WorkflowError("Alcanzaste el límite de sistemas de diseño.", 409);
                const now = Date.now();
                const brand: BrandSystem = { ...input.brand, mcpOwnerId: previous?.mcpOwnerId, references, paletteColors, additionalTypographies, negativePrompt: input.brand.negativePrompt ?? previous?.negativePrompt ?? "", logoAssetIds, logoAssetId: logoAssetIds[0], id: previous?.id ?? crypto.randomUUID(), createdAt: previous?.createdAt ?? now, updatedAt: now };
                brand.composition = input.brand.composition ?? previous?.composition;
                brand.subheadingFont = input.brand.subheadingFont ?? previous?.subheadingFont ?? input.brand.headingFont;
                brand.secondaryBodyFont = input.brand.secondaryBodyFont ?? previous?.secondaryBodyFont ?? input.brand.bodyFont;
                brand.headingFontWeight = input.brand.headingFontWeight ?? previous?.headingFontWeight ?? 700;
                brand.subheadingFontWeight = input.brand.subheadingFontWeight ?? previous?.subheadingFontWeight ?? 600;
                brand.bodyFontWeight = input.brand.bodyFontWeight ?? previous?.bodyFontWeight ?? 400;
                brand.secondaryBodyFontWeight = input.brand.secondaryBodyFontWeight ?? previous?.secondaryBodyFontWeight ?? 400;
                brand.headingFontItalic = input.brand.headingFontItalic ?? previous?.headingFontItalic ?? false;
                brand.subheadingFontItalic = input.brand.subheadingFontItalic ?? previous?.subheadingFontItalic ?? false;
                brand.bodyFontItalic = input.brand.bodyFontItalic ?? previous?.bodyFontItalic ?? false;
                brand.secondaryBodyFontItalic = input.brand.secondaryBodyFontItalic ?? previous?.secondaryBodyFontItalic ?? false;
                docs.set(`brand:${brand.id}`, brand);
                return brand;
            });
            return NextResponse.json({ brand: saved });
        }
        if (input.action === "delete-brand") {
            await store.transaction(docs => {
                if (!docs.has(`brand:${input.id}`)) throw new WorkflowError("No se encontró el sistema de diseño.", 404);
                if ([...docs.values()].some(value => "brandId" in value && value.brandId === input.id)) throw new WorkflowError("Esta marca tiene proyectos o logos vinculados. Puedes editarla, pero no eliminarla.", 409);
                docs.delete(`brand:${input.id}`);
            });
            return NextResponse.json({ ok: true });
        }
        if (input.action === "duplicate-brand") {
            const saved = await store.transaction(docs => {
                const original = docs.get(`brand:${input.id}`) as BrandSystem | undefined;
                if (!original) throw new WorkflowError("No se encontró el sistema de diseño.", 404);
                if ([...docs.keys()].filter(key => key.startsWith("brand:")).length >= 50) throw new WorkflowError("Alcanzaste el límite de sistemas de diseño.", 409);
                const suffix = " (copia)";
                const name = original.name.length + suffix.length <= 80 ? `${original.name}${suffix}` : `${original.name.slice(0, 80 - suffix.length)}${suffix}`;
                const now = Date.now();
                const duplicate: BrandSystem = {
                    ...original,
                    mcpOwnerId: undefined,
                    id: crypto.randomUUID(),
                    name,
                    references: original.references?.map(reference => ({ ...reference })),
                    logoAssetIds: original.logoAssetIds ? [...original.logoAssetIds] : undefined,
                    createdAt: now,
                    updatedAt: now,
                };
                docs.set(`brand:${duplicate.id}`, duplicate);
                return duplicate;
            });
            return NextResponse.json({ brand: saved }, { status: 201 });
        }
        if (input.project.format === "carousel" && input.project.slideCount < 2) throw new WorkflowError("Un carrusel necesita al menos dos diapositivas.");
        if (input.project.taskIds.length > input.project.slideCount) throw new WorkflowError("El proyecto contiene más tareas que diapositivas.");
        const saved = await store.transaction(docs => {
            if (!docs.has(`brand:${input.project.brandId}`)) throw new WorkflowError("Selecciona un sistema de diseño válido.");
            const previous = input.project.id ? docs.get(`social:${input.project.id}`) as SocialProject | undefined : undefined;
            if (input.project.id && !previous) throw new WorkflowError("No se encontró el proyecto.", 404);
            if (!previous && [...docs.keys()].filter(key => key.startsWith("social:")).length >= 500) throw new WorkflowError("El historial de proyectos está lleno.", 409);
            const now = Date.now();
            const project: SocialProject = { ...input.project, id: previous?.id ?? crypto.randomUUID(), createdAt: previous?.createdAt ?? now, updatedAt: now };
            docs.set(`social:${project.id}`, project);
            return project;
        });
        return NextResponse.json({ project: saved });
    } catch (error) {
        if (error instanceof z.ZodError) return NextResponse.json({ error: "Revisa los campos del formulario." }, { status: 400 });
        const status = error instanceof WorkflowError ? error.status : 500;
        return NextResponse.json({ error: error instanceof WorkflowError ? error.message : "No se pudo guardar el cambio." }, { status, headers: { "Cache-Control": "no-store" } });
    }
}
