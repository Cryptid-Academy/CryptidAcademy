# The Victorian oil lamp on the screen (ui/toolRow.tsx), in the compass and magnifying glass colours: brass foot and oil font, a wick wheel,
# a pear-shaped glass chimney. Writes assets/scene/Images/lampLit.png (flame and glow) and lampDark.png. Needs numpy only:
#   /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/lamp_art.py
import numpy as np
from brass_art import BRASS, BRASS_DARK, BRASS_LIGHT, INK, Canvas, mix, rgb, x, y

EDGE = 0.014  # the dark outline
across = x - 0.5

# the glass chimney's half width from its lip down to the burner
GLASS_Y = [0.070, 0.130, 0.220, 0.300, 0.370, 0.430, 0.490, 0.550]
GLASS_W = [0.088, 0.074, 0.080, 0.125, 0.168, 0.170, 0.138, 0.095]


def smooth_width(ys, ws):
    fine = np.linspace(ys[0], ys[-1], 600)
    w = np.interp(fine, ys, ws)
    k = np.ones(41) / 41
    w = np.convolve(np.pad(w, 20, mode='edge'), k, mode='valid')
    return np.interp(y, fine, w)


glass_w = smooth_width(GLASS_Y, GLASS_W)


def glass(grow=0.0):
    return ((y >= GLASS_Y[0] - grow) & (y <= GLASS_Y[-1] + grow) & (np.abs(across) <= glass_w + grow)).astype(float)


def slab(top, bottom, half_top, half_bottom, grow=0.0):
    t = np.clip((y - top) / (bottom - top), 0, 1)
    half = half_top + (half_bottom - half_top) * t
    return ((y >= top - grow) & (y <= bottom + grow) & (np.abs(across) <= half + grow)).astype(float)


def oval(cx, cy, rx, ry, grow=0.0):
    return ((((x - cx) / (rx + grow)) ** 2 + ((y - cy) / (ry + grow)) ** 2) <= 1).astype(float)


def metal(half):
    side = across / half  # lit from the left
    m = mix(mix(BRASS_DARK, BRASS, 0.75 - side * 0.8), BRASS_LIGHT, np.exp(-((side + 0.45) / 0.18) ** 2))
    return mix(m, BRASS_DARK, (side - 0.6) * 2)


# brass pieces, bottom to top: (mask by grow, half width for the shading)
PARTS = [
    (lambda g: slab(0.865, 0.925, 0.175, 0.235, g), 0.235),  # foot
    (lambda g: slab(0.825, 0.865, 0.085, 0.120, g), 0.12),
    (lambda g: slab(0.770, 0.825, 0.055, 0.060, g), 0.07),  # stem
    (lambda g: oval(0.5, 0.695, 0.255, 0.100, g), 0.255),  # oil font
    (lambda g: slab(0.585, 0.615, 0.095, 0.105, g), 0.105),  # neck of the font
    (lambda g: slab(0.535, 0.585, 0.130, 0.110, g), 0.13),  # burner gallery
]
WHEEL = (0.705, 0.560, 0.047, 0.047)


def draw(lit):
    art = Canvas()
    if lit:  # a soft warm halo behind everything
        d = np.hypot(x - 0.5, y - 0.38)
        art.paint(np.clip(1 - d / 0.40, 0, 1) ** 1.6, rgb('ffc45a'), 0.75)
    # outlines
    for part, _ in PARTS:
        art.paint(part(EDGE), INK)
    art.paint(slab(0.548, 0.572, 0.20, 0.20, EDGE * 0.7) * (across > 0), INK)
    art.paint(oval(*WHEEL, EDGE), INK)
    art.paint(glass(EDGE), INK)
    art.paint(slab(0.062, 0.084, 0.100, 0.100, EDGE * 0.8), INK)

    # the glass
    side = across / np.maximum(glass_w, 1e-6)
    if lit:
        d = np.hypot(across / 0.19, (y - 0.405) / 0.24)
        body = mix(mix(rgb('fff3c2'), rgb('f7b74a'), d), rgb('a9642a'), d - 0.75)
    else:
        body = mix(mix(rgb('d8e0d6'), rgb('8d9a94'), np.abs(side) ** 2), rgb('66706c'), (y - 0.4) * 1.6)
    art.paint(glass(), body)
    if lit:  # the flame: a teardrop with a pale heart
        def flame(cy, h, w):
            t = np.clip((y - (cy - h)) / (2 * h), 0, 1)  # 0 at the tip, 1 at the root
            half = w * np.sin(np.pi * t ** 1.35) ** 0.9
            return ((y >= cy - h) & (y <= cy + h) & (np.abs(across - 0.012 * (1 - t) ** 2) <= half)).astype(float)

        art.paint(flame(0.405, 0.125, 0.078), rgb('e8641c'))
        art.paint(flame(0.425, 0.098, 0.055), rgb('ffb21f'))
        art.paint(flame(0.450, 0.066, 0.032), rgb('fff7d8'))
    art.paint(slab(0.470 if lit else 0.455, 0.535, 0.010, 0.012), rgb('2c140a'))  # wick
    # shine down the left of the glass, a fainter line on the right
    for at, wide, top, bottom, alpha in ((-0.66, 0.10, 0.27, 0.50, 0.85), (-0.55, 0.12, 0.11, 0.20, 0.7), (0.70, 0.05, 0.33, 0.48, 0.45)):
        k = np.clip(np.sin(np.pi * np.clip((y - top) / (bottom - top), 0, 1)), 0, 1)
        art.paint(((np.abs(side - at) <= wide * k) & (k > 0)).astype(float) * glass(), rgb('ffffff'), alpha)
    art.paint(slab(0.062, 0.084, 0.100, 0.100), metal(0.1))  # the lip

    # the wick wheel on its spindle, then the brass body
    art.paint(slab(0.548, 0.572, 0.20, 0.20) * (across > 0), BRASS_DARK)
    for part, half in PARTS:
        art.paint(part(0.0), metal(half))
    art.paint(oval(*WHEEL), mix(BRASS_DARK, BRASS_LIGHT, 0.55 - ((x - WHEEL[0]) + (y - WHEEL[1])) / 0.09))
    art.paint(oval(WHEEL[0], WHEEL[1], 0.017, 0.017), BRASS_DARK)
    # beads where the pieces meet, and a band round the font
    for top, half in ((0.585, 0.130), (0.822, 0.088), (0.862, 0.180)):
        art.paint(slab(top - 0.006, top + 0.006, half, half), mix(BRASS_LIGHT, BRASS_DARK, 0.5 + across / half * 0.6))
    art.paint(oval(0.5, 0.695, 0.255, 0.100) * slab(0.690, 0.704, 0.26, 0.26), mix(BRASS_LIGHT, BRASS_DARK, 0.45 + across / 0.255 * 0.7))
    art.paint(oval(0.395, 0.655, 0.055, 0.020), rgb('fff0b8'), 0.85)  # glint
    art.save(f"assets/scene/Images/lamp{'Lit' if lit else 'Dark'}.png")


draw(True)
draw(False)
