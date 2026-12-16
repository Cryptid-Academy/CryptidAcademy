#!/usr/bin/env python3
"""The tea-drinking emote (KJ, 1 Dec): reach for the cup, bring it in, one sip for each heart coming back, hand it back. One file per number of
sips. The right arm's angles are solved so the hand reaches each place (the cup, the chest, the lips). The cup is a prop inside the emote
(tools/cup_prop.py), keyed to the hand frame for frame, so the two cannot drift apart; its path also goes to shared/data/tea.json, which the
scene follows with the steam. Re-run after changing a time or a place.
   python3 tools/tea_emote.py [sheet.png]  ->  assets/scene/Emotes/Tea{1,2,3}_emote.glb, assets/scene/Models/TeaCup.glb, shared/data/tea.json"""
import json, math, sys
from cup_prop import prop, write_model
from emote_rig import FPS, NAME, STAND, fk, mixed, posed, sheet, write

# Times in seconds. A sip: up (to 35%), tipped and swallowed (to 75%), down.
TAKE, HAND, SIP, GIVE, RETURN = 0.65, 1.1, 1.5, 0.4, 0.8
ARM, FORE = NAME.index('Avatar_RightArm'), NAME.index('Avatar_RightForeArm')
MOUTH_Y = STAND[NAME.index('Avatar_Head')][1][1] - 0.12  # the head joint sits about level with the eyes
GRIP = NAME.index('Avatar_RightHandMiddle1')  # the knuckles: where the cup is held
CUP_FROM_GRIP = (0.075, 0.0, 0.015)  # the cup's middle from there: towards the body's centre (the avatar's right is -x) and a little ahead
APART_M, HERS_AHEAD_M = 1.6, 0.35  # how far apart you and she stand, and how far in front of herself she holds the cup
HERS = (0.0, 1.15, APART_M - HERS_AHEAD_M)  # in your space
TIP_DEG = 40
LEFT = {'LeftArm': (-6, 0, 3), 'LeftForeArm': (-18, 0, 0)}


def solve(target, body):
    """Right arm angles (with the rest of the body posed) that put the knuckles at the target, elbow low and clear of the ribs."""
    angles = [-30.0, 0.0, -10.0, -70.0, 0.0]  # arm x, y, z; forearm x, y

    def pose_of(a):
        return {**body, 'RightArm': tuple(a[:3]), 'RightForeArm': (a[3], a[4], 0.0)}

    def cost(a):
        w = fk(posed(pose_of(a), 0.0))
        miss = math.dist(w[GRIP][1], target)
        elbow = w[FORE][1]
        inside = max(0.0, elbow[0] - (w[ARM][1][0] - 0.02))
        high = max(0.0, elbow[1] - (target[1] - 0.08))
        wide = max(0.0, (w[ARM][1][0] - 0.09) - elbow[0])  # no chicken wing
        return miss + 0.6 * inside + 0.5 * wide + 0.35 * high + 0.00004 * (abs(a[1]) + abs(a[4]))

    best, step = cost(angles), 24.0
    while step > 0.2:
        moved = False
        for i in range(len(angles)):
            for d in (step, -step):
                trial = list(angles)
                trial[i] += d
                c = cost(trial)
                if c < best - 1e-6:
                    angles, best, moved = trial, c, True
        if not moved:
            step /= 2
    miss = math.dist(fk(posed(pose_of(angles), 0.0))[GRIP][1], target)
    return pose_of(angles), miss


# Each target is where the cup should be; the knuckles go beside it. Tipped, the near lip of the cup meets the mouth.
beside = lambda x, y, z: (x - CUP_FROM_GRIP[0], y - CUP_FROM_GRIP[1], z - CUP_FROM_GRIP[2])
REACH, m1 = solve(beside(-0.07, 1.13, 0.46), {**LEFT, 'Spine1': (5, 0, 0)})
CHEST, m2 = solve(beside(-0.04, 1.17, 0.28), {**LEFT, 'Head': (8, 0, 0)})
LIPS, m3 = solve(beside(-0.01, MOUTH_Y - 0.04, 0.23), {**LEFT, 'Head': (4, 0, 0)})
TIPPED, m4 = solve(beside(0.0, MOUTH_Y - 0.005, 0.2), {**LEFT, 'Head': (-15, 0, 0), 'Spine2': (-4, 0, 0)})


