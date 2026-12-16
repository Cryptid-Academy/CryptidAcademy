# The vote's answer marks (KJ, 1 Dec: heart for love, question mark for maybe, no-entry or X for no). The heart already exists; this makes
# the question mark and the no-entry sign. White on transparent, 128 px, drawn at 4x:   <python with Pillow> tools/icons5.py assets/scene/Images/icons
import math, os, sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
N, SS = 128, 4
S = N * SS

def stroke(d, pts, width):  # a round-capped line through the points
    for x, y in pts:
        r = width / 2
        d.ellipse([(x - r) * SS, (y - r) * SS, (x + r) * SS, (y + r) * SS], fill=255)
    d.line([(x * SS, y * SS) for x, y in pts], fill=255, width=width * SS, joint='curve')

def save(name, im):
    out = Image.new('RGBA', (N, N), (255, 255, 255, 0))
    out.putalpha(im.resize((N, N), Image.LANCZOS))
    out.save(os.path.join(OUT, name + '.png'))
    print('made', name)

# question: the hook (round the top from the left, down to the middle), a short stem and the dot
im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im)
hook = [(64 + 28 * math.cos(math.radians(a)), 42 + 28 * math.sin(math.radians(a))) for a in range(180, 421, 4)]
hook += [(70, 72), (64, 78), (64, 86)]
stroke(d, hook, 18)
d.ellipse([52 * SS, 100 * SS, 76 * SS, 124 * SS], fill=255)
save('question', im)

# noentry: a full disc with a bar cut out of it
im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im)
d.ellipse([8 * SS, 8 * SS, 120 * SS, 120 * SS], fill=255)
d.rounded_rectangle([28 * SS, 53 * SS, 100 * SS, 75 * SS], radius=5 * SS, fill=0)
save('noentry', im)
