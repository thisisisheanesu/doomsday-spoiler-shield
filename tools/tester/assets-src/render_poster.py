"""Render the poster still of the mask with Cycles (shown while the 3D view loads, and as the
fallback when WebGL is unavailable or reduced motion is set).

    nice -n 8 blender -b -P tools/tester/assets-src/render_poster.py -- [out.png] [width] [height] [samples]

Imports the owner model from assets-src/owner/doctor_dooms_mask.zip (unpacked to a temporary
folder), lights it like the page (HDRI, warm key, cool green rim) with dim green eye glow, and
writes tools/tester/web/public/poster.png by default. Prints the world-space bounds of the mask
parts so the page's eye glow can be placed.
"""
import math
import sys
import tempfile
import zipfile
from pathlib import Path

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = Path(argv[0]) if argv else HERE.parent / "web" / "public" / "poster.png"
W = int(argv[1]) if len(argv) > 1 else 720
H = int(argv[2]) if len(argv) > 2 else 1264
SAMPLES = int(argv[3]) if len(argv) > 3 else 48
HDRI = HERE.parent / "web" / "public" / "env" / "studio.hdr"

bpy.ops.wm.read_factory_settings(use_empty=True)
tmp = Path(tempfile.mkdtemp(dir=HERE))
with zipfile.ZipFile(HERE / "owner" / "doctor_dooms_mask.zip") as z:
    z.extractall(tmp)
bpy.ops.import_scene.gltf(filepath=str(tmp / "scene.gltf"))

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
lo = Vector((1e9, 1e9, 1e9))
hi = Vector((-1e9, -1e9, -1e9))
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        lo = Vector(map(min, lo, w))
        hi = Vector(map(max, hi, w))
    parent = o.parent.name if o.parent else ""
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector(map(min, *bb))
    mx = Vector(map(max, *bb))
    print(f"PART {parent or o.name}: min {tuple(round(v, 4) for v in mn)} max {tuple(round(v, 4) for v in mx)}")
print("BOUNDS", tuple(lo), tuple(hi))

# Match the page: the cloak tinted from mint to bottle green (its clasps share the material).
for mat in bpy.data.materials:
    if mat.name == "M_Cloak" and mat.use_nodes:
        nt_m = mat.node_tree
        bsdf = next(n for n in nt_m.nodes if n.type == "BSDF_PRINCIPLED")
        link = next((l for l in nt_m.links if l.to_socket == bsdf.inputs["Base Color"]), None)
        if link:
            mul = nt_m.nodes.new("ShaderNodeMixRGB")
            mul.blend_type = "MULTIPLY"
            mul.inputs["Fac"].default_value = 1.0
            mul.inputs["Color2"].default_value = (0.3, 0.42, 0.32, 1)
            nt_m.links.new(link.from_socket, mul.inputs["Color1"])
            nt_m.links.new(mul.outputs["Color"], bsdf.inputs["Base Color"])
            print("TINTED", mat.name)

# Dim green eye glow just behind the eye openings (same place as the page's glow).
glow = bpy.data.materials.new("EyeGlow")
glow.use_nodes = True
gn = glow.node_tree
gn.nodes.clear()
em = gn.nodes.new("ShaderNodeEmission")
em.inputs["Color"].default_value = (0.3, 1.0, 0.5, 1)
em.inputs["Strength"].default_value = 6.0
gout = gn.nodes.new("ShaderNodeOutputMaterial")
gn.links.new(em.outputs[0], gout.inputs["Surface"])
for sx in (-1, 1):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(sx * 0.041, -0.118, -0.104), rotation=(math.pi / 2, 0, 0))
    eye = bpy.context.active_object
    eye.scale = (0.03, 0.012, 1)
    eye.data.materials.append(glow)

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.film_transparent = False
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"

world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
nt = world.node_tree
bg = nt.nodes["Background"]
if HDRI.is_file():
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(HDRI))
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
bg.inputs["Strength"].default_value = 0.35
# The camera sees a near-black backdrop, while reflections still see the studio.
lp = nt.nodes.new("ShaderNodeLightPath")
mix = nt.nodes.new("ShaderNodeMixShader")
dark = nt.nodes.new("ShaderNodeBackground")
dark.inputs["Color"].default_value = (0.006, 0.009, 0.007, 1)
out = nt.nodes["World Output"]
nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
nt.links.new(bg.outputs["Background"], mix.inputs[1])
nt.links.new(dark.outputs["Background"], mix.inputs[2])
nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

center = (lo + hi) / 2
size = hi - lo
head = Vector((center.x, center.y, hi.z - size.z * 0.27))


def area(name, loc, energy, color, sz):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = energy
    data.color = color
    data.size = sz
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = loc
    d = head - Vector(loc)
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return obj


s = size.z
area("Key", (head.x - s * 0.9, head.y - s * 1.3, head.z + s * 0.7), 140 * s * s, (1.0, 0.86, 0.68), s * 0.6)
area("Rim", (head.x + s * 1.1, head.y + s * 0.9, head.z + s * 0.4), 220 * s * s, (0.45, 1.0, 0.6), s * 0.35)
area("Fill", (head.x + s * 1.2, head.y - s * 1.2, head.z - s * 0.1), 18 * s * s, (0.7, 0.8, 1.0), s * 1.0)

# Same framing as the page's tall panel: vertical field of view 22 degrees, 0.86 m visible.
cam_data = bpy.data.cameras.new("Cam")
cam_data.sensor_fit = "VERTICAL"
cam_data.angle = math.radians(22)
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
dist = 0.86 / 2 / math.tan(math.radians(11))
cam.location = (0, -dist, -0.14)
target = Vector((0, 0, -0.16))
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()

OUT.parent.mkdir(parents=True, exist_ok=True)
scene.render.filepath = str(OUT)
bpy.ops.render.render(write_still=True)
print("WROTE", OUT)
