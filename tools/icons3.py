# The camera icon (KJ, 26 Nov: the Victorian camera replaces sketching). White on transparent, 128 px, drawn at 4x:
#   <blender python> tools/icons3.py assets/scene/Images/icons
import os, sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
N, SS = 128, 4
S = N * SS
p = lambda x, y: (x * SS, y * SS)
im = Image.new('L', (S, S), 0)
d = ImageDraw.Draw(im)
d.rounded_rectangle([p(10, 38), p(118, 108)], radius=10 * SS, fill=255)          # body
d.polygon([p(40, 38), p(48, 22), p(80, 22), p(88, 38)], fill=255)                  # top bump
d.ellipse([p(40, 50), p(88, 98)], fill=0)                                          # lens cut-out
d.ellipse([p(48, 58), p(80, 90)], fill=255)                                        # lens
d.ellipse([p(58, 68), p(70, 80)], fill=0)                                          # lens centre
d.rounded_rectangle([p(96, 46), p(110, 56)], radius=3 * SS, fill=0)                # flash window
im = im.resize((N, N), Image.LANCZOS)
out = Image.new('RGBA', (N, N), (255, 255, 255, 0))
out.putalpha(im)
out.save(os.path.join(OUT, 'camera.png'))
print('made camera')
