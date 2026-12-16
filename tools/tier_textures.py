# Gilded and iridescent versions of each creature's toon texture (KJ, 25 Nov: the gilded Bigfoot looked normal). The toon texture times a gold tint
# comes out dark brown, so the tier is baked into the picture instead: gilded = the brightness mapped onto a gold ramp, pale = a light grey that a
# rainbow tint then colours cleanly. Run with a Python that has Pillow and numpy (Blender's does):
#   <blender python> tools/tier_textures.py assets/scene/Models/Creatures/toon
import glob, os, sys
import numpy as np
from PIL import Image

d = sys.argv[1]
ramp = np.array([[0.30, 0.17, 0.02], [0.78, 0.55, 0.10], [1.0, 0.82, 0.32], [1.0, 0.95, 0.72]], dtype=np.float32)
for f in glob.glob(os.path.join(d, '*_toon.jpg')):
    im = np.array(Image.open(f).convert('RGB')).astype(np.float32) / 255
    lum = im @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    lum = (lum - lum.min()) / max(1e-6, lum.max() - lum.min())
    pos = lum * (len(ramp) - 1)
    lo = np.clip(pos.astype(int), 0, len(ramp) - 2)
    t = (pos - lo)[..., None]
    gold = ramp[lo] * (1 - t) + ramp[lo + 1] * t
    Image.fromarray((gold * 255).astype(np.uint8)).save(f.replace('_toon.jpg', '_toon_gilded.jpg'), quality=90)
    pale = (0.5 + 0.5 * lum)[..., None].repeat(3, axis=2)
    Image.fromarray((pale * 255).astype(np.uint8)).save(f.replace('_toon.jpg', '_toon_pale.jpg'), quality=90)
    print('made', os.path.basename(f))
