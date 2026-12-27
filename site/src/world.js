// The three.js half of the project page: the floating countries in the hero and the piece viewer.
import {
  AmbientLight, Box3, Color, DirectionalLight, Group, HemisphereLight, MathUtils, PerspectiveCamera,
  PMREMGenerator, Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Day and night are two light rigs over the same pieces.
const RIGS = {
  day: { sky: 0xdcefff, ground: 0x8a9a74, hemi: 1.5, sun: 0xfff0d2, sunI: 3.0, amb: 0.3, env: 0.35 },
  night: { sky: 0xa9c0ff, ground: 0x3a4a80, hemi: 1.7, sun: 0xd6e2ff, sunI: 2.3, amb: 0.35, env: 0.3 },
};

function rig(scene) {
  const hemi = new HemisphereLight();
  const sun = new DirectionalLight();
  const amb = new AmbientLight(0xffffff);
  sun.position.set(-3, 5, 4);
  scene.add(hemi, sun, amb);
  return (mode) => {
    const r = RIGS[mode];
    hemi.color = new Color(r.sky); hemi.groundColor = new Color(r.ground); hemi.intensity = r.hemi;
    sun.color = new Color(r.sun); sun.intensity = r.sunI; amb.intensity = r.amb;
    scene.environmentIntensity = r.env;
  };
}

function stage(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.1, 100);
  // Metal parts need something to reflect, or they render black.
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const light = rig(scene);
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(fit).observe(canvas);
  fit();
  return { renderer, scene, camera, light, fit };
}

// Center on the ground plane and scale the longest side to `size`.
function normalise(model, size) {
  const box = new Box3().setFromObject(model);
  const s = box.getSize(new Vector3());
  const c = box.getCenter(new Vector3());
  const k = size / Math.max(s.x, s.y, s.z);
  const g = new Group();
  model.position.sub(c);
  g.add(model);
  g.scale.setScalar(k);
  return g;
}

