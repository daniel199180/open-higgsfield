import assert from "node:assert/strict";
import test from "node:test";
import { brandIdentityPrompt, brandImageAssetIds } from "../src/social/brand";
import { brandForGeneration, referenceSchema } from "../src/social/visual-references";
import type { BrandSystem } from "../src/social/types";

const brand: BrandSystem = {
    id: "demo", name: "Marca", primaryColor: "#000000", secondaryColor: "#ffffff", accentColor: "#ff0000",
    headingFont: "Inter", bodyFont: "Inter", voice: "Clara", createdAt: 1, updatedAt: 2,
    visualRules: "Fondo claro. Usa @vieja para el color.\nInspírate en @portada. Siempre deja aire.",
    references: [
        { name: "base", assetId: "1" },
        { name: "vieja", assetId: "2", enabled: false, keep: "NO ENVIAR" },
        { name: "portada", assetId: "3", priority: "high", applyTo: "carousel", category: "layout", influence: 85, keep: "Ritmo", ignore: "Ofertas" },
        { name: "educacion", assetId: "4", applyTo: "educational", approved: true },
        { name: "venta", assetId: "5", applyTo: "sales" },
        { name: "post", assetId: "6", applyTo: "post" },
    ],
};
test("reference selection keeps legacy images, isolates usage, and does not mutate saved rules", () => {
    const original = structuredClone(brand);
    const post = brandForGeneration(brand, "post");
    assert.deepEqual(brandImageAssetIds(post), ["1", "6"]);
    assert.deepEqual(brandImageAssetIds(brandForGeneration(brand, "post", "educational")), ["1", "4", "6"]);
    assert.deepEqual(brandImageAssetIds(brandForGeneration(brand, "sales")), ["1", "5"]);
    assert.deepEqual(brandImageAssetIds(brandForGeneration(brand, "video")), []);
    assert.doesNotMatch(brandIdentityPrompt(post), /@vieja|@portada|@educacion|NO ENVIAR/);
    assert.match(brandIdentityPrompt(post), /Fondo claro\.\s+Siempre deja aire/);
    const carousel = brandForGeneration(brand, "carousel", "educational");
    assert.deepEqual(brandImageAssetIds(carousel), ["3", "1", "4"]);
    assert.match(brandIdentityPrompt(carousel), /@portada: .*Composición y márgenes.*alta.*85%.*Ritmo.*Ofertas/);
    assert.deepEqual(brand, original);
});

test("references reject malformed options and keep old entries intact", () => {
    const legacy = { name: "arte", assetId: crypto.randomUUID() };
    assert.deepEqual(referenceSchema.parse(legacy), legacy);
    for (const patch of [{ priority: "false" }, { category: "other" }, { enabled: 0 }, { influence: 101 }, { influence: 0 }, { ignore: "a".repeat(201) }, { applyTo: "none" }]) {
        assert.equal(referenceSchema.safeParse({ ...legacy, ...patch }).success, false);
    }
});
