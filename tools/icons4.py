# The link icon (KJ, 27 Nov: "invite a friend" should look like a web link, not a paw): two chain links on a slant.
# White on transparent, 128 px, drawn at 4x:   <blender python> tools/icons4.py assets/scene/Images/icons
import os, sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
N, SS = 128, 4
S = N * SS
im = Image.new('L', (S, S), 0)

def link(cx):
    layer = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle([(cx - 38) * SS, 40 * SS, (cx + 38) * SS, 88 * SS], radius=24 * SS, outline=255, width=13 * SS)
    return layer

a, b = link(42), link(86)
im.paste(255, (0, 0), a)
im.paste(255, (0, 0), b)
im = im.rotate(45, resample=Image.BICUBIC).resize((N, N), Image.LANCZOS)
out = Image.new('RGBA', (N, N), (255, 255, 255, 0))
out.putalpha(im)
out.save(os.path.join(OUT, 'link.png'))
print('made link')
