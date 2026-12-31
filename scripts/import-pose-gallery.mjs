// Import the user-downloaded WaveSpeed gallery; never fetch assets during a build.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source) throw new Error("Uso: node scripts/import-pose-gallery.mjs /ruta/WaveSpeed-Poses");
const root = fileURLToPath(new URL("../", import.meta.url));
const catalog = JSON.parse(await fs.readFile(path.join(source, "catalogo.json"), "utf8"));
const manifest = JSON.parse(await fs.readFile(path.join(source, "manifiesto.json"), "utf8"));
const styles = { "3d": "maniqui-3d", line: "dibujo-lineal", depth: "mapa-profundidad" };
const angles = ["frontal", "tres-cuartos", "lateral"];
const entries = new Map(manifest.map(entry => [entry.archivo, entry]));
const poses = [];
let images = 0;
for (const pose of catalog.poses) {
    if (![pose.id, pose.category].every(value => /^[a-z0-9-]+$/.test(value))) throw new Error("Identificador de pose inválido");
    poses.push({ id: pose.id, category: pose.category, name: pose.name, description: pose.desc, tags: pose.tags });
    for (const [key, style] of Object.entries(styles)) {
        if (pose.img[key]?.length !== 3) throw new Error(`Faltan ángulos de ${pose.id}`);
        for (const angle of angles) {
            const relative = `${pose.category}/${pose.id}/${style}-${angle}.webp`;
            const entry = entries.get(relative);
            const data = await fs.readFile(path.join(source, relative));
            if (!entry || entry.error || createHash("sha256").update(data).digest("hex") !== entry.sha256) throw new Error(`Archivo no verificado: ${relative}`);
            const target = path.join(root, "public/poses/wavespeed-v1", relative);
            await fs.mkdir(path.dirname(target), { recursive: true });
            await fs.writeFile(target, data);
            images++;
        }
    }
}
if (new Set(poses.map(pose => pose.id)).size !== poses.length) throw new Error("Poses duplicadas");
await fs.mkdir(path.join(root, "src/poses"), { recursive: true });
await fs.writeFile(path.join(root, "src/poses/catalog.json"), JSON.stringify(poses, null, 2) + "\n");
console.log(`${poses.length} poses y ${images} imágenes verificadas e importadas.`);
