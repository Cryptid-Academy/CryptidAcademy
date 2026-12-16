"""The shared skeleton work behind the scene's own emotes (tools/*_emote.py): read the pick-up emote's skeleton, pose it by joint angles,
write a new clip, draw a contact sheet."""
import json, math, struct, zlib

SRC = 'assets/scene/Emotes/PickUp_Anim_emote.glb'
FPS = 30

data = open(SRC, 'rb').read()
n = struct.unpack('<I', data[12:16])[0]
gltf = json.loads(data[20:20 + n])
blob = data[28 + n:]
NODES = gltf['nodes']
NAME = [x.get('name') for x in NODES]
PARENT = {c: i for i, x in enumerate(NODES) for c in x.get('children', [])}
ROOT = NAME.index('Armature')
KINDS = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read(i):
    a = gltf['accessors'][i]
    v = gltf['bufferViews'][a['bufferView']]
    k = KINDS[a['type']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    return [list(struct.unpack_from('<%df' % k, blob, o + x * (v.get('byteStride') or 4 * k))) for x in range(a['count'])]


source = gltf['animations'][0]
CHANNELS = [(c['target']['node'], c['target']['path']) for c in source['channels']]
BASE = {(c['target']['node'], c['target']['path']): read(source['samplers'][c['sampler']]['output'])[0] for c in source['channels']}


def qm(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]


def inv(q):
    return [-q[0], -q[1], -q[2], q[3]]


def turn(q, v):
    return qm(qm(q, [v[0], v[1], v[2], 0]), inv(q))[:3]


def axis(i, deg):
    q = [0, 0, 0, math.cos(math.radians(deg) / 2)]
    q[i] = math.sin(math.radians(deg) / 2)
    return q


def value(pose, i, path):
    default = {'translation': [0, 0, 0], 'rotation': [0, 0, 0, 1], 'scale': [1, 1, 1]}[path]
    return pose.get((i, path), NODES[i].get(path, default))


def fk(pose):
    world = {}

    def go(i, pq, pp, ps):
        t = value(pose, i, 'translation')
        s = value(pose, i, 'scale')
        offset = turn(pq, [t[0] * ps, t[1] * ps, t[2] * ps])
        p = [pp[k] + offset[k] for k in range(3)]
        q = qm(pq, value(pose, i, 'rotation'))
        world[i] = (q, p)
        for c in NODES[i].get('children', []):
            go(c, q, p, ps * s[0])

    go(ROOT, [0, 0, 0, 1], [0, 0, 0], 1.0)
    return world


STAND = fk(BASE)
# The character faces +z, its left is +x, y is up. Pose angles are (about x, about y, about z) in degrees, each relative to the parent joint:
# x: positive leans the trunk forward / bends a knee, negative swings a leg or an arm forward; z: positive lifts the left arm out.
# How far the body's surface sits from each joint that may touch the ground (metres).
RADIUS = {'Hips': 0.13, 'Spine': 0.13, 'Spine2': 0.13, 'Head': 0.11, 'LeftArm': 0.08, 'RightArm': 0.08, 'LeftForeArm': 0.045, 'RightForeArm': 0.045,
          'LeftHand': 0.03, 'RightHand': 0.03, 'LeftLeg': 0.07, 'RightLeg': 0.07}
for side in ('Left', 'Right'):
    for part in ('Foot', 'ToeBase'):
        RADIUS[side + part] = STAND[NAME.index(f'Avatar_{side}{part}')][1][1]  # soles on the floor as they stand
HIPS = NAME.index('Avatar_Hips')


def posed(angles, forward):
    pose = dict(BASE)
    for joint, (x, y, z) in angles.items():
        i = NAME.index('Avatar_' + joint)
        delta = qm(axis(2, z), qm(axis(0, x), axis(1, y)))
        parent = STAND[PARENT[i]][0]
        pose[(i, 'rotation')] = qm(inv(parent), qm(delta, STAND[i][0]))
    set_hips(pose, STAND[HIPS][1][1], STAND[HIPS][1][2] + forward)
    low = min(p[1] - RADIUS[NAME[i][7:]] for i, (q, p) in fk(pose).items() if NAME[i][7:] in RADIUS)
    set_hips(pose, STAND[HIPS][1][1] - low, STAND[HIPS][1][2] + forward)
    return pose


def set_hips(pose, y, z):
    pq, pp = fk(BASE)[ROOT]
    scale = value(BASE, ROOT, 'scale')[0]
    local = turn(inv(pq), [STAND[HIPS][1][0] - pp[0], y - pp[1], z - pp[2]])
    pose[(HIPS, 'translation')] = [v / scale for v in local]


def mixed(keys, t):
    """The pose at time t between the keys (time, angles, hips forward, ease into it)."""
    for (t0, a, za, _), (t1, b, zb, ease) in zip(keys, keys[1:]):
        if t <= t1:
            k = EASE[ease]((t - t0) / (t1 - t0))
            mix = {j: tuple(a.get(j, (0, 0, 0))[c] + (b.get(j, (0, 0, 0))[c] - a.get(j, (0, 0, 0))[c]) * k for c in range(3)) for j in set(a) | set(b)}
            return posed(mix, za + (zb - za) * k)
    return posed(keys[-1][1], keys[-1][2])


EASE = {'smooth': lambda k: k * k * (3 - 2 * k), 'in': lambda k: k * k, 'out': lambda k: 1 - (1 - k) ** 2}


def write(out, name, times, frames, extra=None):
    """Write the clip: the source's nodes and skin, one new animation. extra(g, add, clock) may add a prop (tools/cup_prop.py)."""
    g = json.loads(json.dumps(gltf))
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

    for skin in g.get('skins', []):
        if 'inverseBindMatrices' in skin:
            skin['inverseBindMatrices'] = add(read(skin['inverseBindMatrices']), 'MAT4')
    assert not g.get('meshes'), 'the source emote is expected to be a skeleton only'
    clock = add([[t] for t in times], 'SCALAR', True)
    samplers, channels = [], []
    for node, path in CHANNELS:
        rows = [value(f, node, path) for f in frames]
        samplers.append({'input': clock, 'output': add(rows, 'VEC4' if path == 'rotation' else 'VEC3'), 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': node, 'path': path}})
    clips = [{'name': name, 'samplers': samplers, 'channels': channels}]
    if extra:  # with a prop the two clips are told apart by their endings
        clips[0]['name'] = name + '_Avatar'
        clips.append({'name': name + '_Prop', **extra(g, add, clock)})
    body = b''.join(chunks)
    g.update({'animations': clips, 'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(body)}]})
    text = json.dumps(g, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    body += b'\x00' * (-len(body) % 4)
    with open(out, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(body)) + struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(body), b'BIN\x00') + body)


def sheet(path, shots, pose_at, mark=None):
    """A contact sheet of the poses, side views above front views, to check by eye."""
    W, H, COLS = 300, 300, 4
    rows_n = 4  # two rows from the side, two from the front
    img = bytearray(b'\xf2' * (W * COLS * H * rows_n * 3))

    def dot(x, y, r, c):
        for yy in range(int(y - r), int(y + r) + 1):
            for xx in range(int(x - r), int(x + r) + 1):
                if 0 <= xx < W * COLS and 0 <= yy < H * rows_n and (xx - x) ** 2 + (yy - y) ** 2 <= r * r:
                    img[(yy * W * COLS + xx) * 3:(yy * W * COLS + xx) * 3 + 3] = bytes(c)

    def line(a, b, r, c):
        steps = int(max(abs(b[0] - a[0]), abs(b[1] - a[1]))) + 1
        for s in range(steps + 1):
            dot(a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps, r, c)

    for view in range(2):
        for k, t in enumerate(shots):
            w = fk(pose_at(t))
            ox, oy = (k % COLS) * W, (view * 2 + k // COLS) * H
            scale = 135
            to = lambda p: (ox + W / 2 + (p[2] + 0.3 if view == 0 else -p[0]) * scale, oy + H - 30 - p[1] * scale)
            line((ox + 5, oy + H - 30), (ox + W - 5, oy + H - 30), 1, (150, 150, 150))
            for i, (q, p) in w.items():
                parent = PARENT.get(i)
                if parent is None or parent == ROOT or 'Hand' in NAME[i] and NAME[i][-1].isdigit():
                    continue
                colour = (190, 60, 40) if 'Left' in NAME[i] else (40, 90, 170) if 'Right' in NAME[i] else (50, 40, 35)
                line(to(w[parent][1]), to(p), 4, colour)
            head = w[NAME.index('Avatar_Head')]
            top = [head[1][c] + turn(qm(head[0], inv(STAND[NAME.index('Avatar_Head')][0])), [0, 0.1, 0])[c] for c in range(3)]
            dot(*to(top), 15, (50, 40, 35))
            if mark:  # something held: a spot, with its size
                dot(*to(mark(t)), int(0.06 * scale), (60, 150, 60))
    full = W * COLS
    raw = b''.join(b'\x00' + bytes(img[y * full * 3:(y + 1) * full * 3]) for y in range(H * rows_n))
    chunk = lambda tag, d: struct.pack('>I', len(d)) + tag + d + struct.pack('>I', zlib.crc32(tag + d))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', full, H * rows_n, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
