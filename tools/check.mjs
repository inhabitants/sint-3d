// Fails if a file in the repo breaks a promise the README makes.
import { existsSync, readFileSync } from "node:fs";
import validator from "gltf-validator";

const { packs } = JSON.parse(readFileSync("catalog.json", "utf8"));
const bad = [];
const need = (ok, msg) => { if (!ok) bad.push(msg); };
let files = 0;

need(new Set(packs.flatMap((p) => p.items.map((i) => i.slug))).size === packs.reduce((n, p) => n + p.items.length, 0), "two pieces share a slug: the page opens a piece by its slug");
for (const pack of packs) {
  const listed = JSON.parse(readFileSync(`packs/${pack.slug}/pack.json`, "utf8")).items;
  need(listed.length === pack.items.length, `${pack.slug}: pack.json has ${listed.length} pieces, the catalog has ${pack.items.length}`);
  need(new Set(listed.map((i) => i.slug)).size === listed.length, `${pack.slug}: repeated slug`);
  for (const i of pack.items) {
    need(i.line, `${i.slug}: no description`);
    need(existsSync(i.preview), `${i.slug}: no preview`);
    // The floating countries at the top of the page load their own small copies.
    if (i.kind === "country") need(existsSync(`site/models/${i.slug}.glb`), `${i.slug}: no web copy`);
    for (const [level, max] of [["full", 60_000], ["lite", 30_000]]) {
      const buf = readFileSync(i[level].file);
      const g = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"));
      const at = `${i.slug} ${level}`;
      files++;
      // Tangents are left out on purpose: every engine builds them on import, and they would make every file bigger.
      const { issues } = await validator.validateBytes(new Uint8Array(buf), { maxIssues: 20, ignoredIssues: ["MESH_PRIMITIVE_GENERATED_TANGENT_SPACE"] });
      need(!issues.numErrors && !issues.numWarnings, `${at}: glTF validator says ${issues.messages.filter((m) => m.severity < 2).map((m) => m.code).join(", ")}`);
      need(buf.length === i[level].bytes, `${at}: catalog is stale, run npm run catalog`);
      need(buf.length < 6e6, `${at}: ${(buf.length / 1e6).toFixed(1)} MB`);
      need(i[level].triangles <= max, `${at}: ${i[level].triangles} triangles`);
      need(!g.extensionsRequired?.length, `${at}: needs ${g.extensionsRequired}`);
      need(g.meshes.length === 1 && g.meshes[0].primitives.length === 1 && g.materials.length === 1, `${at}: more than one mesh or material`);
      const mat = g.materials[0];
      need(mat.pbrMetallicRoughness?.baseColorTexture && mat.pbrMetallicRoughness?.metallicRoughnessTexture && mat.normalTexture, `${at}: a texture is missing`);
      need(g.asset.copyright?.includes("CC BY 4.0"), `${at}: no credit inside`);
      need(g.asset.extras?.aiGenerated === true, `${at}: no AI note inside`);
      const pos = g.accessors[g.meshes[0].primitives[0].attributes.POSITION];
      const node = g.nodes.find((n) => n.mesh === 0);
      need(!node.matrix && !node.translation && !node.rotation && !node.scale, `${at}: the node still has a transform`);
      need(Math.abs(pos.min[1]) < 0.01, `${at}: origin is ${pos.min[1].toFixed(3)} off the ground`);
      const side = Math.max(...pos.max.map((v, n) => v - pos.min[n]));
      need(side > 0.9 && side < 1.05, `${at}: longest side is ${side.toFixed(2)}`);
    }
  }
}
for (const f of ["README.md", "README.pt-BR.md", "llms.txt", "index.html", "site/src/page.js", "catalog.json"]) {
  need(existsSync(f), `${f} is missing`);
  if (existsSync(f)) need(!readFileSync(f, "utf8").includes("\u2014"), `${f}: em dash`);
}
console.log(bad.length ? bad.join("\n") : `${files} models checked, all good`);
process.exit(bad.length ? 1 : 0);
