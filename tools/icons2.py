# Three more HUD icons (KJ, 25 Nov): a pawprint (the old footprint.png had a black background), "leaving" (an arrow with speed lines) and a hot-drink mug.
# White on transparent, 128 px, drawn at 4x. Run with a Python that has Pillow (Blender's does):
#   <blender python> tools/icons2.py assets/scene/Images/icons
import math, os, sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
N, SS = 128, 4
S = N * SS
p = lambda x, y: (x * SS, y * SS)

def canvas():
    return Image.new('L', (S, S), 0)

def save(name, im):
    im = im.resize((N, N), Image.LANCZOS)
    out = Image.new('RGBA', (N, N), (255, 255, 255, 0))
    out.putalpha(im)
    out.save(os.path.join(OUT, name + '.png'))
    print('made', name)

def ell(d, cx, cy, rx, ry, ang=0, fill=255):
    a = math.radians(ang)
    pts = [(cx + rx * math.cos(t) * math.cos(a) - ry * math.sin(t) * math.sin(a), cy + rx * math.cos(t) * math.sin(a) + ry * math.sin(t) * math.cos(a)) for t in [i * math.pi / 30 for i in range(60)]]
    d.polygon([p(x, y) for x, y in pts], fill=fill)

# pawprint: a big pad and four toes
im = canvas(); d = ImageDraw.Draw(im)
ell(d, 64, 84, 30, 24)
ell(d, 30, 58, 10, 15, -25)
ell(d, 50, 36, 11, 16, -8)
ell(d, 78, 36, 11, 16, 8)
ell(d, 98, 58, 10, 15, 25)
save('paw', im)

# leaving: an arrow heading away, with speed lines behind it
im = canvas(); d = ImageDraw.Draw(im)
d.polygon([p(70, 30), p(118, 64), p(70, 98), p(70, 78), p(46, 78), p(46, 50), p(70, 50)], fill=255)
for y, x0 in ((40, 12), (64, 4), (88, 12)):
    d.line([p(x0, y), p(34, y)], fill=255, width=7 * SS)
    d.ellipse([p(x0 - 3.5, y - 3.5), p(x0 + 3.5, y + 3.5)], fill=255)
    d.ellipse([p(30.5, y - 3.5), p(37.5, y + 3.5)], fill=255)
save('leave', im)

# mug: a cup, a handle, two curls of steam
im = canvas(); d = ImageDraw.Draw(im)
d.rounded_rectangle([p(20, 52), p(88, 112)], radius=10 * SS, fill=255)
d.ellipse([p(72, 62), p(112, 100)], fill=255)
d.ellipse([p(82, 72), p(102, 90)], fill=0)
d.rounded_rectangle([p(20, 52), p(88, 60)], radius=4 * SS, fill=255)
for cx in (38, 62):
    pts = [(cx + 6 * math.sin(t / 6.0), 44 - t * 1.5) for t in range(0, 22)]
    d.line([p(x, y) for x, y in pts], fill=255, width=6 * SS)
save('mug', im)
