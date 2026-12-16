# The magnifying glass labels (world/lens.ts): one picture per item, the dark rounded plate with the item's glyph already on it, so a label
# is a single plane (KJ, 29 Nov: a separate glyph plane vanished up close). Writes assets/scene/Images/lens/<itemId>.png. Run again after
# adding an item or redrawing a glyph, with a Python that has Pillow (Blender's does):
#   /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/lens_art.py
import json, os, re
from PIL import Image

IMG = 'assets/scene/Images'
SIZE = (380, 112)  # the 1.9 x 0.56 m plate at 200 px a metre
GLYPH = 80         # 0.4 m, centred 0.66 m left of the middle
DARK = (22, 20, 17)

def glyph(i):  # the same choice as itemGlyph in src/client/ui/kit.tsx
    if 'mothman' in i and i.startswith('bait'): return 'mushroom'
    if i.startswith('bait_'): return 'berries'
    forage = {'forage_clover': 'clover', 'forage_toadstool': 'mushroom', 'forage_thistle': 'thistle', 'forage_marsh_flower': 'flower'}
    if i in forage: return forage[i]
    if re.search('footprint|print|handprint', i): return 'footprint'
    if re.search('hair|fleece|beard', i): return 'tuft'
    if 'feather' in i: return 'feather'
    return 'dust' if 'dust' in i else 'sample'

os.makedirs(f'{IMG}/lens', exist_ok=True)
plate_alpha = Image.open(f'{IMG}/roundedPanel.png').convert('RGBA').resize(SIZE, Image.LANCZOS).getchannel('A')
for item in json.load(open('shared/data/items.json')):
    hex_ = item.get('color', '#f4ead2')
    tint = tuple(round((int(hex_[k:k + 2], 16) / 255 * 0.6 + 0.4) * 255) for k in (1, 3, 5))  # lightened to read on the dark plate
    out = Image.new('RGBA', SIZE, DARK + (255,))
    mask = Image.open(f'{IMG}/icons/{glyph(item["id"])}.png').convert('RGBA').getchannel('A').resize((GLYPH, GLYPH), Image.LANCZOS)
    out.paste(Image.new('RGBA', (GLYPH, GLYPH), tint + (255,)), (58 - GLYPH // 2, SIZE[1] // 2 - GLYPH // 2), mask)
    out.putalpha(plate_alpha)
    out.save(f'{IMG}/lens/{item["id"]}.png', optimize=True)

# The plate's shape, as its own mask (grey = how solid, in the colour channels and in alpha). The phone client multiplies an alphaTexture's
# alpha by the brightness of its colours (godot-explorer dcl_unlit_alpha.gdshader), so the dark plate used as its own mask all but vanished.
Image.merge('RGBA', (plate_alpha,) * 4).save(f'{IMG}/lensMask.png', optimize=True)
