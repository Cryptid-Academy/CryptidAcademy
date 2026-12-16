# A skin for each Sanctuary mutation, made from each creature's toon texture. The toon shading is kept as the brightness; the mutation is
# a colour ramp over it plus a pattern. The pattern is painted in 3D (KJ, 27 Nov: painted flat on the UV layout it broke into blocks at
# the seams): every texel is given its place on the model in its rest pose, so patches flow across the body, moss and frost settle on
# what faces up, and the specks stay round. New skin files only; the model and the toon texture are never touched.
#   Blender -b --factory-startup -P tools/mutation_textures.py -- assets/scene/Models/Creatures [size]
import glob, os, sys
import bpy
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
ROOT = args[0]
N = int(args[1]) if len(args) > 1 else 512
PAD = 8  # texels painted past each UV island, so mipmaps never pull in the background


def surface(glb):
    """For every texel: position (in creature heights, feet at 0), normal, and whether it is on or just beside the model."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    for a in bpy.data.armatures:
        a.pose_position = 'REST'
    dg = bpy.context.evaluated_depsgraph_get()
    obj = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers))
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    mw = np.array(ev.matrix_world)
    co = np.array([v.co[:] for v in me.vertices]) @ mw[:3, :3].T + mw[:3, 3]
    nor = np.array([v.normal[:] for v in me.vertices]) @ np.linalg.inv(mw[:3, :3])
    nor /= np.maximum(1e-9, np.linalg.norm(nor, axis=1))[:, None]
    lo, hi = co.min(0), co.max(0)
    co = (co - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]) / (hi[2] - lo[2])
    uvs = me.uv_layers.active.data
    pos = np.zeros((N, N, 3), np.float32)
    nrm = np.zeros((N, N, 3), np.float32)
    on = np.zeros((N, N), bool)
    for tri in me.loop_triangles:
        p = np.array([[uvs[l].uv[0] * N, (1 - uvs[l].uv[1]) * N] for l in tri.loops])  # image rows run downwards
        x0, y0 = np.clip(np.floor(p.min(0) - 1).astype(int), 0, N - 1)
        x1, y1 = np.clip(np.ceil(p.max(0) + 1).astype(int), 0, N - 1)
        d = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
        if abs(d) < 1e-9:
            continue
        xx, yy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        a = ((p[1, 1] - p[2, 1]) * (xx - p[2, 0]) + (p[2, 0] - p[1, 0]) * (yy - p[2, 1])) / d
        b = ((p[2, 1] - p[0, 1]) * (xx - p[2, 0]) + (p[0, 0] - p[2, 0]) * (yy - p[2, 1])) / d
        w = np.stack([a, b, 1 - a - b], -1)
        inside = (w >= -0.01).all(-1)
        iy, ix = (yy[inside] - 0.5).astype(int), (xx[inside] - 0.5).astype(int)
        v = list(tri.vertices)
        pos[iy, ix] = w[inside] @ co[v]
        nrm[iy, ix] = w[inside] @ nor[v]
        on[iy, ix] = True
    for _ in range(PAD):
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            grow = ~on & np.roll(on, step, axis)
            pos[grow] = np.roll(pos, step, axis)[grow]
            nrm[grow] = np.roll(nrm, step, axis)[grow]
            on |= grow
    return pos, nrm, on


# ---------- Noise in space ----------
def lattice(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def noise(p, freq, seed):
    q = p * freq
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * lattice(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
    return out


def fbm(p, freq, seed):
    return noise(p, freq, seed) * 0.62 + noise(p, freq * 2.1, seed + 1) * 0.26 + noise(p, freq * 4.3, seed + 2) * 0.12


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(lum, stops):
    s = np.array(stops, dtype=np.float32)
    at = np.clip(lum, 0, 1) * (len(s) - 1)
    lo = np.clip(at.astype(int), 0, len(s) - 2)
    t = (at - lo)[..., None]
    return s[lo] * (1 - t) + s[lo + 1] * t


def over(base, colour, mask):
    m = np.clip(mask, 0, 1)[..., None]
    return base * (1 - m) + np.asarray(colour, dtype=np.float32) * m


def specks(p, on, count, radius, seed):
    """Small round glints at random places on the surface (radius in creature heights)."""
    pts = p[on]
    rng = np.random.default_rng(seed)
    chosen = []
    for i in rng.permutation(len(pts)):
        if all(np.sum((pts[i] - c) ** 2) > (radius * 5) ** 2 for c in chosen):
            chosen.append(pts[i])
        if len(chosen) == count:
            break
    out = np.zeros(p.shape[:2], np.float32)
    for c in chosen:
        d = np.sqrt(np.sum((p - c) ** 2, axis=-1))
        out = np.maximum(out, 1 - smooth(radius * 0.45, radius, d))
    return out * on


# ---------- The looks: l = toon brightness, p = place, n = normal ----------
def moonlit(l, p, n, on):
    c = ramp(l, [[0.04, 0.05, 0.17], [0.13, 0.17, 0.43], [0.29, 0.38, 0.74], [0.72, 0.80, 1.0]])  # night blue, so it never reads as frost
    c = over(c, [0.80, 0.88, 1.0], smooth(0.35, 0.95, n[..., 2]) * 0.55)  # moonlight from above
    return over(c, [1.0, 0.92, 0.55], specks(p, on, 70, 0.016, 11))  # gold stars


def mossy(l, p, n, on):
    c = ramp(l, [[0.10, 0.07, 0.03], [0.34, 0.24, 0.11], [0.56, 0.45, 0.24], [0.78, 0.70, 0.46]])
    moss = ramp(l, [[0.05, 0.14, 0.03], [0.21, 0.40, 0.10], [0.43, 0.64, 0.18], [0.72, 0.85, 0.40]])
    # moss gathers on what faces up (head, shoulders, back of the arms) and thins out below, with a ragged edge
    grow = fbm(p, 6.0, 21) * 0.75 + np.clip(n[..., 2], -0.3, 1) * 0.30 + (p[..., 2] - 0.55) * 0.16
    patch = smooth(0.50, 0.56, grow + (noise(p, 34.0, 25) - 0.5) * 0.10)
    c = c * (1 - patch[..., None]) + moss * patch[..., None]
    c = over(c, [0.62, 0.80, 0.30], smooth(0.62, 0.75, noise(p, 55.0, 27)) * patch * 0.6)  # a fine fleck in the moss
    return over(c, [0.98, 0.86, 0.90], specks(p, on & (patch > 0.9), 22, 0.010, 23))  # tiny blossoms


def ember(l, p, n, on):
    c = ramp(l, [[0.02, 0.01, 0.01], [0.13, 0.06, 0.05], [0.27, 0.13, 0.09], [0.45, 0.25, 0.16]])
    warp = np.stack([noise(p, 9.0, 33 + k) for k in range(3)], -1) - 0.5
    ridge = np.abs(noise(p + warp * 0.08, 8.0, 31) - 0.5)
    c = over(c, [0.92, 0.22, 0.02], 1 - smooth(0.012, 0.050, ridge))
    return over(c, [1.0, 0.86, 0.30], 1 - smooth(0.004, 0.018, ridge))  # the hot heart of each crack


def frost(l, p, n, on):
    c = ramp(l, [[0.07, 0.22, 0.34], [0.24, 0.60, 0.76], [0.66, 0.92, 0.98], [0.97, 1.0, 1.0]])
    rime = smooth(0.52, 0.66, fbm(p, 9.0, 41) * 0.7 + np.clip(n[..., 2], -0.2, 1) * 0.34)  # snow lies on top
    c = over(c, [0.95, 0.99, 1.0], rime * 0.9)
    return over(c, [1.0, 1.0, 1.0], specks(p, on, 40, 0.009, 43))


def shadow(l, p, n, on):
    c = ramp(l, [[0.01, 0.0, 0.03], [0.07, 0.03, 0.14], [0.17, 0.08, 0.31], [0.40, 0.20, 0.62]])
    c = c * (0.55 + 0.45 * smooth(0.0, 0.6, p[..., 2]))[..., None]  # it fades into the ground
    warp = np.stack([noise(p, 4.0, 53 + k) for k in range(3)], -1) - 0.5
    wisp = np.abs(noise(p * np.array([1.0, 1.0, 0.55]) + warp * 0.22, 6.5, 51) - 0.5)
    return over(c, [0.62, 0.30, 0.95], (1 - smooth(0.006, 0.040, wisp)) * 0.9)


LOOKS = {'moonlit': moonlit, 'mossy': mossy, 'ember': ember, 'frost': frost, 'shadow': shadow}


def load(path):
    im = bpy.data.images.load(path)
    im.scale(N, N)
    px = np.empty(N * N * 4, np.float32)
    im.pixels.foreach_get(px)
    return px.reshape(N, N, 4)[::-1, :, :3].copy()


def save(rgb, path):
    im = bpy.data.images.new('out', N, N, alpha=False)
    px = np.ones((N, N, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)[::-1]
    im.pixels.foreach_set(px.ravel())
    im.filepath_raw = path
    im.file_format = 'JPEG'
    im.save(quality=88)
    bpy.data.images.remove(im)


for toon in sorted(glob.glob(os.path.join(ROOT, 'toon', '*_toon.jpg'))):
    name = os.path.basename(toon).split('_')[0]
    models = sorted(glob.glob(os.path.join(ROOT, f'{name}_*.glb')))
    assert len(models) == 1, f'one model expected for {name}: {models}'
    pos, nrm, on = surface(models[0])
    rgb = load(toon)
    lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    lo, hi = np.percentile(lum[on], 1), np.percentile(lum[on], 99)
    lum = np.clip((lum - lo) / max(1e-6, hi - lo), 0, 1)
    for look_name, look in LOOKS.items():
        save(look(lum, pos, nrm, on), toon.replace('_toon.jpg', f'_toon_{look_name}.jpg'))
    print('made', name, f'{on.mean():.0%} of the texture painted')
