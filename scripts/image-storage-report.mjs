// Read-only aggregate inventory. Run where the app's JSON history and media are mounted.
import { readFile, readdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const root = resolve(process.env.OPEN_HIGGSFIELD_STORAGE_DIR || process.cwd());
const tasks = JSON.parse(await readFile(join(root, "tasks_history.json"), "utf8"));
if (!Array.isArray(tasks)) throw new Error("Se esperaba un historial de tareas.");
const images = tasks.filter(t => t.media_type === "image");
async function files(folder, pattern) {
    const entries = await readdir(join(root, folder), { withFileTypes: true });
    return new Set(entries.filter(f => f.isFile() && pattern.test(f.name)).map(f => f.name));
}
const outputs = await files("downloads/images", /\.(?:png|jpe?g|webp|avif|gif|bin)$/i);
const uploads = await files("uploads", /\.(?:png|jpe?g|webp|avif|gif)$/i);
const results = new Set(images.flatMap(t => t.result_paths || []).filter(Boolean).map(p => basename(p)));
const inputs = new Set(tasks.flatMap(t => Object.values(t.reuse_state?.slotLocalUrls || {}).flat())
    .filter(p => typeof p === "string" && /^\/api\/uploaded\/[^/]+\.(?:png|jpe?g|webp|avif|gif)$/i.test(p)).map(p => basename(p)));
const expanded = new Set(images.filter(t => t.reuse_state?.edit_mode === "expand" &&
    t.result_paths?.some(file => file.endsWith("_0-expanded.png"))).map(t => t.task_id));
function compare(disk, history) {
    return {
        files: disk.size, distinctNamesInHistory: history.size,
        notInHistory: [...disk].filter(file => !history.has(file)).length,
        missingOnDisk: [...history].filter(file => !disk.has(file)).length,
    };
}
console.log(JSON.stringify({
    timestamp: new Date().toISOString(), source: "tasks_history.json",
    imageTasks: images.length,
    separatePrompt: images.filter(t => t.reuse_state?.original_prompt).length,
    editInstruction: images.filter(t => t.reuse_state?.edit_instruction).length,
    withReferenceSlots: images.filter(t => Object.values(t.reuse_state?.slotLocalUrls || {}).flat().length).length,
    emptyResultPaths: images.flatMap(t => t.result_paths || []).filter(p => p === "").length,
    downloads: compare(outputs, results),
    possibleExpansionIntermediates: [...outputs].filter(f => !results.has(f) && expanded.has(f.split("_0.")[0])).length,
    uploadsVsReferenceSlots: compare(uploads, inputs),
}, null, 2));
