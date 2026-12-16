# The Mothman set's parcel (KJ, 10 Dec: "need cuter parcel icon"): a chubby kraft-paper box with a gold ribbon, a big bow and a wax seal
# stamped with a little moth; and the same box opened and empty, for a refused claim. Full colour, dark outline, 512 px, drawn at 4x:
#   <python with Pillow> tools/parcel.py assets/scene/Images
import math, os, sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
N, SS = 512, 4
S = N * SS
INK = (52, 30, 22, 255)
KRAFT, KRAFT_D, KRAFT_L = (214, 160, 102, 255), (176, 122, 72, 255), (232, 188, 132, 255)
GOLD, GOLD_D = (246, 206, 108, 255), (204, 152, 58, 255)
WAX, WAX_D, WAX_L = (150, 28, 48, 255), (104, 16, 32, 255), (196, 70, 88, 255)
OUTLINE = 9

def P(*xy):
    return [v * SS for v in xy]

def rrect(d, box, r, fill):
    d.rounded_rectangle(P(*box), radius=r * SS, fill=INK)
    x0, y0, x1, y1 = box
    d.rounded_rectangle(P(x0 + OUTLINE, y0 + OUTLINE, x1 - OUTLINE, y1 - OUTLINE), radius=max(1, r - OUTLINE) * SS, fill=fill)

def blob(d, cx, cy, rx, ry, fill, outline=True):
    if outline:
        d.ellipse(P(cx - rx - OUTLINE, cy - ry - OUTLINE, cx + rx + OUTLINE, cy + ry + OUTLINE), fill=INK)
    d.ellipse(P(cx - rx, cy - ry, cx + rx, cy + ry), fill=fill)

def body(d, top):
    rrect(d, (78, top, 434, 470), 46, KRAFT)
    d.rounded_rectangle(P(96, top + 18, 416, top + 44), radius=12 * SS, fill=KRAFT_L)  # a soft highlight along the top
    d.rounded_rectangle(P(96, 430, 416, 452), radius=10 * SS, fill=KRAFT_D)  # shade at the bottom

def bow(d):
    for side in (-1, 1):  # two round loops
        cx = 256 + side * 64
        blob(d, cx, 142, 56, 44, GOLD)
        blob(d, cx + side * 6, 142, 26, 18, GOLD_D, outline=False)
    for side in (-1, 1):  # two short tails
        d.polygon(P(256, 170, 256 + side * 30, 226, 256 + side * 58, 214, 256 + side * 24, 160), fill=INK)
        d.polygon(P(256, 178, 256 + side * 30, 214, 256 + side * 48, 206, 256 + side * 22, 170), fill=GOLD)
    blob(d, 256, 150, 30, 28, GOLD)  # the knot

def moth(d, cx, cy, k):  # a tiny moth pressed into the wax
    for side in (-1, 1):
        d.ellipse(P(cx + side * 4 * k - (side < 0) * 16 * k, cy - 14 * k, cx + side * 4 * k + (side > 0) * 16 * k, cy + 4 * k), fill=WAX_D)
        d.ellipse(P(cx + side * 4 * k - (side < 0) * 11 * k, cy + 2 * k, cx + side * 4 * k + (side > 0) * 11 * k, cy + 14 * k), fill=WAX_D)
    d.rounded_rectangle(P(cx - 3 * k, cy - 14 * k, cx + 3 * k, cy + 16 * k), radius=3 * k * SS, fill=WAX_D)

def closed():
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    body(d, 168)
    d.rectangle(P(256 - 26, 168 + 4, 256 + 26, 470 - 4), fill=INK)  # ribbon down the middle
    d.rectangle(P(256 - 18, 168 + 8, 256 + 18, 470 - 8), fill=GOLD)
    d.rectangle(P(78 + 4, 300, 434 - 4, 352), fill=INK)  # and across
    d.rectangle(P(78 + 8, 308, 434 - 8, 344), fill=GOLD)
    bow(d)
    blob(d, 256, 326, 50, 48, WAX)  # the seal, a little wobbly
    for a in range(0, 360, 45):
        blob(d, 256 + 50 * math.cos(math.radians(a)), 326 + 48 * math.sin(math.radians(a)), 12, 12, WAX, outline=False)
    blob(d, 256, 326, 36, 34, WAX_L, outline=False)
    blob(d, 256, 328, 32, 30, WAX, outline=False)
    moth(d, 256, 328, 1.4)
    return im

def opened():
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    body(d, 210)
    rrect(d, (96, 210, 416, 270), 22, KRAFT_D)  # the dark inside, nothing in it
    d.rounded_rectangle(P(110, 224, 402, 258), radius=14 * SS, fill=(120, 80, 46, 255))
    for side in (-1, 1):  # the flaps folded out, wide and a little floppy
        a, b = 256 + side * 150, 256 + side * 250
        d.polygon(P(a, 206, b, 150, b + side * 14, 212, a + side * 8, 262), fill=INK)
        d.polygon(P(a + side * 10, 214, b - side * 6, 166, b + side * 2, 208, a + side * 14, 248), fill=KRAFT_L)
    d.rectangle(P(256 - 26, 270, 256 + 26, 466), fill=INK)  # the untied ribbon hangs loose
    d.rectangle(P(256 - 18, 270, 256 + 18, 462), fill=GOLD)
    return im

for name, im in (('parcel', closed()), ('parcelOpen', opened())):
    im.resize((N, N), Image.LANCZOS).save(os.path.join(OUT, name + '.png'))
    print('made', name)
