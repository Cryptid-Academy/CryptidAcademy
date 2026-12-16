"""Slim a GLB: repack only the bytes something refers to (an exporter had left a whole orphaned texture in the outline shells), optionally drop
vertex UVs (an unlit black outline shell has no texture) and shrink embedded images. Never overwrites its input. Run with Blender's python (it ships Pillow):
  /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/slim_glb.py in.glb out.glb [--no-uv] [--img 256] [--tier gilded|iridescent] [--emit 0.3] [--grey Plant] [--half Name,Name]
--no-normals takes out the bump maps (KJ, 15 Dec: the furnished interior).
--half halves the size of the images whose name holds one of these (KJ, 15 Dec: the cobblestone and iron pictures).
--emit makes every material glow faintly with its own base colour (KJ, 2 Dec: 0.1 to 0.2): the basecolor texture as its emissive texture, at that strength.
--tier bakes a gilded or iridescent copy of a bait or sample (KJ, 2 Dec): the basecolor textures retinted and the material's own metal, gloss and glow.
Gilded is baked gold, like the creatures' tier textures. Iridescent cycles through colours like the creatures (KJ, 2 Dec): its texture is baked pale
and the game tints it with a moving hue (src/client/itemModel.ts). That tint replaces the whole model's material in one go, so the iridescent copy has
one material: its basecolor and normal textures side by side in one atlas (UVs moved onto their tile), also written next to the .glb as
<name>.jpg and <name>_normal.jpg for the game to use. --img sets each tile's size.
"""
import colorsys, io, json, struct, sys
from PIL import Image, ImageOps

GOLD_DARK, GOLD, GOLD_LIGHT = (0.36, 0.22, 0.05), (0.95, 0.76, 0.30), (1.0, 0.95, 0.72)
# Per tier: the material's metal/roughness (its ORM texture is dropped: those multiply, and its metal channel is 0) and a faint glow so it reads at dusk.
TIER_PBR = {
    'gilded': {'metallicFactor': 0.7, 'roughnessFactor': 0.3, 'emissive': (0.95 * 0.14, 0.76 * 0.14, 0.30 * 0.14)},
    'iridescent': {'metallicFactor': 0.3, 'roughnessFactor': 0.2, 'emissive': (0.10, 0.13, 0.15)},
}

def _ramp(l, stops):
    (a, b) = (stops[0], stops[1]) if l < 0.5 else (stops[1], stops[2])
    f = l * 2 if l < 0.5 else l * 2 - 1
    return tuple(x + (y - x) * f for x, y in zip(a, b))

# Gilded: the texture's light and shade on a gold ramp, a little of its own colour kept. Iridescent: lifted pale, under a rainbow running
# diagonally across the texture (its UV islands scatter it into a sheen over the model).
def retint(pic, tier):
    alpha = pic.getchannel('A') if pic.mode in ('RGBA', 'LA') else None
    rgb = pic.convert('RGB')
    w, h = rgb.size
    px = rgb.load()
    # The texture's own light and shade stretched to the full range first (KJ's textures are mostly mid-brown: unstretched, the gold came out flat).
    lum = sorted(rgb.convert('L').getdata())
    lo, hi = lum[len(lum) // 20] / 255, lum[len(lum) * 19 // 20] / 255
    span = max(hi - lo, 0.05)
    for y in range(h):
        for x in range(w):
            r, g, b = (c / 255 for c in px[x, y])
            l = min(1.0, max(0.0, (0.299 * r + 0.587 * g + 0.114 * b - lo) / span))
            if tier == 'gilded':
                t = _ramp(l, (GOLD_DARK, GOLD, GOLD_LIGHT))
                o = tuple(tc * 0.85 + oc * 0.15 for tc, oc in zip(t, (r, g, b)))
            else:
                p = 0.3 + 0.7 * l
                o = (p, p * 0.98, p * 0.96) # a faint warm pearl: the game's hue goes over it
            px[x, y] = tuple(min(255, int(c * 255 + 0.5)) for c in o)
    if alpha is not None:
        rgb.putalpha(alpha)
    return rgb

def load(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    off = 20 + n
    bl = struct.unpack('<I', b[off:off + 4])[0]
    return j, b[off + 8:off + 8 + bl]

def save(path, j, bin_):
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    bin_ += b'\0' * (-len(bin_) % 4)
    out = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(bin_)) + b'BIN\0' + bin_
    open(path, 'wb').write(out)

GUTTER = 4 # px each side of an atlas tile, its edge pixels stretched into it so neighbours never bleed

def _img(j, bin_, i):
    v = j['bufferViews'][j['images'][i]['bufferView']]
    return Image.open(io.BytesIO(bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]))

def _tile(pic, t):
    inner = pic.convert('RGB').resize((t - 2 * GUTTER, t))
    out = Image.new('RGB', (t, t))
    out.paste(inner, (GUTTER, 0))
    out.paste(inner.crop((0, 0, 1, t)).resize((GUTTER, t)), (0, 0))
    out.paste(inner.crop((t - 2 * GUTTER - 1, 0, t - 2 * GUTTER, t)).resize((GUTTER, t)), (t - GUTTER, 0))
    return out

