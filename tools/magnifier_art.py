# The brass magnifying glass on the screen (ui/toolRow.tsx), in the compass dial's colours: brass rim, parchment-pale glass with a glint,
# brass collar and a turned wooden handle. Writes assets/scene/Images/magnifier.png. Needs numpy only (Blender's python has it):
#   /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/magnifier_art.py
import numpy as np
from brass_art import BRASS, BRASS_DARK, BRASS_LIGHT, INK, Canvas, mix, rgb, x, y

art = Canvas()
CX, CY, R = 0.405, 0.405, 0.30  # the lens
ux, uy = np.sqrt(0.5), np.sqrt(0.5)  # the handle runs to the lower right
along = (x - CX) * ux + (y - CY) * uy
across = (x - CX) * -uy + (y - CY) * ux
r = np.hypot(x - CX, y - CY)
light = np.clip(0.5 - ((x - CX) + (y - CY)) / (R * 2.4), 0, 1)  # lit from the upper left


def bar(a0, a1, half, grow=0.0):
    # a rounded bar along the handle: half(t) is its half width at t from 0 to 1
    t = np.clip((along - a0) / (a1 - a0), 0, 1)
    w = half(t) + grow
    ends = np.maximum(a0 - along, along - a1)
    return ((np.abs(across) <= w) & (ends <= grow)).astype(float), np.clip(across / np.maximum(w, 1e-6), -1, 1), t


def wood_half(t):
    return 0.052 + 0.020 * np.sin(np.pi * np.clip((t - 0.12) / 0.88, 0, 1)) ** 1.4


# the dark outline under everything
art.paint((r <= R + 0.016).astype(float), INK)
art.paint(bar(R - 0.02, R + 0.12, lambda t: 0.050 + 0 * t, 0.014)[0], INK)
art.paint(bar(R + 0.10, 0.70, wood_half, 0.014)[0], INK)

# the handle: wood, then the brass end cap
m, side, t = bar(R + 0.10, 0.70, wood_half)
wood = mix(mix(rgb('3d1d10'), rgb('8c4a24'), 0.55 - side * 0.7), rgb('c98a52'), np.exp(-((side + 0.45) / 0.16) ** 2) * 0.75)
wood = mix(wood, rgb('2c140a'), (np.sin(across * 260 + np.sin(along * 38) * 2.2) > 0.82) * 0.35)  # grain
art.paint(m, wood)
for a0, a1, h in ((R + 0.10, R + 0.125, 0.060), (0.655, 0.70, 0.050), (R - 0.02, R + 0.10, 0.044)):
    m, side, t = bar(a0, a1, lambda t, h=h: h + 0 * t)
    metal = mix(mix(BRASS_DARK, BRASS, 0.7 - side), BRASS_LIGHT, np.exp(-((side + 0.4) / 0.2) ** 2))
    art.paint(m, metal)
m, side, t = bar(R + 0.045, R + 0.062, lambda t: 0.050 + 0 * t)  # a raised band on the collar
art.paint(m, mix(BRASS_DARK, BRASS_LIGHT, 0.45 - side * 0.6))

# the rim: dark edge, rounded brass, a bright lip, dark inner edge
art.paint((r <= R).astype(float), mix(mix(BRASS_DARK, BRASS, light * 1.8), BRASS_LIGHT, (light - 0.55) * 2.2))
art.paint(((r <= R - 0.016) & (r > R - 0.028)).astype(float), mix(BRASS, rgb('fff0b8'), light * 1.3))
art.paint((r <= R - 0.046).astype(float), rgb('6e4a17'))
# the glass: pale parchment, cooler toward its edge
G = R - 0.058
glass = mix(rgb('fbf3d8'), rgb('b9cdbf'), (r / G) ** 2.2)
glass = mix(glass, rgb('7f9a94'), ((x - CX) + (y - CY)) / (G * 2.2) * (r / G))
art.paint((r <= G).astype(float), glass)
# glints: a broad crescent at the upper left, a small one opposite
angle = np.arctan2(y - CY, x - CX)
for centre, spread, inner, outer, alpha in ((-2.35, 0.75, 0.66, 0.84, 0.95), (0.79, 0.35, 0.74, 0.83, 0.65)):
    k = np.clip(1 - np.abs(np.angle(np.exp(1j * (angle - centre)))) / spread, 0, 1)
    mid, half = G * (inner + outer) / 2, G * (outer - inner) / 2
    art.paint((np.abs(r - mid) <= half * np.sqrt(k)).astype(float) * (k > 0), rgb('ffffff'), alpha)
art.paint((np.hypot(x - (CX - G * 0.22), y - (CY - G * 0.60)) <= 0.014).astype(float), rgb('ffffff'), 0.95)

art.save('assets/scene/Images/magnifier.png')
