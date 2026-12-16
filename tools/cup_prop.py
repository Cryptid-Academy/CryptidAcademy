"""The china cup the drinker holds: its mesh, as a prop inside an emote (a second armature, one bone, its own clip: the explorers play it with
the avatar's, frame for frame) and as a plain model for the scene to stand in the shopkeeper's hands."""
import json, math, struct

SIDES = 14
CHINA, TEA = (0.97, 0.95, 0.89), (0.36, 0.2, 0.1)  # as seen (sRGB)


def mesh():
    """[(positions, normals, indices)] per material: china, then the drink. Centred on the cup's middle, handle towards -x (the right hand)."""
    parts = [([], [], []), ([], [], [])]

    def quad(m, pts, normals):
        pos, nor, idx = parts[m]
        n = len(pos)
        pos.extend(pts)
        nor.extend(normals)
        for k in range(1, len(pts) - 1):
            idx.extend([n, n + k, n + k + 1])

    ring = lambda r, y, i: (r * math.cos(2 * math.pi * i / SIDES), y, r * math.sin(2 * math.pi * i / SIDES))
    out = lambda i: (math.cos(2 * math.pi * i / SIDES), 0.0, math.sin(2 * math.pi * i / SIDES))

    def band(m, r0, y0, r1, y1):  # a side wall, facing outwards when it rises
        for i in range(SIDES):
            quad(m, [ring(r0, y0, i), ring(r1, y1, i), ring(r1, y1, i + 1), ring(r0, y0, i + 1)], [out(i), out(i), out(i + 1), out(i + 1)])

    def flat(m, inner, outer, y, up):  # a flat ring (or disc, inner 0) facing up or down
        n = (0.0, 1.0 if up else -1.0, 0.0)
        for i in range(SIDES):
            pts = [ring(outer, y, i), ring(outer, y, i + 1), ring(inner, y, i + 1), ring(inner, y, i)]
            if inner == 0:
                pts = pts[:3]
            if up:
                pts = pts[::-1]
            quad(m, pts, [n] * len(pts))

    band(0, 0.045, -0.055, 0.06, 0.055)  # the cup
    flat(0, 0.0, 0.045, -0.055, False)
    flat(0, 0.05, 0.06, 0.055, True)  # its lip
    flat(1, 0.0, 0.05, 0.048, True)  # the drink
    for i in range(SIDES):  # the wall seen from above, inside the lip
        a, b = out(i), out(i + 1)
        quad(0, [ring(0.05, 0.055, i), ring(0.05, 0.048, i), ring(0.05, 0.048, i + 1), ring(0.05, 0.055, i + 1)],
             [(-a[0], 0, -a[2]), (-a[0], 0, -a[2]), (-b[0], 0, -b[2]), (-b[0], 0, -b[2])])
    band(0, 0.095, -0.07, 0.1, -0.058)  # the saucer
    flat(0, 0.0, 0.095, -0.07, False)
    flat(0, 0.0, 0.1, -0.058, True)

    def box(x0, x1, y0, y1, z):
        c = [(x, y, s) for x in (x0, x1) for y in (y0, y1) for s in (-z, z)]  # index = 4x + 2y + s
        faces = [((0, 1, 3, 2), (-1, 0, 0)), ((4, 6, 7, 5), (1, 0, 0)), ((0, 4, 5, 1), (0, -1, 0)), ((2, 3, 7, 6), (0, 1, 0)), ((0, 2, 6, 4), (0, 0, -1)), ((1, 5, 7, 3), (0, 0, 1))]
        for f, n in faces:
            quad(0, [c[k] for k in f], [n] * 4)

    box(-0.09, -0.055, 0.02, 0.032, 0.008)  # the handle
    box(-0.09, -0.078, -0.028, 0.02, 0.008)
    box(-0.09, -0.047, -0.04, -0.028, 0.008)
    return parts


linear = lambda c: [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
MATERIALS = [{'name': n, 'pbrMetallicRoughness': {'baseColorFactor': linear(c) + [1.0], 'metallicFactor': 0, 'roughnessFactor': r}} for n, c, r in (('china', CHINA, 0.55), ('tea', TEA, 0.35))]


def primitives(add, skinned):
    prims = []
    for m, (pos, nor, idx) in enumerate(mesh()):
        attributes = {'POSITION': add(pos, 'VEC3', True), 'NORMAL': add(nor, 'VEC3')}
        if skinned:  # every point follows the one bone
            attributes['JOINTS_0'] = add([(0, 0, 0, 0)] * len(pos), 'VEC4', of=5121)
            attributes['WEIGHTS_0'] = add([(1.0, 0.0, 0.0, 0.0)] * len(pos), 'VEC4')
        prims.append({'attributes': attributes, 'indices': add([[i] for i in idx], 'SCALAR', of=5123), 'material': m})
    return prims


def prop(places, turns):
    """For emote_rig.write: the cup as Armature_Prop, moved by one bone: its place and turn at every frame, in the avatar's space."""
    def extra(g, add, clock):
        nodes = g['nodes']
        root, bone, shell = len(nodes), len(nodes) + 1, len(nodes) + 2
        nodes.extend([{'name': 'Armature_Prop', 'children': [bone, shell]}, {'name': 'CupBone'}, {'name': 'CupMesh'}])
        g['materials'] = MATERIALS
        g['meshes'] = [{'name': 'Cup', 'primitives': primitives(add, True)}]
        skins = g.setdefault('skins', [])
        identity = [1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0]
        skins.append({'name': 'Armature_Prop', 'joints': [bone], 'inverseBindMatrices': add([identity], 'MAT4'), 'skeleton': root})
        nodes[shell].update({'mesh': 0, 'skin': len(skins) - 1})
        g['scenes'][g.get('scene', 0)]['nodes'].append(root)
        samplers = [{'input': clock, 'output': add(places, 'VEC3'), 'interpolation': 'LINEAR'}, {'input': clock, 'output': add(turns, 'VEC4'), 'interpolation': 'LINEAR'}]
        return {'samplers': samplers, 'channels': [{'sampler': 0, 'target': {'node': bone, 'path': 'translation'}}, {'sampler': 1, 'target': {'node': bone, 'path': 'rotation'}}]}
    return extra


def write_model(path):
    chunks, views, accessors = [], [], []

    def add(rows, kind, minmax=False, of=5126):
        raw = b''.join(struct.pack('<%d%s' % (len(r), {5126: 'f', 5123: 'H', 5121: 'B'}[of]), *r) for r in rows)
        offset = sum(len(c) for c in chunks)
        chunks.append(raw + b'\x00' * (-len(raw) % 4))
        views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(raw)})
        a = {'bufferView': len(views) - 1, 'componentType': of, 'count': len(rows), 'type': kind}
        if minmax:
            a['min'] = [min(r[i] for r in rows) for i in range(len(rows[0]))]
            a['max'] = [max(r[i] for r in rows) for i in range(len(rows[0]))]
        accessors.append(a)
        return len(accessors) - 1

    prims = primitives(add, False)
    body = b''.join(chunks)
    g = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'Cup', 'mesh': 0}], 'meshes': [{'primitives': prims}], 'materials': MATERIALS,
         'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(body)}]}
    text = json.dumps(g, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(body)) + struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(body), b'BIN\x00') + body)
