"""The close pass pictures: assets/scene/Images/closePass.png (4 x 3 cells: 8 walk frames, then the look) and closePassEye.png.
The edges are softened here, because the screen cannot blur. Blender's python ships numpy and Pillow.
  PYTHONDONTWRITEBYTECODE=1 /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/close_pass_art.py
"""
import json, os, subprocess, tempfile
import numpy as np
from PIL import Image, ImageFilter

CELL, COLS, ROWS = 512, 4, 3
IMG = 'assets/scene/Images'
creatures = json.load(open('shared/data/creatures.json'))
model = next(c for c in creatures if c['id'] == 'bigfoot')['model']['glb']['src']
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(['/Applications/Blender.app/Contents/MacOS/Blender', '-b', '--factory-startup', '-P', 'tools/close_pass_render.py', '--', model, tmp], check=True, stdout=subprocess.DEVNULL)
    atlas = Image.new('RGBA', (CELL * COLS, CELL * ROWS), (0, 0, 0, 0))
    for i, name in enumerate([f'walk{n}' for n in range(8)] + ['look']):
        a = Image.open(f'{tmp}/{name}.png').getchannel('A')
        core = np.asarray(a.filter(ImageFilter.GaussianBlur(3)), np.float32)
        halo = np.asarray(a.filter(ImageFilter.GaussianBlur(11)), np.float32)
        alpha = np.maximum(core * 0.96, halo * 0.75)
        alpha[:3, :] = alpha[-3:, :] = 0  # nothing bleeds into the next cell
        alpha[:, :3] = alpha[:, -3:] = 0
        cell = np.zeros((CELL, CELL, 4), np.uint8)
        cell[..., :3] = (12, 8, 6)
        cell[..., 3] = alpha.astype(np.uint8)
        atlas.paste(Image.fromarray(cell), ((i % COLS) * CELL, (i // COLS) * CELL))
    atlas.save(f'{IMG}/closePass.png', optimize=True)
    print('eyes in the look frame (closePass.tsx EYES_AT, EYE_W)', json.load(open(f'{tmp}/eyes.json')))
# One eye: his own blue, lit from within, a heavy upper lid as on the model, a dark pupil and one catch-light. The iris fills the middle
# half of the picture; the rest is its glow.
n = 256
y, x = (np.mgrid[0:n, 0:n] - (n - 1) / 2) / (n / 2)

def soft(d, edge=0.025):  # 1 inside (d < 0), 0 outside, a few pixels between
    return np.clip(0.5 - d / edge, 0, 1)

iris = soft(np.hypot(x / 0.5, y / 0.4) - 1, 0.07) * soft(-(y + 0.2 - 0.12 * x))
r = np.hypot(x / 0.5, (y - 0.03) / 0.4)
rgb = np.stack([np.interp(r, [0, 0.55, 1], c) for c in ([175, 70, 18], [232, 160, 62], [255, 222, 130])], -1)  # one row per channel, red green blue: pale at the middle, deep blue at the rim
rgb += (np.array([8, 14, 30]) - rgb) * soft(np.hypot(x, y - 0.06) - 0.15, 0.04)[..., None]
rgb += (255 - rgb) * soft(np.hypot(x + 0.17, y + 0.06) - 0.085, 0.04)[..., None]
glow = np.clip(1 - np.hypot(x / 0.95, y / 0.8), 0, 1) ** 2 * 0.6
alpha = iris + glow * (1 - iris)
rgb = (rgb * iris[..., None] + np.array([70, 150, 235]) * (glow * (1 - iris))[..., None]) / np.maximum(alpha, 1e-6)[..., None]
eye = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
Image.fromarray(eye).save(f'{IMG}/closePassEye.png', optimize=True)
for f in ('closePass.png', 'closePassEye.png'):
    print(f, Image.open(f'{IMG}/{f}').size, os.path.getsize(f'{IMG}/{f}'), 'bytes')
