"""Lighter GLBs with no visible change, and gold that reads as gold. Run in Blender:
   blender -b --factory-startup --python tools/tune_glb.py -- in.glb out.glb
- KJ's clean gold was three flat-colour maps with metalness 1: pale and mirror-like, it took the sky's colour and read as silver.
  It becomes three numbers: a deeper gold, a little rougher, with a faint glow so it stays gold in shade (KJ, 14 Dec).
- A texture that is one flat colour ships as 8 x 8; a texture stored twice ships once; unused images are dropped."""
import json, os, struct, sys, tempfile
import bpy
import numpy as np

src, dst = sys.argv[sys.argv.index('--') + 1:][:2]
T = tempfile.mkdtemp()
b = open(src, 'rb').read()
n = struct.unpack('<I', b[12:16])[0]
g = json.loads(b[20:20 + n])
BIN = b[28 + n:]
view = lambda i: BIN[g['bufferViews'][i].get('byteOffset', 0):g['bufferViews'][i].get('byteOffset', 0) + g['bufferViews'][i]['byteLength']]

for m in g.get('materials', []):
    if m['name'].startswith('Shiny Gold'):
        for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture', 'extensions'):
            m.pop(k, None)
        m['pbrMetallicRoughness'] = {'baseColorFactor': [0.83, 0.50, 0.11, 1], 'metallicFactor': 0.75, 'roughnessFactor': 0.42}
        m['emissiveFactor'] = [0.07, 0.035, 0.004]


def refs(node):  # every texture reference in the materials
    if isinstance(node, dict):
        for k, v in node.items():
            if k.endswith('Texture') and isinstance(v, dict) and 'index' in v:
                yield v
            yield from refs(v)
    elif isinstance(node, list):
        for v in node:
            yield from refs(v)


images, textures = g.get('images', []), g.get('textures', [])
# Metal/rough maps alone go to 256 px: they hold broad values, and the difference cannot be seen.
rough, other = set(), set()
for m in g.get('materials', []):
    for key, ref in [(k, v) for d in (m, m.get('pbrMetallicRoughness', {})) for k, v in d.items() if k.endswith('Texture')]:
        (rough if key in ('metallicRoughnessTexture', 'occlusionTexture') else other).add(textures[ref['index']]['source'])
data = [view(im['bufferView']) for im in images]
flat = 0
for i, im in enumerate(images):
    f = os.path.join(T, '%d.in' % i)
    open(f, 'wb').write(data[i])
    p = bpy.data.images.load(f)
    p.colorspace_settings.name = 'Non-Color'
    w, h = p.size
    if max(w, h) <= 8:
        continue
    px = np.empty(w * h * 4, np.float32)
    p.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    one_colour = (px.max(0) - px.min(0)).max() <= 6 / 255
    if one_colour:
        p.scale(8, 8)
        flat += 1
    elif i in rough - other and max(w, h) > 256:
        p.scale(max(1, w * 256 // max(w, h)), max(1, h * 256 // max(w, h)))
    else:
        continue
    kind = 'PNG' if one_colour else 'JPEG'
    out = os.path.join(T, '%d.%s' % (i, kind.lower()))
    p.file_format = kind
    p.filepath_raw = out
    p.save(quality=88)
    data[i] = open(out, 'rb').read()
    im['mimeType'] = 'image/' + kind.lower()

# Keep only the images materials still use, one of each.
keep, new_images, new_data = {}, [], []
new_textures, tex_map = [], {}
for ref in refs(g.get('materials', [])):
    old = ref['index']
    if old not in tex_map:
        t = dict(textures[old])
        d = data[t['source']]
        if d not in keep:
            keep[d] = len(new_images)
            new_images.append(images[t['source']])
            new_data.append(d)
        t['source'] = keep[d]
        if t not in new_textures:
            new_textures.append(t)
        tex_map[old] = new_textures.index(t)
    ref['index'] = tex_map[old]
# (references are rewritten once: each dict is visited once by refs)

image_views = {im['bufferView'] for im in images}
views, blobs, remap = [], [], {}
for k, v in enumerate(g['bufferViews']):
    if k in image_views:
        continue
    remap[k] = len(views)
    views.append(v)
    blobs.append(view(k))
for a in g['accessors']:
    if 'bufferView' in a:
        a['bufferView'] = remap[a['bufferView']]
for im, d in zip(new_images, new_data):
    im['bufferView'] = len(views)
    views.append({'buffer': 0, 'byteLength': len(d)})
    blobs.append(d)
out = bytearray()
for v, d in zip(views, blobs):
    out += b'\0' * (-len(out) % 4)
    v['byteOffset'] = len(out)
    v['byteLength'] = len(d)
    out += d
out += b'\0' * (-len(out) % 4)
g['bufferViews'] = views
g['buffers'][0]['byteLength'] = len(out)
dropped = len(images) - len(new_images)
if images:
    g['images'], g['textures'] = new_images, new_textures
used = set()
for m in g.get('materials', []):
    used.update(m.get('extensions', {}))
for name in ('KHR_materials_specular', 'KHR_materials_ior'):
    if name in g.get('extensionsUsed', []) and name not in used:
        g['extensionsUsed'].remove(name)
js = json.dumps(g, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
open(dst, 'wb').write(b'glTF' + struct.pack('<II', 2, 28 + len(js) + len(out)) + struct.pack('<I', len(js)) + b'JSON' + js
                      + struct.pack('<I', len(out)) + b'BIN\0' + bytes(out))
print('TUNE', os.path.basename(dst), 'flat', flat, 'dropped', dropped, 'images', len(new_images),
      round(len(b) / 1e6, 2), '->', round(os.path.getsize(dst) / 1e6, 2), 'MB')