/** Nine countries: one in the middle, the others in a ring around it. Drag to turn, click one to open it. */
export function archipelago(canvas, items, { onOpen, onHover, mode }) {
  const { renderer, scene, camera, light } = stage(canvas);
  light(mode);
  const world = new Group();
  scene.add(world);
  const slots = items.map((_, i) => {
    if (i === 0) return new Vector3(0, 0.1, 0);
    const a = ((i - 1) / (items.length - 1)) * Math.PI * 2;
    const r = i % 2 ? 2.05 : 2.35;
    return new Vector3(Math.cos(a) * r, i % 2 ? 0.34 : -0.3, Math.sin(a) * r);
  });
  const islands = [];
  let loaded = 0;
  const ready = Promise.allSettled(items.map(async (item, i) => {
    const { scene: model } = await loader.loadAsync(`site/models/${item.slug}.glb`);
    const g = normalise(model, i === 0 ? 1.7 : 1.35);
    g.position.copy(slots[i]);
    g.rotation.y = -0.35 + ((i % 3) - 1) * 0.35; // fronts to the camera on the first look
    g.userData = { item, y: slots[i].y, phase: i * 1.3, born: performance.now() };
    if (!still) g.scale.multiplyScalar(0.001);
    g.userData.k = (i === 0 ? 1.7 : 1.35);
    g.userData.target = still ? g.scale.x : g.scale.x * 1000;
    world.add(g);
    islands.push(g);
    canvas.dispatchEvent(new CustomEvent("progress", { detail: ++loaded }));
  }));

  const place = () => {
    // The ring is about 6 wide. Step back until it fits, then slide it away from the title:
    // down on a tall screen, right and down on a wide one.
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max(9.6, (camera.aspect < 1 ? 2.55 : 3.25) / (half * camera.aspect));
    const spare = Math.max(0, half * dist * camera.aspect - 3.2);
    const x = -spare * 0.85, y = half * dist * (camera.aspect < 1 ? 0.2 : 0.17);
    camera.position.set(x, y + dist * 0.4, dist * 0.92);
    camera.lookAt(x, y, 0);
  };
  place();
  new ResizeObserver(place).observe(canvas);

  let spin = 0.0016, vx = 0, drag = null, moved = 0;
  canvas.addEventListener("pointerdown", (e) => { drag = e.clientX; moved = 0; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (drag !== null) { const d = e.clientX - drag; moved += Math.abs(d); vx = d * 0.005; world.rotation.y += vx; drag = e.clientX; wake(); }
    else { const hit = pick(e); onHover?.(hit?.userData.item ?? null); canvas.style.cursor = hit ? "pointer" : "grab"; }
  });
  canvas.addEventListener("pointerup", (e) => { drag = null; if (moved < 6) { const hit = pick(e); if (hit) onOpen(hit.userData.item.slug); } });
  canvas.addEventListener("pointerleave", () => onHover?.(null));

  const ray = new Raycaster(), at = new Vector2();
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    at.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(at, camera);
    // Test the bounding spheres only: 20k triangles times nine is too much for a hover.
    let best = null, dist = Infinity;
    for (const g of islands) {
      const c = g.getWorldPosition(new Vector3());
      const d = ray.ray.distanceToPoint(c), z = c.distanceTo(camera.position);
      if (d < g.userData.k * 0.42 && z < dist) { best = g; dist = z; }
    }
    return best;
  }

  let on = true, queued = false;
  const frame = (t) => {
    queued = false;
    if (!still && drag === null) { vx *= 0.94; world.rotation.y += spin + vx; }
    for (const g of islands) {
      const u = g.userData;
      if (!still) {
        g.position.y = u.y + Math.sin(t / 1900 + u.phase) * 0.055;
        const k = Math.min(1, (performance.now() - u.born) / 900);
        g.scale.setScalar(u.target * (1 - Math.pow(1 - k, 3)) || 0.0001);
      }
    }
    renderer.render(scene, camera);
    if (on && !still) wake();
  };
  const wake = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
  new IntersectionObserver(([e]) => { on = e.isIntersecting; if (on) wake(); }).observe(canvas);
  ready.then(wake);
  wake();
  return {
    ready,
    setMode: (m) => { light(m); wake(); },
    pause: (p) => { on = !p; if (on) wake(); },
  };
}

/** One piece on a turntable, with the real downloadable file. */
export function viewer(canvas, { mode }) {
  const { renderer, scene, camera, light, fit } = stage(canvas);
  light(mode);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.6; controls.maxDistance = 7;
  controls.autoRotate = !still; controls.autoRotateSpeed = 1.1;
  controls.addEventListener("start", () => { controls.autoRotate = false; });
  let model = null, token = 0, on = false, wires = false;
  const tick = () => { if (!on) return; controls.update(); renderer.render(scene, camera); requestAnimationFrame(tick); };
  const drop = () => {
    if (!model) return;
    scene.remove(model);
    model.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const v of Object.values(o.material)) v?.isTexture && v.dispose(); o.material.dispose(); } });
    model = null;
  };
  const paint = () => model?.traverse((o) => { if (o.isMesh) o.material.wireframe = wires; });
  return {
    async show(url, { keepView = false, view = { turn: 30, up: 30 } } = {}) {
      const mine = ++token;
      const { scene: raw } = await loader.loadAsync(url);
      if (mine !== token) return false;
      drop();
      model = normalise(raw, 1.8);
      paint();
      scene.add(model);
      if (!keepView) {
        camera.position.setFromSphericalCoords(4.38, MathUtils.degToRad(90 - view.up), MathUtils.degToRad(view.turn));
        controls.target.set(0, 0, 0);
        controls.autoRotate = !still;
      }
      fit();
      if (!on) { on = true; tick(); }
      return true;
    },
    wireframe(v) { wires = v; paint(); },
    setMode: light,
    close() { on = false; token++; drop(); },
  };
}
