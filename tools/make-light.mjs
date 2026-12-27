// Turns a raw AI mesh (millions of triangles, 40 MB) into two files anyone can open:
//   <slug>.glb       50k triangles, 2K textures
//   <slug>.lite.glb  from 12k triangles, 1K textures
// No glTF extension is required to read the output, so it opens in Blender,
// Unity, Godot, Unreal, three.js and model viewers alike.
//
//   node tools/make-light.mjs <pack> <folder-with-originals> [slug ...]
import { readFileSync, statSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { NodeIO, Logger } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  clearNodeTransform, dequantize, quantize, weld, prune, dedup, textureCompress, center, compactPrimitive, flatten, join as joinMeshes, getBounds,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const [pack, originals, ...only] = process.argv.slice(2);
if (!pack || !originals) {
  console.error("usage: node tools/make-light.mjs <pack> <folder-with-originals> [slug ...]");
  process.exit(1);
}

const LEVELS = [
  { suffix: "", tris: 50_000, px: 2048, quality: 88 },
  { suffix: ".lite", tris: 12_000, px: 1024, quality: 85 },
];

const packDir = join("packs", pack);
const { items, credit } = JSON.parse(readFileSync(join(packDir, "pack.json"), "utf8"));
await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

const triangles = (doc) =>
  doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
    .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0);

// The plain pass keeps every texture seam, so pieces with dense foliage stall far above the target.
// For those, simplify again from the same mesh with normals and UVs in the error, and stop at the
// error, not at the count: a lite file may land above 12k, but its textures stay in place.
function reduce(target) {
  return (doc) => {
    const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
    const pos = new Float32Array(prim.getAttribute("POSITION").getArray());
    const idx = new Uint32Array(prim.getIndices().getArray());
    let [out] = MeshoptSimplifier.simplify(idx, pos, 3, target * 3, 0.02);
    if (out.length / 3 > target * 1.05) {
      const n = prim.getAttribute("NORMAL").getArray();
      const uv = prim.getAttribute("TEXCOORD_0").getArray();
      const extra = new Float32Array((pos.length / 3) * 5);
      for (let i = 0; i < pos.length / 3; i++) {
        extra[i * 5] = n[i * 3]; extra[i * 5 + 1] = n[i * 3 + 1]; extra[i * 5 + 2] = n[i * 3 + 2];
        extra[i * 5 + 3] = uv[i * 2]; extra[i * 5 + 4] = uv[i * 2 + 1];
      }
      [out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, extra, 5, [0.2, 0.2, 0.2, 40, 40], null, target * 3, 0.06, ["Permissive"]);
    }
    prim.getIndices().setArray(out);
    compactPrimitive(prim);
  };
}

// "turn" in pack.json: degrees around the vertical axis. It points every barrel in a pack to +Z.
function turn(degrees = 0) {
  return (doc) => {
    const half = (degrees * Math.PI) / 360;
    for (const n of doc.getRoot().listNodes()) {
      if (!n.getMesh() || !degrees) continue;
      n.setRotation([0, Math.sin(half), 0, Math.cos(half)]);
      clearNodeTransform(n);
    }
  };
}

mkdirSync(join(packDir, "models"), { recursive: true });
let failed = 0;

for (const item of items) {
  if (only.length && !only.includes(item.slug)) continue;
  const src = join(originals, `${item.slug}.glb`);
  if (!existsSync(src)) {
    console.log(`MISSING  ${item.slug}`);
    failed++;
    continue;
  }
  const t = Date.now();
  const doc = await io.read(src);
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  const before = triangles(doc);
  // Tripo writes an AI-content label (AIGC) in the asset extras. It stays in every file we make.
  const label = doc.getRoot().getAsset().extras ?? {};
  // Raw exports carry a separate vertex per face corner, off by a rounding error. Rounding first
  // lets weld() merge them; without it the simplifier stalls at ten times the target.
  await doc.transform(
    dequantize(), flatten(), joinMeshes(),
    quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }), dequantize(), weld(),
    turn(item.turn),
  );

  for (const { suffix, tris, px, quality } of LEVELS) {
    await doc.transform(
      reduce(tris),
      textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [px, px], quality }),
      center({ pivot: "below" }),
      (d) => { for (const n of d.getRoot().listNodes()) if (n.getMesh()) clearNodeTransform(n); }, // the mesh holds the real position and size
      dedup(),
      prune(),
    );
    const root = doc.getRoot();
    for (const ext of root.listExtensionsUsed()) ext.dispose();
    const asset = root.getAsset();
    asset.copyright = `${item.title} by ${credit.name}, CC BY 4.0, ${credit.url}`;
    asset.generator = "Tripo H3.5 (AI generated), sint-3d/make-light";
    asset.extras = { ...label, title: item.title, author: credit.name, license: "CC-BY-4.0", source: credit.url, aiGenerated: true };
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    scene.setName(item.slug);
    root.listMeshes().forEach((m) => m.setName(item.slug));
    root.listMaterials().forEach((m) => m.setName(item.slug));

    const out = join(packDir, "models", `${item.slug}${suffix}.glb`);
    await io.write(out, doc);
    const { min, max } = getBounds(scene);
    console.log(
      `OK  ${item.slug}${suffix}  ${Math.round(before)} -> ${Math.round(triangles(doc))} tris  ` +
      `${(statSync(out).size / 1e6).toFixed(2)} MB  size ${max.map((v, i) => (v - min[i]).toFixed(2)).join("x")}  ${((Date.now() - t) / 1000).toFixed(0)}s`,
    );
  }
}
process.exit(failed ? 2 : 0);
