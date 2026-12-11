import test from "node:test";
import assert from "node:assert/strict";
import { brandIdentityPrompt } from "../src/social/brand";
import { compositionFormat, defaultComposition, compositionSchema, sourceMargins } from "../src/social/composition";
import { finalCarouselPrompt, validateCarouselProject } from "../src/social/carousel-server";
import type { BrandSystem, SocialProject } from "../src/social/types";
import { IMAGE_CAPABILITIES } from "../src/models/capabilities/image";
import { anglePrompt } from "../src/workflows/sales-angles";

const brand: BrandSystem = {
    id: "example", name: "Ejemplo", primaryColor: "#000000", secondaryColor: "#ffffff", accentColor: "#ff4444",
    headingFont: "Inter", bodyFont: "Inter", visualRules: "Estilo editorial", voice: "", createdAt: 1, updatedAt: 1,
};

test("old or disabled layouts keep the existing prompt, enabled layouts use one format and only real logos", () => {
    const original = brandIdentityPrompt(brand);
    assert.doesNotMatch(original, /Zona segura/);
    assert.equal(brandIdentityPrompt({ ...brand, composition: { ...defaultComposition, enabled: false } }, "4:5", "1:1"), original);
    const composition = { ...defaultComposition, alignment: "right", logo: "topLeft", distribution: "image", spacing: "airy", hierarchy: "strong", density: "minimal" } as const;
    const story = brandIdentityPrompt({ ...brand, composition }, "9:16");
    assert.match(story, /superior 14%, inferior 20%/);
    assert.match(story, /Estilo editorial/);
    assert.match(story, /amplio.*título destacado.*minimalista.*Derecha.*70% imagen/);
    assert.doesNotMatch(story, /Posición del logo/);
    assert.match(brandIdentityPrompt({ ...brand, composition, logoAssetIds: ["logo"] }, "16:9"), /izquierdo 6%.*Arriba a la izquierda/);
});

test("only complete, bounded composition settings are accepted", () => {
    assert.deepEqual(compositionSchema.parse(defaultComposition), defaultComposition);
    for (const top of [-1, 36, 12.5, "8", null]) {
        const margins = { ...defaultComposition.margins, "1:1": { ...defaultComposition.margins["1:1"], top } };
        assert.equal(compositionSchema.safeParse({ ...defaultComposition, margins }).success, false);
    }
    for (const invalid of [{ margins: {} }, { logo: "other" }, { enabled: 1 }, { extra: true }]) {
        assert.equal(compositionSchema.safeParse({ ...defaultComposition, ...invalid }).success, false);
    }
});

test("centered 4:5 cropping protects each edge independently in landscape and portrait sources", () => {
    const final = { top: 10, right: 15, bottom: 20, left: 5 };
    assert.deepEqual(sourceMargins(final, "1:1"), { top: 10, right: 22, bottom: 20, left: 14 });
    assert.deepEqual(sourceMargins(final, "2:3"), { top: 17, right: 15, bottom: 25, left: 5 });
    for (const ratio of ["4:5", "auto", ""]) assert.deepEqual(sourceMargins(final, ratio), final);
    assert.equal(compositionFormat("portrait_4_5"), "4:5");
    assert.equal(compositionFormat("1080x1920"), "9:16");
    assert.equal(compositionFormat("3:2"), "16:9");
    assert.equal(compositionFormat("auto"), "1:1");
});

test("carousel preflight measures the exact crop-aware prompt sent for each page", () => {
    const base = IMAGE_CAPABILITIES.v1__ai__text_to_image__flux_2_klein;
    const model = { ...base, size_ui: undefined, aspect_ratio: { options: [["1:1", "1:1"] as [string, string]], default: ["1:1", "1:1"] as [string, string] }, custom_fields: [] };
    const project: SocialProject = {
        id: "p", name: "Demo", brandId: brand.id, format: "carousel", language: "Español", brief: "Presentación",
        aspectRatio: "4:5", modelId: model.id, slideCount: 2, taskIds: [], status: "draft", createdAt: 1, updatedAt: 1,
        slides: ["Inicio", "Cierre"].map(id => ({ id, role: id, title: id, body: "", visualPrompt: "", taskIds: [] })),
    };
    const styled = { ...brand, composition: defaultComposition };
    const prompts = project.slides!.map(slide => finalCarouselPrompt(project, slide.id, styled, model));
    prompts.forEach(prompt => assert.match(prompt, /izquierdo 17% y derecho 17%/));
    const length = Math.max(...prompts.map(prompt => prompt.length));
    assert.equal(validateCarouselProject(project, styled, { ...model, prompt_max: length }).longestPromptLength, length);
    assert.throws(() => validateCarouselProject(project, styled, { ...model, prompt_max: length - 1 }), /supera el límite/);
});

test("each sales angle adaptation receives its own margin instructions", () => {
    const angle = { id: "demo", text: "Ejemplo", modelId: "m", formatField: "aspect_ratio" as const, format: "1:1" };
    const styled = { ...brand, composition: defaultComposition };
    assert.match(anglePrompt("Demo", angle, styled), /superior 8%, inferior 8%/);
    assert.match(anglePrompt("Demo", angle, styled, "9:16"), /superior 14%, inferior 20%/);
});