def keys(sips):
    k = [(0.0, {}, 0.0, 'smooth'), (TAKE, REACH, 0.0, 'smooth'), (HAND, CHEST, 0.0, 'smooth')]
    for n in range(sips):
        t = HAND + n * SIP
        k += [(t + 0.35 * SIP, LIPS, 0.0, 'smooth'), (t + 0.5 * SIP, TIPPED, 0.0, 'smooth'), (t + 0.68 * SIP, TIPPED, 0.0, 'smooth'),
              (t + 0.76 * SIP, LIPS, 0.0, 'smooth'), (t + SIP, CHEST, 0.0, 'smooth')]
    end = HAND + sips * SIP
    return k + [(end + GIVE, REACH, 0.0, 'smooth'), (end + RETURN, {}, 0.0, 'smooth')]


smooth = lambda k: k * k * (3 - 2 * k)
between = lambda p, q, k: [p[c] + (q[c] - p[c]) * k for c in range(3)]


def cup_at(sips, t, hand):
    """The cup at t: out of her hands into yours, held in the grip, tipped for each swallow, and back to her. hand(t) is the pose."""
    held = HAND + sips * SIP + GIVE
    grip = lambda at: [fk(hand(at))[GRIP][1][c] + CUP_FROM_GRIP[c] for c in range(3)]
    if t < TAKE:
        place = between(HERS, grip(TAKE), smooth(t / TAKE))
    elif t <= held:
        place = grip(t)
    else:
        end = HAND + sips * SIP + RETURN
        place = between(grip(held), HERS, smooth(min(1.0, (t - held) / (end - held))))
    tip = 0.0
    if HAND < t < HAND + sips * SIP:
        k = ((t - HAND) % SIP) / SIP
        if 0.35 < k < 0.75:
            tip = math.sin((k - 0.35) / 0.4 * math.pi) * TIP_DEG
    half = math.radians(-tip) / 2  # about x: the rim comes back towards the lips
    return place, [math.sin(half), 0.0, 0.0, math.cos(half)]


tracks = {}
for sips in (1, 2, 3):
    k = keys(sips)
    end = k[-1][0]
    times = [i / FPS for i in range(round(end * FPS) + 1)]
    cups = [cup_at(sips, t, lambda at: mixed(k, at)) for t in times]
    write(f'assets/scene/Emotes/Tea{sips}_emote.glb', f'Tea{sips}', times, [mixed(k, t) for t in times], prop([c[0] for c in cups], [c[1] for c in cups]))
    path = []
    for i in range(round(end / 0.05) + 1):
        t = min(end, i * 0.05)
        path.append([round(t * 1000)] + [round(v, 3) for v in cup_at(sips, t, lambda at: mixed(k, at))[0]])
    tracks[str(sips)] = path
    print(f'Tea{sips}_emote.glb: {len(times)} frames, {end:.2f} s')
write_model('assets/scene/Models/TeaCup.glb')

ms = lambda s: round(s * 1000)
with open('shared/data/tea.json', 'w') as f:
    json.dump({'note': 'Written by tools/tea_emote.py: do not edit. cup: the prop cup through the emote, as [ms, x, y, z] in the drinker\'s own space (it faces +z, its right is -x). hers: where she holds it.',
               'apartM': APART_M, 'hers': HERS, 'takeMs': ms(TAKE), 'handMs': ms(HAND), 'sipMs': ms(SIP), 'giveMs': ms(GIVE), 'returnMs': ms(RETURN), 'cup': tracks}, f, separators=(',', ':'))
    f.write('\n')
print('grip misses (m):', [round(m, 3) for m in (m1, m2, m3, m4)], 'mouth height', round(MOUTH_Y, 2))
if len(sys.argv) > 1:
    k = keys(1)
    sheet(sys.argv[1], [0.0, TAKE, HAND, HAND + 0.35 * SIP, HAND + 0.6 * SIP, HAND + SIP, HAND + SIP + GIVE, HAND + SIP + RETURN], lambda t: mixed(k, t), lambda t: cup_at(1, t, lambda at: mixed(k, at))[0])
