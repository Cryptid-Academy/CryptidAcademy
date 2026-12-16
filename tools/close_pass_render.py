"""Black frames for the close pass (src/client/closePass.ts): the walk seen side on, facing screen right, then one frame facing the viewer.
Headless Blender, Workbench only; the model file is only read. Run close_pass_art.py, which calls this.
  Blender -b --factory-startup -P tools/close_pass_render.py -- model.glb outdir
"""
import bpy, sys, math, json
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

glb, out = sys.argv[sys.argv.index('--') + 1:][:2]
WALK, SIZE = 8, 512
# The eyes as painted on the model, in units from a point in the head, as seen in the look frame (measured on a textured close-up).
EYES = [(0.0098, -0.0107), (0.0625, -0.0112)]
EYE_WIDTH = 0.0152
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
scene = bpy.context.scene
arm = next(o for o in scene.objects if o.type == 'ARMATURE')
skinned = []
for o in scene.objects:
    if o.type == 'MESH':
        if any(m.type == 'ARMATURE' for m in o.modifiers):
            skinned.append(o)
        else:
            o.hide_render = True  # helper shapes the importer adds
arm.animation_data_create()

def pose(clip, part):
    action = next(a for a in bpy.data.actions if a.name.split('_')[0] == clip)
    arm.animation_data.action = action
    first, last = action.frame_range
    f = first + (last - first) * part
    scene.frame_set(int(f), subframe=f % 1)
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in skinned:
        e = o.evaluated_get(dg)
        me = e.to_mesh()
        pts += [e.matrix_world @ v.co for v in me.vertices]
        e.to_mesh_clear()
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])

cam = bpy.data.cameras.new('c')
cam.type = 'ORTHO'
co = bpy.data.objects.new('c', cam)
scene.collection.objects.link(co)
scene.camera = co
scene.render.engine = 'BLENDER_WORKBENCH'
sh = scene.display.shading
sh.light = 'FLAT'
sh.color_type = 'SINGLE'
sh.single_color = (0, 0, 0)
scene.view_settings.view_transform = 'Standard'
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = SIZE

lo, hi = pose('Walk', 0)
height = hi.z - lo.z
mid = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2))
cam.ortho_scale = height * 1.3  # one framing for every frame, so the walk's own bob shows

def shoot(name, yaw_deg):  # yaw 0 = from the front (the model faces -Y), -90 = from its side, facing screen right
    yaw = math.radians(yaw_deg)
    co.location = mid + Vector((math.sin(yaw), -math.cos(yaw), 0)) * 10
    co.rotation_euler = (mid - co.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{out}/{name}.png'
    bpy.ops.render.render(write_still=True)

for i in range(WALK):
    pose('Walk', i / WALK)
    shoot(f'walk{i}', -72)
pose('Idle', 0)
shoot('look', -12)
bpy.context.view_layer.update()
head = arm.pose.bones['Head']
at = arm.matrix_world @ head.head.lerp(head.tail, 0.45)
right = co.matrix_world.to_3x3() @ Vector((1, 0, 0))
spots = [world_to_camera_view(scene, co, at + right * dx + Vector((0, 0, dz))) for dx, dz in EYES]
json.dump({'eyes': [[round(p.x, 4), round(1 - p.y, 4)] for p in spots], 'width': round(EYE_WIDTH / cam.ortho_scale, 4)}, open(f'{out}/eyes.json', 'w'))
