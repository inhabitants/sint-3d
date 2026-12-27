// Reads every packs/*/pack.json and its models, and writes catalog.json at the root:
// one flat list a page, a script or an agent can read without opening a GLB.
// Packs and kinds come out in the order of KINDS below.
// It also redraws each pack's picture grid between its <!-- pieces:<pack> --> marks in each README.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const KINDS = {
  "little-worlds": ["country", "building", "vehicle", "character", "nature"],
  arsenal: ["handgun", "submachine", "rifle", "shotgun", "heavy", "explosive", "blade", "gear"],
};

const readGlb = (path) => {
  const buf = readFileSync(path);
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"));
  const prims = json.meshes.flatMap((m) => m.primitives);
  const triangles = prims.reduce((n, p) => n + json.accessors[p.indices].count / 3, 0);
  const pos = prims.map((p) => json.accessors[p.attributes.POSITION]);
  const size = [0, 1, 2].map((i) => +(Math.max(...pos.map((a) => a.max[i])) - Math.min(...pos.map((a) => a.min[i]))).toFixed(3));
  return { triangles: Math.round(triangles), bytes: buf.length, size };
};

const names = readdirSync("packs", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
for (const n of names) if (!KINDS[n]) throw new Error(`packs/${n}: add its kinds to KINDS in tools/catalog.mjs`);
const packs = Object.keys(KINDS).filter((n) => names.includes(n)).map((name) => {
  const dir = `packs/${name}`;
  const pack = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
  const items = pack.items.filter((i) => existsSync(join(dir, "models", `${i.slug}.glb`))).map((i) => {
    const full = readGlb(join(dir, "models", `${i.slug}.glb`));
    const lite = readGlb(join(dir, "models", `${i.slug}.lite.glb`));
    return {
      ...i,
      size: full.size,
      full: { file: `${dir}/models/${i.slug}.glb`, triangles: full.triangles, bytes: full.bytes },
      lite: { file: `${dir}/models/${i.slug}.lite.glb`, triangles: lite.triangles, bytes: lite.bytes },
      preview: `${dir}/previews/${i.slug}.webp`,
    };
  });
  return { ...pack, items };
});
writeFileSync("catalog.json", JSON.stringify({ license: "CC-BY-4.0", packs }, null, 2) + "\n");
for (const p of packs) console.log(p.slug, p.items.length, "pieces", (p.items.reduce((n, i) => n + i.full.bytes + i.lite.bytes, 0) / 1e6).toFixed(0), "MB");

const COLUMNS = 5;
const cell = (i) =>
  `<td align="center" width="20%"><a href="https://inhabitants.github.io/sint-3d/#${i.slug}"><img src="${i.preview}" width="150" alt="${i.title}"></a><br><a href="${i.full.file}">${i.title}</a></td>`;
const grid = ({ slug, items }) => {
  const order = KINDS[slug];
  const all = items.toSorted((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const rows = [];
  for (let n = 0; n < all.length; n += COLUMNS) rows.push(`<tr>\n${all.slice(n, n + COLUMNS).map(cell).join("\n")}\n</tr>`);
  return `<!-- pieces:${slug} -->\n<table>\n${rows.join("\n")}\n</table>\n<!-- /pieces:${slug} -->`;
};
for (const file of ["README.md", "README.pt-BR.md"].filter(existsSync)) {
  let text = readFileSync(file, "utf8");
  for (const p of packs) {
    const marks = new RegExp(`<!-- pieces:${p.slug} -->[\\s\\S]*<!-- /pieces:${p.slug} -->`);
    if (!marks.test(text)) throw new Error(`${file}: no pieces:${p.slug} marks`);
    text = text.replace(marks, () => grid(p));
  }
  writeFileSync(file, text);
}
