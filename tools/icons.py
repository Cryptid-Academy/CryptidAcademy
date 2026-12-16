# The field guide's picture icons (KJ, 25 Nov: show, don't tell): white shapes on transparent, 128 px, tinted in the UI like the rest of
# assets/scene/Images/icons. Drawn at 4x and shrunk for smooth edges. Run with a Python that has Pillow (Blender's does):
#   <blender python> tools/icons.py assets/scene/Images/icons
import math, os, sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
N, SS = 128, 4
S = N * SS

def canvas():
    return Image.new('L', (S, S), 0)

def p(x, y):  # icon coordinates (0..128) to the big canvas
    return (x * SS, y * SS)

def rrect(d, cx, cy, w, h, ang, fill):  # rounded rectangle (a capsule) turned by ang degrees about its centre
    r = min(w, h) / 2
    a = math.radians(ang)
    ux, uy = math.cos(a), math.sin(a)  # along its length
    L = max(0, (h - w) / 2) if h >= w else 0
    ax, ay = cx - ux * L, cy - uy * L
    bx, by = cx + ux * L, cy + uy * L
    d.line([p(ax, ay), p(bx, by)], fill=fill, width=int(r * 2 * SS))
    for x, y in ((ax, ay), (bx, by)):
        d.ellipse([p(x - r, y - r), p(x + r, y + r)], fill=fill)

def save(name, im):
    im = im.resize((N, N), Image.LANCZOS)
    out = Image.new('RGBA', (N, N), (255, 255, 255, 0))
    out.putalpha(im)
    out.save(os.path.join(OUT, name + '.png'))
    print('made', name)

# eye: an almond, a clear iris ring, a solid pupil
im = canvas(); d = ImageDraw.Draw(im)
top = [(14 + 100 * t / 40, 64 - 40 * math.sin(math.pi * t / 40) ** 0.9) for t in range(41)]
bot = [(14 + 100 * t / 40, 64 + 40 * math.sin(math.pi * t / 40) ** 0.9) for t in range(40, -1, -1)]
d.polygon([p(x, y) for x, y in top + bot], fill=255)
d.ellipse([p(40, 40), p(88, 88)], fill=0)
d.ellipse([p(52, 52), p(76, 76)], fill=255)
save('eye', im)

# magnifier: a ring and a handle
im = canvas(); d = ImageDraw.Draw(im)
d.ellipse([p(14, 14), p(82, 82)], fill=255)
d.ellipse([p(26, 26), p(70, 70)], fill=0)
rrect(d, 94, 94, 14, 40, 45, 255)
save('magnifier', im)

# scales: a post, a beam, two hanging pans
im = canvas(); d = ImageDraw.Draw(im)
rrect(d, 64, 66, 9, 78, 90, 255)  # post (rotated: length along y)
d.polygon([p(36, 118), p(92, 118), p(80, 104), p(48, 104)], fill=255)  # base
rrect(d, 64, 30, 9, 92, 0, 255)  # beam
d.ellipse([p(56, 22), p(72, 38)], fill=255)
for cx in (24, 104):
    d.line([p(cx, 33), p(cx - 14, 76)], fill=255, width=3 * SS)
    d.line([p(cx, 33), p(cx + 14, 76)], fill=255, width=3 * SS)
    d.pieslice([p(cx - 20, 58), p(cx + 20, 98)], 0, 180, fill=255)
save('scales', im)

# note: two beamed eighth notes
im = canvas(); d = ImageDraw.Draw(im)
for hx in (38, 92):
    d.ellipse([p(hx - 18, 86), p(hx + 14, 110)], fill=255)
    d.rectangle([p(hx + 7, 24), p(hx + 14, 100)], fill=255)
d.polygon([p(45, 20), p(106, 8), p(106, 32), p(45, 44)], fill=255)
save('note', im)

# wave: an open hand, fingers fanned, with two swish arcs
im = canvas(); d = ImageDraw.Draw(im)
d.ellipse([p(34, 62), p(90, 118)], fill=255)  # palm
for ang, cx, cy, h in ((-100, 44, 46, 48), (-88, 58, 38, 54), (-76, 73, 40, 50), (-62, 86, 50, 42)):
    rrect(d, cx, cy, 13, h, ang, 255)
rrect(d, 30, 82, 13, 38, 28, 255)  # thumb
d.arc([p(2, 20), p(40, 70)], 150, 220, fill=255, width=4 * SS)
d.arc([p(88, 14), p(126, 64)], 320, 30, fill=255, width=4 * SS)
save('wave', im)

# gem: a cut stone with its facet lines cleared
im = canvas(); d = ImageDraw.Draw(im)
gem = [(34, 18), (94, 18), (118, 50), (64, 118), (10, 50)]
d.polygon([p(x, y) for x, y in gem], fill=255)
for a, b in (((10, 50), (118, 50)), ((34, 18), (50, 50)), ((94, 18), (78, 50)), ((50, 50), (64, 118)), ((78, 50), (64, 118))):
    d.line([p(*a), p(*b)], fill=0, width=int(3.2 * SS))
save('gem', im)

# prism: a triangle with a white ray in and a fan of rays out
im = canvas(); d = ImageDraw.Draw(im)
d.polygon([p(52, 20), p(98, 104), p(6, 104)], fill=255)
d.polygon([p(52, 44), p(77, 90), p(27, 90)], fill=0)
for y in (30, 52, 74):
    d.line([p(86, 62), p(122, y)], fill=255, width=4 * SS)
d.line([p(2, 62), p(34, 62)], fill=255, width=4 * SS)
save('prism', im)

# sun: a disc and eight rays
im = canvas(); d = ImageDraw.Draw(im)
d.ellipse([p(34, 34), p(94, 94)], fill=255)
for k in range(8):
    a = math.radians(k * 45)
    d.line([p(64 + 40 * math.cos(a), 64 + 40 * math.sin(a)), p(64 + 58 * math.cos(a), 64 + 58 * math.sin(a))], fill=255, width=7 * SS)
save('sun', im)

# lock: a body, a shackle, a keyhole
im = canvas(); d = ImageDraw.Draw(im)
d.rounded_rectangle([p(22, 56), p(106, 118)], radius=10 * SS, fill=255)
d.arc([p(36, 10), p(92, 90)], 180, 360, fill=255, width=11 * SS)
d.rectangle([p(36, 50), p(47, 60)], fill=255)
d.rectangle([p(81, 50), p(92, 60)], fill=255)
d.ellipse([p(55, 72), p(73, 90)], fill=0)
d.polygon([p(59, 86), p(69, 86), p(72, 104), p(56, 104)], fill=0)
save('lock', im)
