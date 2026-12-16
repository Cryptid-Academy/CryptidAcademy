# The dashed ring that shows where the camera reaches (src/client/world/photoZone.ts). Writes assets/scene/Images/photoRing.png, white on
# clear; the scene tints it. Run with a Python that has Pillow (Blender's does):
#   /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/photo_ring_art.py
from PIL import Image, ImageDraw

SIZE, SS = 1024, 4
EDGE = 0.97   # outer edge as a share of the half width (RING_EDGE in photoZone.ts)
WIDTH = 13    # line width in final pixels: about 0.2 m on a Bigfoot's ring
DASHES = 40

big = Image.new('L', (SIZE * SS, SIZE * SS), 0)
draw = ImageDraw.Draw(big)
half = SIZE * SS / 2
r = half * EDGE
step = 360 / DASHES
for i in range(DASHES):
    draw.arc([half - r, half - r, half + r, half + r], i * step, i * step + step * 0.6, fill=255, width=WIDTH * SS)
out = Image.new('RGBA', (SIZE, SIZE), (255, 255, 255, 0))
out.putalpha(big.resize((SIZE, SIZE), Image.LANCZOS))
out.save('assets/scene/Images/photoRing.png', optimize=True)
