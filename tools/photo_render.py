"""A creature's portrait for the Victorian photograph: its model with the toon texture, flat, on clear. Headless Blender, Workbench only.
  Blender -b --factory-startup -P tools/photo_render.py -- model.glb toon.jpg out.png [clip=Idle] [how far through it, 0-1] [camera angle in degrees: 22 front, 180 back, 90 its left, -90 its right]
"""
import bpy, sys, math
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
glb, tex, out = args[:3]
clip = args[3] if len(args) > 3 else 'Idle'
part = float(args[4]) if len(args) > 4 else 0.0
angle = float(args[5]) if len(args) > 5 else 22.0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
scene = bpy.context.scene
img = bpy.data.images.load(tex)
for m in bpy.data.materials:
    m.use_nodes = True
    node = m.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = img
    m.node_tree.nodes.active = node  # Workbench draws the active image node
arm = next((o for o in scene.objects if o.type == 'ARMATURE'), None)
action = next(a for a in bpy.data.actions if a.name.split('_')[0] == clip)
arm.animation_data_create()
arm.animation_data.action = action
first, last = action.frame_range
scene.frame_set(int(first + (last - first) * part))
dg = bpy.context.evaluated_depsgraph_get()
pts = []
for o in scene.objects:
    if o.type != 'MESH' or not any(m.type == 'ARMATURE' for m in o.modifiers):
        if o.type == 'MESH':
            o.hide_render = True  # helper shapes the importer adds
        continue
    e = o.evaluated_get(dg)
    me = e.to_mesh()
    pts += [e.matrix_world @ v.co for v in me.vertices]
    e.to_mesh_clear()
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
mid = (lo + hi) / 2
cam = bpy.data.cameras.new('c')
cam.type = 'ORTHO'
yaw = math.radians(angle)  # the model faces -Y; the default is a three-quarter portrait
# The width as the camera sees it: the front keeps its old framing.
wide = hi.x - lo.x if angle == 22 else abs(math.cos(yaw)) * (hi.x - lo.x) + abs(math.sin(yaw)) * (hi.y - lo.y)
cam.ortho_scale = max(hi.z - lo.z, wide) * 1.14
co = bpy.data.objects.new('c', cam)
scene.collection.objects.link(co)
co.location = mid + Vector((math.sin(yaw), -math.cos(yaw), 0.08)) * 10
co.rotation_euler = (mid - co.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = co
scene.render.engine = 'BLENDER_WORKBENCH'
sh = scene.display.shading
sh.light = 'STUDIO'
sh.color_type = 'TEXTURE'
sh.show_object_outline = True
sh.object_outline_color = (0, 0, 0)
scene.view_settings.view_transform = 'Standard'
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
