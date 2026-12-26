import { archipelago, viewer } from "./world.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const { packs } = await (await fetch("catalog.json")).json();
const pack = packs[0];
const bySlug = new Map(pack.items.map((i) => [i.slug, i]));

const GROUPS = [
  ["country", "Nine countries", "Each one has a single odd rule. You would have three days in each."],
  ["building", "Buildings", "Shops, towers and houses, each on its own bit of ground."],
  ["vehicle", "Vehicles", ""],
  ["character nature", "Creatures, a knight and a bonsai", ""],
];

const kb = (n) => (n / 1e6).toFixed(1) + " MB";
const tri = (n) => Math.round(n / 1000) + "k triangles";
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

$("lead").textContent = `${pack.items.length} free 3D models for your game, site or film. Commercial use is fine. Credit is one line.`;

for (const [kind, name, note] of GROUPS) {
  const items = pack.items.filter((i) => kind.split(" ").includes(i.kind));
  if (!items.length) continue;
  const wide = kind === "country";
  const list = el("ul", { className: wide ? "shelf wide" : "shelf" });
  for (const i of items) {
    const b = el("button", { type: "button", className: "piece" },
      el("img", { src: i.preview, alt: "", loading: "lazy", width: 512, height: 512 }), el("b", { textContent: i.title }));
    if (wide) b.append(el("span", { textContent: i.line }));
    b.addEventListener("click", () => open(i.slug));
    list.append(el("li", {}, b));
  }
  const section = el("section", { className: "group" }, el("h2", { textContent: name }));
  if (note) section.append(el("p", { textContent: note }));
  section.append(list);
  $("shelves").append(section);
}

const credit = `"Little Worlds" 3D models by Sint.fyi, CC BY 4.0, https://github.com/inhabitants/sint-3d`;
$("line").textContent = credit;
$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(credit); $("copy").textContent = "Credit copied"; }
  catch { getSelection().selectAllChildren($("line")); $("copy").textContent = "Selected, press Ctrl+C"; }
  setTimeout(() => { $("copy").textContent = "Copy credit"; }, 2200);
});

// The hero. If WebGL is off the page still lists and serves every file.
let world = null, turn = null;
const hint = $("name").textContent;
try {
  world = archipelago($("world"), pack.items.filter((i) => i.kind === "country"), {
    mode: root.dataset.mode,
    onOpen: open,
    onHover: (i) => { $("name").replaceChildren(...(i ? [el("b", { textContent: i.title }), i.line] : [hint])); },
  });
} catch { $("name").textContent = "3D view needs WebGL. The downloads below work without it."; }

const paintMode = () => { $("mode").textContent = root.dataset.mode === "day" ? "Turn to night" : "Turn to day"; };
paintMode();
$("mode").addEventListener("click", () => {
  root.dataset.mode = root.dataset.mode === "day" ? "night" : "day";
  localStorage.setItem("mode", root.dataset.mode);
  paintMode();
  world?.setMode(root.dataset.mode);
  turn?.setMode(root.dataset.mode);
});

let current = null;
async function load(keepView) {
  const item = current;
  $("wait").textContent = "Loading the model";
  try {
    turn ??= viewer($("turn"), { mode: root.dataset.mode });
    const shown = await turn.show($("seeLite").checked ? item.lite.file : item.full.file, { keepView });
    if (shown) $("wait").textContent = "";
  } catch { if (item === current) $("wait").textContent = "The preview did not load. The download buttons still work."; }
}

function open(slug) {
  const i = bySlug.get(slug);
  if (!i) return;
  current = i;
  $("title").textContent = i.title;
  $("story").textContent = i.line;
  for (const id of ["full", "lite"]) {
    $(id).href = i[id].file;
    $(id).querySelector("span").textContent = `${tri(i[id].triangles)}, ${kb(i[id].bytes)}`;
  }
  $("tripo").href = i.tripo;
  $("seeLite").checked = $("wires").checked = false;
  if (!$("dialog").open) $("dialog").showModal();
  world?.pause(true);
  history.replaceState(null, "", here() + "#" + slug);
  turn?.wireframe(false);
  load(false);
}
$("seeLite").addEventListener("change", () => load(true));
$("wires").addEventListener("change", (e) => turn?.wireframe(e.target.checked));
$("close").addEventListener("click", () => $("dialog").close());
$("dialog").addEventListener("click", (e) => { if (e.target === $("dialog")) $("dialog").close(); });
$("dialog").addEventListener("close", () => { current = null; turn?.close(); world?.pause(false); history.replaceState(null, "", here()); });
// The full address, because index.html may set a <base> on another domain.
function here() { return location.href.split("#")[0]; }
const fromAddress = () => { if (location.hash) open(location.hash.slice(1)); };
addEventListener("hashchange", fromAddress);
fromAddress();
