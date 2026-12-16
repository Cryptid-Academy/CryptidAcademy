"""The five presents under the Christmas tree and the round frame their items hang in (KJ, 14 Dec: "not pretty presents").
Each present: a patterned box and lid, gold ribbon, a full bow with tails, and a little second parcel beside it.
   /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/present_models.py -- [preview.png]
   ->  assets/scene/Models/light/Present_<piece>.glb, PresentFrame.glb"""
import math, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector

OUT = 'assets/scene/Models/light/'
GOLD = (0.93, 0.68, 0.22)
# piece: (paper, pattern ink, pattern, little parcel's paper)
LOOKS = {
    'boots': ((0.55, 0.05, 0.10), (0.95, 0.80, 0.55), 'dots', (0.07, 0.30, 0.17)),
    'gloves': ((0.05, 0.30, 0.17), (0.82, 0.93, 0.72), 'stripes', (0.55, 0.05, 0.10)),
    'trousers': ((0.07, 0.12, 0.40), (0.80, 0.88, 1.00), 'stars', (0.62, 0.40, 0.06)),
    'hood': ((0.33, 0.08, 0.38), (0.95, 0.75, 0.95), 'diamonds', (0.07, 0.12, 0.40)),
    'jacket': ((0.93, 0.87, 0.74), (0.62, 0.07, 0.10), 'stripes', (0.33, 0.08, 0.38)),
}
N = 256


def pattern(name, paper, ink, kind):
    y, x = np.mgrid[0:N, 0:N] / N
    u, v = (x * 4) % 1 - 0.5, (y * 4) % 1 - 0.5
    row = (np.floor(y * 4) % 2) * 0.5
    u2 = (x * 4 + row) % 1 - 0.5
    if kind == 'dots':
        m = np.hypot(u2, v) < 0.17
    elif kind == 'stripes':
        m = ((x + y) * 6) % 1 < 0.28
    elif kind == 'diamonds':
        m = np.abs(u2) + np.abs(v) < 0.24
    else:  # four-pointed stars
        m = (np.abs(u2) ** 0.55 + np.abs(v) ** 0.55) < 0.56
    rgb = np.where(m[..., None], np.array(ink), np.array(paper))
    img = bpy.data.images.new(name, N, N, alpha=False)
    img.pixels = np.dstack([rgb, np.ones((N, N))]).astype(np.float32).ravel()
    img.pack()
    return img


def material(name, color=None, image=None, metal=0.0, rough=0.6, emit=0.25):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    b.inputs['Emission Strength'].default_value = emit
    if image:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        nt.links.new(t.outputs['Color'], b.inputs['Emission Color'])
        nt.nodes.active = t
    else:
        lin = [c ** 2.2 for c in color]
        b.inputs['Base Color'].default_value = (*lin, 1)
        b.inputs['Emission Color'].default_value = (*lin, 1)
    m.diffuse_color = (*(color or (1, 1, 1)), 1)
    return m


def obj(name, bm, mat, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def box(size, at, mat, bevel=0.03, uv_m=0.9, turn=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect='EDGES', profile=0.5)
    bm.normal_update()
    uv = bm.loops.layers.uv.new()
    for f in bm.faces:  # projected from the side the face looks to, so the pattern keeps one size on every box
        n = f.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        a, b = [i for i in range(3) if i != axis]
        for loop in f.loops:
            loop[uv].uv = (loop.vert.co[a] / uv_m + 0.5, loop.vert.co[b] / uv_m + 0.5)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z'), verts=bm.verts)
    return obj('box', bm, mat)


def ribbon(points, widths, mat, side):
    """A flat strip through `points`, `widths` wide across `side`: both faces."""
    bm = bmesh.new()
    s = Vector(side).normalized()
    pairs = [(bm.verts.new(Vector(p) - s * w / 2), bm.verts.new(Vector(p) + s * w / 2)) for p, w in zip(points, widths)]
    back = [(bm.verts.new(a.co), bm.verts.new(b.co)) for a, b in pairs]
    for i in range(len(pairs) - 1):
        bm.faces.new((pairs[i][0], pairs[i + 1][0], pairs[i + 1][1], pairs[i][1]))
        bm.faces.new((back[i][1], back[i + 1][1], back[i + 1][0], back[i][0]))
    return obj('ribbon', bm, mat, smooth=True)


def bow(at, size, gold, turn):
    at = Vector(at)
    rot = Matrix.Rotation(turn, 3, 'Z')
    put = lambda x, y, z: at + rot @ Vector((x, y, z)) * size
    side = rot @ Vector((0, 1, 0))
    for d in (-1, 1):
        for reach, high, wide in ((0.36, 0.25, 0.17), (0.24, 0.33, 0.13)):  # an outer loop and a shorter, higher one
            pts, ws = [], []
            for i in range(13):
                t = i / 12 * math.tau
                k = (1 - math.cos(t)) / 2  # out from the knot and back
                pts.append(put(d * reach * k, 0, 0.04 + high * k * 0.55 + high * 0.45 * math.sin(t) * d * d * 0.9))
                ws.append((0.07 + (wide - 0.07) * k) * size)
            ribbon(pts, ws, gold, side)
        tail = [put(0.03 * d, 0.02 * d, 0.04), put(0.2 * d, 0.14 * d, 0.02), put(0.34 * d, 0.3 * d, 0.005), put(0.46 * d, 0.36 * d, 0.0)]
        ribbon(tail, [0.09 * size, 0.11 * size, 0.12 * size, 0.14 * size], gold, rot @ Vector((-0.6, 1, 0)))
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.085 * size)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(put(0, 0, 0.07)) @ Matrix.Diagonal((1, 1, 0.8, 1)), verts=bm.verts)
    obj('knot', bm, gold, smooth=True)


