// Builds the small copies the project page loads: 20k triangles, 1K WebP, meshopt.
// These need EXT_meshopt_compression and EXT_texture_webp, so they are for three.js
// and other web viewers. For a game engine, use packs/<pack>/models instead.
//
//   node tools/make-web.mjs <pack> [slug ...]
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NodeIO, Logger } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, prune, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const [pack, ...only] = process.argv.slice(2);
const dir = join("packs", pack);
const { items } = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
mkdirSync(join("site", "models"), { recursive: true });

let total = 0;
for (const { slug } of items) {
  if (only.length && !only.includes(slug)) continue;
  const src = join(dir, "models", `${slug}.glb`);
  if (!existsSync(src)) { console.log(`MISSING  ${slug}`); continue; }
  const doc = await io.read(src);
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.4, error: 0.02 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 80 }),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const out = join("site", "models", `${slug}.glb`);
  await io.write(out, doc);
  total += statSync(out).size;
  console.log(`OK  ${slug}  ${(statSync(out).size / 1e3).toFixed(0)} KB`);
}
console.log(`total ${(total / 1e6).toFixed(1)} MB`);
