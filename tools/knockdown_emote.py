#!/usr/bin/env python3
"""The knock-down emote (a creature's swat, KJ 30 Nov): hit, topple onto the back, sit up, stand. 2.3 s, on the same skeleton as the pick-up
emote, which supplies the nodes and the standing pose. Poses are joint angles; the hips' height is worked out so the body always rests on the
ground. Also draws a contact sheet (side and front views) to check it by eye.
   python3 tools/knockdown_emote.py [sheet.png]  ->  assets/scene/Emotes/KnockDown_emote.glb"""
import math, sys
from emote_rig import HIPS, FPS, NAME, fk, mixed, sheet, write

OUT = 'assets/scene/Emotes/KnockDown_emote.glb'
NOTHING = {}
HIT = {'Hips': (-14, 0, 0), 'Spine1': (-14, 10, 0), 'Spine2': (-10, 10, 0), 'Head': (-24, 0, 0),
       'LeftArm': (-35, 0, 60), 'RightArm': (-50, 0, -70), 'LeftForeArm': (-30, 0, 0), 'RightForeArm': (-30, 0, 0),
       'LeftUpLeg': (-18, 0, 0), 'LeftLeg': (30, 0, 0), 'RightUpLeg': (10, 0, 0), 'RightLeg': (20, 0, 0)}
TOPPLE = {'Hips': (-38, 0, 0), 'Spine1': (-4, 0, 0), 'Head': (6, 0, 0),
          'LeftArm': (-70, 0, 55), 'RightArm': (-80, 0, -55), 'LeftForeArm': (-25, 0, 0), 'RightForeArm': (-25, 0, 0),
          'LeftUpLeg': (-55, 0, 6), 'LeftLeg': (75, 0, 0), 'RightUpLeg': (-35, 0, -6), 'RightLeg': (55, 0, 0)}
FLAT = {'Hips': (-86, 0, 0), 'Spine1': (-2, 0, 0), 'Head': (12, 0, 0),
        'LeftArm': (0, 0, 68), 'RightArm': (0, 0, -68), 'LeftForeArm': (-12, 0, 0), 'RightForeArm': (-12, 0, 0),
        'LeftUpLeg': (-42, 0, 8), 'LeftLeg': (48, 0, 0), 'RightUpLeg': (-24, 0, -8), 'RightLeg': (24, 0, 0)}
SPRAWL = {'Hips': (-88, 0, 0), 'Head': (-4, 14, 0),
          'LeftArm': (0, 0, 75), 'RightArm': (0, 0, -60), 'LeftForeArm': (-10, 0, 0), 'RightForeArm': (-25, 0, 0),
          'LeftUpLeg': (-4, 0, 10), 'LeftLeg': (6, 0, 0), 'RightUpLeg': (-28, 0, -8), 'RightLeg': (62, 0, 0)}
SIT = {'Hips': (-38, 0, 0), 'Spine1': (10, 0, 0), 'Spine2': (6, 0, 0), 'Head': (22, -14, 0),
       'LeftArm': (62, 0, 18), 'RightArm': (-45, 0, 0), 'LeftForeArm': (0, 0, 0), 'RightForeArm': (-95, 0, 0),
       'LeftUpLeg': (-74, 0, 8), 'LeftLeg': (110, 0, 0), 'RightUpLeg': (-50, 0, -8), 'RightLeg': (55, 0, 0)}
CROUCH = {'Hips': (22, 0, 0), 'Spine1': (14, 0, 0), 'Head': (-16, 0, 0),
          'LeftArm': (-30, 0, 12), 'RightArm': (-30, 0, -12), 'LeftForeArm': (-40, 0, 0), 'RightForeArm': (-40, 0, 0),
          'LeftUpLeg': (-95, 0, 6), 'LeftLeg': (112, 0, 0), 'RightUpLeg': (-80, 0, -6), 'RightLeg': (100, 0, 0), 'LeftFoot': (-32, 0, 0), 'RightFoot': (-32, 0, 0)}
RISE = {'Hips': (8, 0, 0), 'Spine1': (5, 0, 0), 'LeftUpLeg': (-30, 0, 0), 'LeftLeg': (42, 0, 0), 'RightUpLeg': (-26, 0, 0), 'RightLeg': (36, 0, 0),
        'LeftFoot': (-18, 0, 0), 'RightFoot': (-16, 0, 0)}
# (time, pose, hips forward (z, metres), ease into it)
KEYS = [
    (0.00, NOTHING, 0.00, 'smooth'),
    (0.13, HIT, -0.14, 'out'),
    (0.36, TOPPLE, -0.32, 'in'),
    (0.58, FLAT, -0.46, 'in'),
    (0.80, SPRAWL, -0.48, 'out'),
    (1.10, SPRAWL, -0.48, 'smooth'),
    (1.45, SIT, -0.40, 'smooth'),
    (1.80, CROUCH, -0.14, 'smooth'),
    (2.05, RISE, -0.05, 'smooth'),
    (2.30, NOTHING, 0.00, 'smooth'),
]
END = KEYS[-1][0]
at = lambda t: mixed(KEYS, t)
times = [i / FPS for i in range(round(END * FPS) + 1)]
frames = [at(t) for t in times]
write(OUT, 'KnockDown', times, frames)

worst = max(math.hypot(fk(f)[HIPS][1][0], fk(f)[HIPS][1][2]) for f in frames)
print(f'{OUT}: {len(frames)} frames, {END} s, hips at most {worst:.2f} m from the start')
if len(sys.argv) > 1:
    sheet(sys.argv[1], [0.0, 0.13, 0.36, 0.58, 0.95, 1.45, 1.80, 2.30], at)
