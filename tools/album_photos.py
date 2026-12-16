# The Sanctuary album's polaroid pictures: each creature with a model, in each look a resident can wear, on a soft backdrop.
# Giant fills the frame and Wee is small in it. New files only (assets/scene/Images/album); models and textures are only read.
#   Blender -b --factory-startup -P tools/album_photos.py -- assets/scene [size]
import bpy, sys, math, os, glob
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
ROOT = os.path.abspath(args[0])
S = int(args[1]) if len(args) > 1 else 256
OUT = os.path.join(ROOT, 'Images', 'album')
os.makedirs(OUT, exist_ok=True)

# look -> (toon texture suffix, sky top, sky bottom, framing: more than 1 stands further off)
LOOKS = {
    'normal': ('', (0.62, 0.78, 0.86), (0.93, 0.88, 0.72), 1.14),
    'gilded': ('_gilded', (0.36, 0.24, 0.30), (0.95, 0.74, 0.42), 1.14),
    'iridescent': ('_pale', (0.40, 0.36, 0.62), (0.78, 0.90, 0.90), 1.14),
    'moonlit': ('_moonlit', (0.03, 0.04, 0.13), (0.24, 0.30, 0.52), 1.14),
    'mossy': ('_mossy', (0.55, 0.72, 0.66), (0.90, 0.88, 0.66), 1.14),
    'ember': ('_ember', (0.16, 0.06, 0.08), (0.74, 0.38, 0.22), 1.14),
    'frost': ('_frost', (0.30, 0.44, 0.60), (0.78, 0.88, 0.94), 1.14),
    'shadow': ('_shadow', (0.30, 0.22, 0.40), (0.82, 0.68, 0.78), 1.14),
    'giant': ('', (0.62, 0.78, 0.86), (0.93, 0.88, 0.72), 0.82),
    'wee': ('', (0.62, 0.78, 0.86), (0.93, 0.88, 0.72), 2.3),
}


def backdrop(top, bottom, ground_y, width):
    y = np.linspace(0, 1, S)[:, None, None]  # rows from the bottom, as Blender stores them
    bg = np.array(bottom) * (1 - y) + np.array(top) * y
    bg = np.repeat(bg, S, 1)
    yy, xx = np.mgrid[0:S, 0:S] / S
    ground = np.clip((ground_y + 0.05 - yy) * 30, 0, 1)[..., None]
    bg = bg * (1 - ground) + (np.array(bottom) * 0.55 + np.array([0.08, 0.14, 0.03])) * ground
    shade = np.clip(1 - np.hypot((xx - 0.5) / (width * 0.5), (yy - ground_y) / 0.045), 0, 1)[..., None]
    return bg * (1 - 0.5 * shade)


for name in sorted({os.path.basename(p).split('_')[0] for p in glob.glob(os.path.join(ROOT, 'Models', 'Creatures', 'toon', '*_toon.jpg'))}):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glob.glob(os.path.join(ROOT, 'Models', 'Creatures', name + '_*.glb'))[0])
    scene = bpy.context.scene
    arm = next(o for o in scene.objects if o.type == 'ARMATURE')
    idle = next((a for a in bpy.data.actions if 'Idle' in a.name), None)
    if idle:
        arm.animation_data_create()
        arm.animation_data.action = idle
        scene.frame_set(int(idle.frame_range[0]))
    nodes = []
    for m in bpy.data.materials:
        m.use_nodes = True
        n = m.node_tree.nodes.new('ShaderNodeTexImage')
        m.node_tree.nodes.active = n  # Workbench draws the active image node
        nodes.append(n)
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in scene.objects:
        if o.type != 'MESH':
            continue
        if not any(m.type == 'ARMATURE' for m in o.modifiers):
            o.hide_render = True  # helper shapes the importer adds
            continue
        e = o.evaluated_get(dg)
        me = e.to_mesh()
        pts += [e.matrix_world @ v.co for v in me.vertices]
        e.to_mesh_clear()
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    mid = (lo + hi) / 2
    size = max(hi.z - lo.z, hi.x - lo.x)
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    co = bpy.data.objects.new('c', cam)
    scene.collection.objects.link(co)
    scene.camera = co
    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light = 'FLAT'
    sh.color_type = 'TEXTURE'
    sh.show_object_outline = True
    sh.object_outline_color = (0, 0, 0)
    scene.view_settings.view_transform = 'Standard'
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = S
    yaw = math.radians(22)  # a three-quarter portrait; the model faces -Y
    for look, (suffix, top, bottom, frame) in LOOKS.items():
        img = bpy.data.images.load(os.path.join(ROOT, 'Models', 'Creatures', 'toon', f'{name}_toon{suffix}.jpg'), check_existing=True)
        for n in nodes:
            n.image = img
        cam.ortho_scale = size * frame
        # the feet stay near the foot of the picture whatever the framing
        if frame > 1.5:
            aim = Vector((mid.x, mid.y, lo.z + cam.ortho_scale * (0.5 - 0.07)))
        elif frame < 1:
            aim = Vector((mid.x, mid.y, hi.z - cam.ortho_scale * (0.5 - 0.03)))  # too big for the picture: keep its face in
        else:
            aim = Vector((mid.x, mid.y, mid.z))
        co.location = aim + Vector((math.sin(yaw), -math.cos(yaw), 0.06)) * 10
        co.rotation_euler = (aim - co.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(bpy.app.tempdir, 'shot.png')
        bpy.ops.render.render(write_still=True)
        r = bpy.data.images.load(scene.render.filepath)
        px = np.empty(S * S * 4, np.float32)
        r.pixels.foreach_get(px)
        bpy.data.images.remove(r)
        px = px.reshape(S, S, 4)
        rgb, a = px[..., :3], px[..., 3:]
        if look == 'iridescent':  # in the world its colour drifts: a rainbow sweep across the picture
            yy, xx = np.mgrid[0:S, 0:S] / S
            hue = np.stack([0.5 + 0.5 * np.cos(2 * math.pi * ((xx + yy) * 0.8 + k / 3)) for k in range(3)], -1)
            rgb = rgb * (0.68 + 0.42 * hue)
        feet = max(0.03, 0.5 - (aim.z - lo.z) / cam.ortho_scale)
        shot = np.clip(rgb * a + backdrop(top, bottom, feet, min(0.85, (hi.x - lo.x) / cam.ortho_scale * 1.2)) * (1 - a), 0, 1)
        out = bpy.data.images.new('o', S, S, alpha=False)
        full = np.ones((S, S, 4), np.float32)
        full[..., :3] = shot
        out.pixels.foreach_set(full.ravel())
        out.filepath_raw = os.path.join(OUT, f'{name.lower()}_{look}.jpg')
        out.file_format = 'JPEG'
        out.save(quality=88)
        bpy.data.images.remove(out)
    print('made', name)