# Iridescent: every material's basecolor (baked pale) and normal texture into one atlas, one material, each primitive's UVs moved onto its tile.
def atlas(j, bin_, dst, t):
    mats = j['materials']
    tex = lambda m, k: j['textures'][m[k]['index']]['source'] if k in m else None
    n = len(mats)
    base, norm = Image.new('RGB', (t * n, t)), Image.new('RGB', (t * n, t), (128, 128, 255))
    for i, m in enumerate(mats):
        b = tex(m.get('pbrMetallicRoughness', {}), 'baseColorTexture')
        base.paste(_tile(retint(_img(j, bin_, b), 'iridescent') if b is not None else Image.new('RGB', (t, t), (230, 226, 220)), t), (i * t, 0))
        nm = tex(m, 'normalTexture')
        if nm is not None:
            norm.paste(_tile(_img(j, bin_, nm), t), (i * t, 0))
    extra = bytearray(bin_)
    def put(raw):
        extra.extend(b'\0' * (-len(extra) % 4))
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(extra), 'byteLength': len(raw)})
        extra.extend(raw)
        return len(j['bufferViews']) - 1
    files = []
    for pic, suffix in ((base, ''), (norm, '_normal')):
        buf = io.BytesIO()
        pic.save(buf, 'JPEG', quality=85)
        open(dst[:-4] + suffix + '.jpg', 'wb').write(buf.getvalue())
        files.append(put(buf.getvalue()))
    j['images'] = [{'name': 'atlas', 'mimeType': 'image/jpeg', 'bufferView': files[0]}, {'name': 'atlas_normal', 'mimeType': 'image/jpeg', 'bufferView': files[1]}]
    j['textures'] = [{'sampler': 0, 'source': 0}, {'sampler': 0, 'source': 1}]
    j['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 10497}] # clamp across the tiles
    t_ = TIER_PBR['iridescent']
    j['materials'] = [{'name': 'Iridescent', 'normalTexture': {'index': 1}, 'emissiveFactor': list(t_['emissive']),
                       'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': t_['metallicFactor'], 'roughnessFactor': t_['roughnessFactor']}}]
    for m in j['meshes']:
        for p in m['primitives']:
            i = p.get('material', 0)
            p['material'] = 0
            a = dict(j['accessors'][p['attributes']['TEXCOORD_0']])
            v = j['bufferViews'][a['bufferView']]
            off, st = v.get('byteOffset', 0) + a.get('byteOffset', 0), v.get('byteStride', 8)
            uv = bytearray()
            for k in range(a['count']):
                u, w = struct.unpack_from('<2f', bin_, off + k * st)
                uv += struct.pack('<2f', (i * t + GUTTER + u * (t - 2 * GUTTER)) / (t * n), w)
            a['bufferView'], a['byteOffset'] = put(bytes(uv)), 0
            us = [struct.unpack_from('<f', uv, k * 8)[0] for k in range(a['count'])]
            a['min'], a['max'] = [min(us), a['min'][1]] if 'min' in a else a.get('min'), [max(us), a['max'][1]] if 'max' in a else a.get('max')
            if a['min'] is None: a.pop('min'); a.pop('max')
            j['accessors'].append(a)
            p['attributes']['TEXCOORD_0'] = len(j['accessors']) - 1
    return bytes(extra)

# A grey, unlit copy (KJ, 14 Dec: the Grey mushroom is the Night mushroom without its glow): the pictures of the materials whose
# name holds `match` lose their colour, and every material loses its glow.
def greyed(j, match):
    srcs = set()
    for mat in j.get('materials', []):
        mat.pop('emissiveTexture', None)
        mat.pop('emissiveFactor', None)
        base = mat.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if base and match in mat.get('name', ''):
            srcs.add(j['textures'][base['index']]['source'])
    return srcs

def greyscale(pic):
    g = ImageOps.grayscale(pic.convert('RGB'))
    return ImageOps.colorize(g, (0, 0, 0), (240, 246, 255))

# Takes the bump (normal) pictures out, with the pictures nothing else uses (KJ, 15 Dec: indoors, to save phone memory).
def drop_normals(j):
    for m in j.get('materials', []):
        m.pop('normalTexture', None)
    for mesh in j['meshes']:
        for p in mesh['primitives']:
            p['attributes'].pop('TANGENT', None) # only bump maps read them
    slots = []
    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k.endswith('Texture') and isinstance(v, dict):
                    slots.append(v)
                walk(v)
        elif isinstance(o, list):
            for x in o:
                walk(x)
    walk(j.get('materials', []))
    textures = sorted({s['index'] for s in slots})
    images = sorted({j['textures'][i]['source'] for i in textures})
    for s in slots:
        s['index'] = textures.index(s['index'])
    j['textures'] = [{**j['textures'][i], 'source': images.index(j['textures'][i]['source'])} for i in textures]
    j['images'] = [j['images'][i] for i in images]

