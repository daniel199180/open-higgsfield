import assert from "node:assert/strict";
import test from "node:test";
import type { AnyTask } from "../src/types";
import { originalGenerationPrompt, promptHistoryPage } from "../src/lib/prompt-history";

function task(id: number, prompt: string, media_type: "image" | "video" = "image", reuse_state?: Record<string, unknown>): AnyTask {
    return { task_id: String(id), created_at: new Date(id * 1000).toISOString(), model_id: "test", prompt, media_type, reuse_state };
}

test("reuses the original brief, keeps legacy prompts, and groups repeated formats per medium", () => {
    const tasks = [
        task(1, "Producto"), task(2, "Producto\n\nMarca", "image", { original_prompt: "Producto" }),
        task(3, "Producto", "video"), task(4, "Imagen subida", "image", { edit_uploaded_source: true }),
        task(5, "Capa", "image", { layer_set: {} }), task(6, "Captura", "image", { editor_internal: true }),
        task(7, "Texto técnico", "image", { edit_instruction: "Cambia el color" }),
        task(8, "Marca sola", "image", { original_prompt: "" }),
    ];
    assert.deepEqual(promptHistoryPage(tasks, "", "", 1).entries.map(e => e.id), ["7", "3", "2"]);
    assert.deepEqual(promptHistoryPage(tasks, "image", "PRODUCTO", 1).entries.map(e => e.prompt), ["Producto"]);
    assert.equal(originalGenerationPrompt("Producto\n\nReglas", "Producto"), "Producto");
    assert.equal(originalGenerationPrompt("Producto  \r\n\r\nReglas", "Producto"), "Producto");
    assert.equal(originalGenerationPrompt("Producto distinto", "Producto"), "Producto distinto");
    assert.equal(originalGenerationPrompt("Propuesta nueva\n\nMarca", "Propuesta nueva", "Mi idea"), "Mi idea");
    assert.equal(originalGenerationPrompt("Texto guardado", null), "Texto guardado");
});

test("older entries remain reachable by page and search", () => {
    const tasks = Array.from({ length: 28 }, (_, i) => task(i, `Brief ${i}`));
    assert.deepEqual(promptHistoryPage(tasks, "", "", 2).entries.map(e => e.id), ["2", "1", "0"]);
    assert.equal(promptHistoryPage(tasks, "", "Brief 0", 1).entries[0].id, "0");
});
