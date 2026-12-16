#!/usr/bin/env python3
"""The sitting clips (KJ, 14 Dec) and shared/data/sit.json, so the screen and the clips agree. Chairs, benches and stools play the
explorer's own sitting emotes, the ones Decentraland's sit spot uses (asset-packs smart_items/sit_spot; KJ, 14 Dec: our own chair
pose was bad). Their pose sits 0.45 m above the feet with the hips 0.35 m behind them, so the player is put that far in front of the
seat's middle, on a ledge at seat height less 0.45. The Foundation has no floor sit, so the cushion keeps our own looping clip,
on the same skeleton as the pick-up emote.
   python3 tools/sit_emote.py [sheet.png]  ->  assets/scene/Emotes/SitFloor_emote.glb"""
import json, math, sys
from emote_rig import HIPS, FPS, NAME, PARENT, STAND, fk, inv, posed, qm, set_hips, sheet, write

# Cross-legged (KJ, 14 Dec: hugging the knees was "really ugly, the arms need relaxing"). Legs and arms are aimed: where each
# bone should point, facing +z with +x to the left. The shins cross in front of the hips, one a little ahead of the other, and
# the hands rest on the knees.
TRUNK = {'Spine1': (7, 0, 0), 'Head': (-4, 0, 5)}
AIM = [('LeftUpLeg', 'LeftLeg', (0.72, -0.07, 0.69)), ('LeftLeg', 'LeftFoot', (-0.96, -0.12, -0.02)),
       ('RightUpLeg', 'RightLeg', (-0.72, -0.07, 0.69)), ('RightLeg', 'RightFoot', (0.93, -0.14, -0.34)),
       ('LeftArm', 'LeftForeArm', (0.3, -0.95, 0.12)), ('LeftForeArm', 'LeftHand', (0.24, -0.6, 0.76)),
       ('RightArm', 'RightForeArm', (-0.3, -0.95, 0.12)), ('RightForeArm', 'RightHand', (-0.24, -0.6, 0.76))]
# The cushions' seat height, and the built-in pose's own seat height and hip offset (measured from the sit spot's model).
CUSHION_M = 0.33
POSE_SEAT_M = 0.45
POSE_HIPS_BACK_M = 0.35
# kind: (seat surface in KJ's models (m), height of the invisible box you bump into and tap (m), how far in front of the seat
# middle the player is put (m): armchairs and benches further out, or the calves cut into the cushion (KJ, 14 Dec))
CHAIRS = {'chair': (1.03, 1.0, 0.5), 'bench': (0.9, 0.9, 0.46), 'stool': (0.88, 0.9, POSE_HIPS_BACK_M)}
HIP_OVER_SEAT_M = 0.12
LOOP_S = 4.0


def aim(pose, joint, child, towards):
    """Turn a joint so that its bone points `towards`, by the shortest way."""
    j, c = NAME.index('Avatar_' + joint), NAME.index('Avatar_' + child)
    w = fk(pose)
    have = [w[c][1][k] - w[j][1][k] for k in range(3)]
    have = [v / math.hypot(*have) for v in have]
    want = [v / math.hypot(*towards) for v in towards]
    cross = [have[1] * want[2] - have[2] * want[1], have[2] * want[0] - have[0] * want[2], have[0] * want[1] - have[1] * want[0]]
    q = cross + [1 + sum(have[k] * want[k] for k in range(3))]
    q = [v / math.hypot(*q) for v in q]
    pose[(j, 'rotation')] = qm(inv(w[PARENT[j]][0]), qm(q, w[j][0]))


def floor_at(t):
    breath = math.sin(t / LOOP_S * 2 * math.pi)
    p = posed({**TRUNK, 'Spine2': (1.5 * breath, 0, 0)}, 0.0)
    set_hips(p, CUSHION_M + HIP_OVER_SEAT_M, STAND[HIPS][1][2])
    for joint, child, towards in AIM:
        aim(p, joint, child, towards)
    return p


times = [i / FPS for i in range(round(LOOP_S * FPS) + 1)]
write('assets/scene/Emotes/SitFloor_emote.glb', 'SitFloor', times, [floor_at(t) for t in times])
if len(sys.argv) > 1:
    sheet(sys.argv[1], [0.0, 1.0, 2.0, 3.0], floor_at)
kinds = {kind: {'emotes': ['sittingChair1', 'sittingChair2'], 'outM': out, 'upM': round(seat - POSE_SEAT_M, 2), 'topM': top} for kind, (seat, top, out) in CHAIRS.items()}
kinds['floor'] = {'src': 'assets/scene/Emotes/SitFloor_emote.glb', 'outM': 0.0, 'upM': 0.0, 'topM': CUSHION_M}
with open('shared/data/sit.json', 'w') as f:
    json.dump({'note': 'Written by tools/sit_emote.py: do not edit. outM, upM: where the player is put, in front of the seat middle and above the floor.', 'kinds': kinds}, f, indent=1)
    f.write('\n')
print('ok', list(kinds))