def main(src, dst, no_uv, img, tier=None, emit=0.0, grey=None, half=(), no_normals=False):
    assert src != dst
    assert tier in (None, 'gilded', 'iridescent'), tier
    j, bin_ = load(src)
    base_imgs = set()
    if no_normals:
        drop_normals(j)
    if tier == 'iridescent':
        bin_ = atlas(j, bin_, dst, img or 512)
        img = 0 # the atlas is already at size
    elif tier:
        for mat in j.get('materials', []):
            pbr = mat.setdefault('pbrMetallicRoughness', {})
            if 'baseColorTexture' in pbr:
                base_imgs.add(j['textures'][pbr['baseColorTexture']['index']]['source'])
            pbr.pop('metallicRoughnessTexture', None)
            t = TIER_PBR[tier]
            pbr['metallicFactor'], pbr['roughnessFactor'] = t['metallicFactor'], t['roughnessFactor']
            mat['emissiveFactor'] = list(t['emissive'])
            mat.pop('emissiveTexture', None)
    grey_imgs = greyed(j, grey) if grey else set()
    if no_uv:
        for m in j['meshes']:
            for p in m['primitives']:
                p['attributes'].pop('TEXCOORD_0', None)
    if emit:
        for mat in j.get('materials', []):
            base = mat.get('pbrMetallicRoughness', {}).get('baseColorTexture')
            if base:
                mat['emissiveTexture'] = {'index': base['index']}
                mat['emissiveFactor'] = [emit, emit, emit]
    used = set()
    for m in j['meshes']:
        for p in m['primitives']:
            used.update(p['attributes'].values())
            if 'indices' in p:
                used.add(p['indices'])
    for a in j.get('animations', []):
        for s in a['samplers']:
            used.update([s['input'], s['output']])
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s:
            used.add(s['inverseBindMatrices'])
    amap = {old: new for new, old in enumerate(sorted(used))}
    new_bin = bytearray()
    bvs, bvmap = [], {}

    def add_view(old, data=None):
        if old in bvmap and data is None:
            return bvmap[old]
        v = j['bufferViews'][old]
        raw = data if data is not None else bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        new_bin.extend(b'\0' * (-len(new_bin) % 4))
        nv = {'buffer': 0, 'byteOffset': len(new_bin), 'byteLength': len(raw)}
        if 'byteStride' in v:
            nv['byteStride'] = v['byteStride']
        if 'target' in v:
            nv['target'] = v['target']
        new_bin.extend(raw)
        bvs.append(nv)
        if data is None:
            bvmap[old] = len(bvs) - 1
        return len(bvs) - 1

    accs = []
    for old in sorted(used):
        a = dict(j['accessors'][old])
        if 'bufferView' in a:
            a['bufferView'] = add_view(a['bufferView'])
        accs.append(a)
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: amap[v] for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] = amap[p['indices']]
    for a in j.get('animations', []):
        for s in a['samplers']:
            s['input'], s['output'] = amap[s['input']], amap[s['output']]
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s:
            s['inverseBindMatrices'] = amap[s['inverseBindMatrices']]
    for n_im, im in enumerate(j.get('images', [])):
        if 'bufferView' not in im:
            continue
        v = j['bufferViews'][im['bufferView']]
        raw = bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        halve = any(h in im.get('name', '') for h in half)
        # an image already small enough keeps its bytes (no second round of JPEG loss)
        if halve or (img and max(Image.open(io.BytesIO(raw)).size) > img) or n_im in base_imgs or n_im in grey_imgs:
            pic = Image.open(io.BytesIO(raw))
            if img:
                pic.thumbnail((img, img))
            if halve:
                pic = pic.resize((max(1, pic.width // 2), max(1, pic.height // 2)), Image.LANCZOS)
            if n_im in base_imgs:
                pic = retint(pic, tier)
            if n_im in grey_imgs:
                pic = greyscale(pic)
            buf = io.BytesIO()
            if im.get('mimeType') == 'image/jpeg':
                pic.convert('RGB').save(buf, 'JPEG', quality=82)
            else:
                pic.save(buf, 'PNG', optimize=True)
            raw = buf.getvalue()
        im['bufferView'] = add_view(im['bufferView'], raw)
    j['accessors'], j['bufferViews'] = accs, bvs
    j['buffers'] = [{'byteLength': len(new_bin)}]
    save(dst, j, bytes(new_bin))

if __name__ == '__main__':
    a = sys.argv[1:]
    main(a[0], a[1], '--no-uv' in a, int(a[a.index('--img') + 1]) if '--img' in a else 0, a[a.index('--tier') + 1] if '--tier' in a else None,
         float(a[a.index('--emit') + 1]) if '--emit' in a else 0.0, a[a.index('--grey') + 1] if '--grey' in a else None,
         a[a.index('--half') + 1].split(',') if '--half' in a else (), '--no-normals' in a)
