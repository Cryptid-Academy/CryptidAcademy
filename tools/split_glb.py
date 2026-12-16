"""Split one GLB into several by root-node name: each output keeps only its roots and the meshes, materials, textures, images and
samplers they use (no Blender round trip, so KJ's materials come through untouched). Never overwrites its input. Run slim_glb.py on
each output afterwards: it repacks only the bytes still referenced and can shrink the images.
  python3 tools/split_glb.py in.glb out_dir name=prefix1,prefix2 name2=prefix3 ... rest=name3
A root goes to the first group with a prefix its name starts with; every other root goes to the `rest=` group (required, so nothing
is dropped silently). Writes out_dir/<name>.glb for each group and prints what went where.
"""
import json, struct, sys

def load(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    off = 20 + n
    return j, b[off:]  # BIN chunk kept whole (header included): slim_glb re-reads it

def save(path, j, bin_chunk):
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    out = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + len(bin_chunk)) + struct.pack('<I', len(js)) + b'JSON' + js + bin_chunk
    open(path, 'wb').write(out)

def tex_refs(o, out):
    # Every {"index": n} under a key ending in "Texture", at any depth (core PBR, normal, emissive, and extensions like sheen).
    if isinstance(o, dict):
        for k, v in o.items():
            if k.endswith('Texture') and isinstance(v, dict) and 'index' in v:
                out.append(v)
            tex_refs(v, out)
    elif isinstance(o, list):
        for v in o:
            tex_refs(v, out)
    return out

def subset(j, roots):
    j = json.loads(json.dumps(j))
    keep_nodes, stack = [], list(roots)
    while stack:
        i = stack.pop()
        keep_nodes.append(i)
        stack.extend(j['nodes'][i].get('children', []))
    nmap = {old: new for new, old in enumerate(sorted(keep_nodes))}
    nodes = [j['nodes'][o] for o in sorted(keep_nodes)]
    mmap, meshes, matmap, mats = {}, [], {}, []
    for nd in nodes:
        if 'children' in nd:
            nd['children'] = [nmap[c] for c in nd['children']]
        if 'mesh' in nd:
            if nd['mesh'] not in mmap:
                mmap[nd['mesh']] = len(meshes)
                meshes.append(j['meshes'][nd['mesh']])
            nd['mesh'] = mmap[nd['mesh']]
    for m in meshes:
        for p in m['primitives']:
            if 'material' in p:
                if p['material'] not in matmap:
                    matmap[p['material']] = len(mats)
                    mats.append(j['materials'][p['material']])
                p['material'] = matmap[p['material']]
    tmap, texs, imap, imgs, smap, samps = {}, [], {}, [], {}, []
    for ref in tex_refs(mats, []):
        if ref['index'] not in tmap:
            t = j['textures'][ref['index']]
            if 'source' in t:
                if t['source'] not in imap:
                    imap[t['source']] = len(imgs)
                    imgs.append(j['images'][t['source']])
                t['source'] = imap[t['source']]
            if 'sampler' in t:
                if t['sampler'] not in smap:
                    smap[t['sampler']] = len(samps)
                    samps.append(j['samplers'][t['sampler']])
                t['sampler'] = smap[t['sampler']]
            tmap[ref['index']] = len(texs)
            texs.append(t)
        ref['index'] = tmap[ref['index']]
    j['nodes'], j['meshes'], j['materials'], j['textures'], j['images'], j['samplers'] = nodes, meshes, mats, texs, imgs, samps
    j['scenes'] = [{'name': j['scenes'][0].get('name', 'Scene'), 'nodes': [nmap[r] for r in roots]}]
    j['scene'] = 0
    for k in ('textures', 'images', 'samplers', 'materials'):
        if not j[k]:
            del j[k]
    return j

def main(src, out_dir, specs):
    j, bin_chunk = load(src)
    groups, rest = [], None
    for s in specs:
        name, prefixes = s.split('=', 1)
        if name == 'rest':
            rest = prefixes
        else:
            groups.append((name, tuple(prefixes.split(','))))
    assert rest, 'rest=<name> is required'
    picked = {name: [] for name, _ in groups}
    picked[rest] = []
    for r in j['scenes'][j.get('scene', 0)]['nodes']:
        nm = j['nodes'][r].get('name', '')
        picked[next((name for name, pre in groups if nm.startswith(pre)), rest)].append(r)
    for name, roots in picked.items():
        assert roots, f'group {name} is empty'
        dst = f'{out_dir}/{name}.glb'
        assert dst != src
        save(dst, subset(j, roots), bin_chunk)
        print(name, len(roots), 'roots:', ', '.join(sorted(j['nodes'][r].get('name', '?') for r in roots)))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
