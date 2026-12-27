# Renders every model of a pack from a few angles, in one Blender run.
#   blender -b --factory-startup -P tools/render.py -- <models-dir> <out-dir> <px> <angles, e.g. 45,225 or 60,240@18 for 18 degrees above> [suffix] [slug ...]
import bpy, sys, os, math, glob, time
from mathutils import Vector

a = sys.argv[sys.argv.index("--") + 1:]
src, out, px = os.path.abspath(a[0]), os.path.abspath(a[1]), int(a[2])
turns, _, up = a[3].partition("@")
angles, above = [float(x) for x in turns.split(",")], float(up or 30)
suffix = a[4] if len(a) > 4 else ""
suffix = "" if suffix == "full" else suffix
only = set(a[5:])
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.resolution_x = sc.render.resolution_y = px
sc.render.film_transparent = True
sc.render.image_settings.file_format = "WEBP"
sc.render.image_settings.color_mode = "RGBA"
sc.render.image_settings.quality = 88
sc.view_settings.view_transform = "Standard"
w = bpy.data.worlds.new("sky"); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.78, 0.84, 1.0, 1); bg.inputs[1].default_value = 0.75
sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 3.4; sun.color = (1.0, 0.9, 0.76); sun.angle = 0.06
so = bpy.data.objects.new("sun", sun); sc.collection.objects.link(so)
cam = bpy.data.cameras.new("cam"); cam.type = "ORTHO"; co = bpy.data.objects.new("cam", cam); sc.collection.objects.link(co); sc.camera = co
keep = {so, co}

for path in sorted(glob.glob(os.path.join(src, "*.glb"))):
    slug = os.path.basename(path)[:-4]
    if slug.endswith(".lite") != (suffix == ".lite"): continue
    base = slug.replace(".lite", "")
    if only and base not in only: continue
    t = time.time()
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in sc.objects if o not in keep]
    pts = [o.matrix_world @ v.co for o in new if o.type == "MESH" for v in o.data.vertices]
    for ang in angles:
        r, e = math.radians(ang), math.radians(above)
        d = Vector((math.sin(r) * math.cos(e), -math.cos(r) * math.cos(e), math.sin(e)))
        q = (-d).to_track_quat("-Z", "Y"); co.rotation_euler = q.to_euler()
        inv = q.inverted(); seen = [inv @ p for p in pts]
        # Frame what the camera sees, not the bounding box, and stand every piece on the same line.
        x0, x1 = min(p.x for p in seen), max(p.x for p in seen); y0, y1 = min(p.y for p in seen), max(p.y for p in seen)
        side = max(x1 - x0, y1 - y0) * 1.06; cam.ortho_scale = side
        co.location = q @ Vector(((x0 + x1) / 2, y0 - side * 0.03 + side / 2, 0)) + d * 10
        so.rotation_euler = (math.radians(48), 0, r - math.radians(50))
        sc.render.filepath = os.path.join(out, f"{base}.webp" if len(angles) == 1 else f"{base}-{int(ang)}.webp")
        bpy.ops.render.render(write_still=True)
    for o in new: bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    sc.world = w
    print(f"RENDER {slug} {time.time() - t:.1f}s", flush=True)