def parcel(at, w, h, paper_mat, gold, turn=0.0, bow_size=1.0):
    x, y = at
    body_h, lid_h = h * 0.8, h * 0.22
    box((w, w, body_h), (x, y, body_h / 2), paper_mat, turn=turn, bevel=w * 0.03)
    box((w * 1.08, w * 1.08, lid_h), (x, y, body_h + lid_h / 2 - 0.01), paper_mat, turn=turn, bevel=w * 0.035)
    top = body_h + lid_h - 0.01
    band = w * 0.15
    for sx, sy in ((band, w * 1.1), (w * 1.1, band)):
        box((sx, sy, lid_h + 0.012), (x, y, body_h + lid_h / 2 - 0.01), gold, bevel=0.008, turn=turn)
        rot = Matrix.Rotation(turn, 3, 'Z')
        edge = rot @ Vector((0, w / 2 + 0.004, 0) if sx < sy else (w / 2 + 0.004, 0, 0))
        for d in (-1, 1):  # down the two sides under the lid
            size = (band, 0.012, body_h) if sx < sy else (0.012, band, body_h)
            box(size, (x + edge.x * d, y + edge.y * d, body_h / 2), gold, bevel=0.004, turn=turn)
    bow((x, y, top), bow_size, gold, turn + math.radians(25))


def frame(gold, night, glow):
    """A round frame for the item's picture, standing in the X-Z plane, its face to -Y."""
    def disc(r, y, mat, segs=40):
        bm = bmesh.new()
        ring = [bm.verts.new((math.cos(i / segs * math.tau) * r, y, math.sin(i / segs * math.tau) * r)) for i in range(segs)]
        bm.faces.new(ring)
        bm.faces.new([bm.verts.new((v.co.x, y + 0.001, v.co.z)) for v in ring][::-1])
        obj('disc', bm, mat)

    def torus(R, r, mat):
        bm = bmesh.new()
        a, b = 40, 8
        vs = [[bm.verts.new(((R + r * math.cos(j / b * math.tau)) * math.cos(i / a * math.tau), r * math.sin(j / b * math.tau), (R + r * math.cos(j / b * math.tau)) * math.sin(i / a * math.tau))) for j in range(b)] for i in range(a)]
        for i in range(a):
            for j in range(b):
                bm.faces.new((vs[i][j], vs[(i + 1) % a][j], vs[(i + 1) % a][(j + 1) % b], vs[i][(j + 1) % b]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        obj('rim', bm, mat, smooth=True)

    disc(0.6, 0.0, night)
    for y in (-0.01, 0.01):  # both sides: it turns to the viewer, whichever way the explorer reads the file
        disc(0.46, y, glow)
    torus(0.6, 0.045, gold)
    torus(0.52, 0.01, gold)
    for i in range(12):  # little beads round the rim
        t = i / 12 * math.tau
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.03)
        bmesh.ops.translate(bm, vec=(math.cos(t) * 0.67, 0, math.sin(t) * 0.67), verts=bm.verts)
        obj('bead', bm, gold, smooth=True)


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)


def export(path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.join()
    bpy.context.object.name = path.split('/')[-1][:-4]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_image_format='AUTO', export_yup=True)


clear()
gold = material('gold', GOLD, metal=0.35, rough=0.35, emit=0.3)
made = {}
for piece, (paper, ink, kind, small) in LOOKS.items():
    clear()
    paper_mat = material('paper_' + piece, image=pattern('paper_' + piece, paper, ink, kind), emit=0.22)
    small_mat = material('small_' + piece, small, emit=0.22)
    parcel((0, 0), 0.86, 0.74, paper_mat, gold, turn=math.radians(8))
    parcel((0.56, -0.42), 0.34, 0.32, small_mat, gold, turn=math.radians(-20), bow_size=0.5)
    export(OUT + 'Present_' + piece + '.glb')
clear()
frame(gold, material('night', (0.10, 0.07, 0.19), rough=0.9, emit=0.5), material('glow', (0.27, 0.19, 0.38), rough=0.9, emit=0.6))
export(OUT + 'PresentFrame.glb')

if '--' in sys.argv and len(sys.argv) > sys.argv.index('--') + 1:  # a look at them all, for the eye (Workbench only)
    clear()
    for i, piece in enumerate(LOOKS):
        bpy.ops.import_scene.gltf(filepath=OUT + 'Present_' + piece + '.glb')
        bpy.context.selected_objects[0].location = ((i - 2) * 1.7, 0, 0)
    bpy.ops.import_scene.gltf(filepath=OUT + 'PresentFrame.glb')
    bpy.context.selected_objects[0].location = (0, 0, 2.1)
    sc = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    cam.location = (0, -10, 4.4)
    cam.rotation_euler = (math.radians(73), 0, 0)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 9.2
    sc.camera = cam
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.color_type = 'TEXTURE'
    sc.display.shading.light = 'STUDIO'
    sc.render.resolution_x, sc.render.resolution_y = 1600, 700
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Standard'
    sc.render.filepath = sys.argv[sys.argv.index('--') + 1]
    bpy.ops.render.render(write_still=True)
