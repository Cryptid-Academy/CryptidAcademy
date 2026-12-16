# Soft, close sounds for the care and reward moments (KJ, 10 Dec: "all the interactions should feel like satisfying asmr"). Synthesised
# here (no samples to license): a bristle brush stroke, a paper crinkle, a soft wooden tok, a little pop, a three-note twinkle and a
# purr. Mono 22 kHz WAV, then mp3:   python3 tools/asmr.py <tmp dir>; for f in <tmp dir>/*.wav; do lame -V4 -m m "$f" assets/scene/Sounds/Fx/$(basename "${f%.wav}").mp3; done
import math, os, random, struct, sys, wave

OUT = sys.argv[1]
R = 22050
random.seed(7)

def save(name, xs, gain=0.8):
    peak = max(1e-9, max(abs(x) for x in xs))
    with wave.open(os.path.join(OUT, f'asmr_{name}.wav'), 'w') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(R)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, x / peak * gain)) * 32767)) for x in xs))
    print('made', name, f'{len(xs) / R:.2f}s')

def lp(xs, a):  # one-pole low pass, a = 0..1 (higher = brighter)
    y, out = 0.0, []
    for x in xs:
        y += a * (x - y); out.append(y)
    return out

def hp(xs, a):
    low = lp(xs, a)
    return [x - l for x, l in zip(xs, low)]

def fade(xs, ms=6):
    n = int(R * ms / 1000)
    for i in range(min(n, len(xs))):
        xs[i] *= i / n; xs[-1 - i] *= i / n
    return xs

# brush: a swell of airy noise with bristle flutter, a soft attack and a long tail
n = int(R * 0.55)
noise = [random.uniform(-1, 1) for _ in range(n)]
band = lp(hp(noise, 0.08), 0.35)
brush = []
for i, x in enumerate(band):
    t = i / n
    env = math.sin(math.pi * min(1, t * 1.15)) ** 1.6
    flutter = 0.75 + 0.25 * random.random() if i % 40 == 0 else None
    brush.append(x * env)
# bristle grain: tiny clicks riding on the swell
for k in range(90):
    i = random.randrange(int(n * 0.1), int(n * 0.85))
    for j in range(30):
        if i + j < n: brush[i + j] += random.uniform(-1, 1) * 0.35 * math.exp(-j / 6) * math.sin(math.pi * i / n)
save('brush', fade(brush), 0.7)

# crinkle: paper, a cluster of short bright crackles that thins out
n = int(R * 0.7)
cr = [0.0] * n
for k in range(160):
    i = int(n * (random.random() ** 1.8))
    amp = random.uniform(0.3, 1) * (1 - i / n) ** 0.7
    L = random.randint(40, 220)
    for j in range(L):
        if i + j < n: cr[i + j] += random.uniform(-1, 1) * amp * math.exp(-j / (L / 4))
save('crinkle', fade(hp(cr, 0.25)), 0.6)

# tok: a soft wooden knock (a ball landing, a parcel set down)
n = int(R * 0.18)
tok = []
for i in range(n):
    t = i / R
    f = 300 + 260 * math.exp(-t * 60)
    tok.append(math.sin(2 * math.pi * f * t) * math.exp(-t * 34) + random.uniform(-1, 1) * 0.25 * math.exp(-t * 400))
save('tok', fade(lp(tok, 0.5), 2), 0.75)

# pop: a round little bubble (a heart appears)
n = int(R * 0.12)
pop = []
ph = 0.0
for i in range(n):
    t = i / R
    f = 520 + 900 * (t / 0.12) ** 0.6
    ph += 2 * math.pi * f / R
    pop.append(math.sin(ph) * math.sin(math.pi * min(1, t / 0.12)) ** 2)
save('pop', fade(pop, 2), 0.6)

# twinkle: three soft bell-like notes rising (C7, E7, G7), slightly detuned, overlapping
n = int(R * 1.3)
tw = [0.0] * n
for k, f in enumerate([2093.0, 2637.0, 3136.0]):
    s = int(R * 0.09 * k)
    for i in range(n - s):
        t = i / R
        e = math.exp(-t * 4.5) * min(1, t * 400)
        tw[s + i] += e * (math.sin(2 * math.pi * f * t) + 0.35 * math.sin(2 * math.pi * f * 2.01 * t) + 0.5 * math.sin(2 * math.pi * (f * 1.003) * t)) / 3
save('twinkle', fade(tw, 4), 0.45)


# purr: a low, contented rumble, pulsing about 24 times a second, swelling in and out
n = int(R * 1.4)
pn = lp([random.uniform(-1, 1) for _ in range(n)], 0.04)
purr = []
for i, x in enumerate(pn):
    t = i / R
    am = 0.55 + 0.45 * math.sin(2 * math.pi * 24 * t) ** 2
    env = math.sin(math.pi * t / 1.4) ** 0.8
    purr.append((x * 3 + 0.35 * math.sin(2 * math.pi * 62 * t)) * am * env)
save('purr', fade(purr, 20), 0.8)

# ---- Round 2 (KJ, 11 Dec: "more asmr vibes throughout the game and all interactions") ----
# scratch: a pencil writing a short word, little gritty strokes.
xs = []
for k in range(5):
    n = int(R * random.uniform(0.07, 0.12))
    g = [random.uniform(-1, 1) * (0.6 + 0.4 * math.sin(i / n * math.pi)) for i in range(n)]
    xs += fade(hp(lp(g, 0.55), 0.35), 8) + [0.0] * int(R * random.uniform(0.02, 0.05))
save('scratch', xs, 0.5)
# stamp: a rubber stamp pressed onto paper, a low round thump with a papery tail.
n = int(R * 0.22)
th = [math.sin(2 * math.pi * (95 - 40 * i / n) * i / R) * math.exp(-i / (R * 0.035)) for i in range(n)]
pp = lp([random.uniform(-1, 1) * math.exp(-i / (R * 0.02)) for i in range(n)], 0.3)
save('stamp', fade([a + 0.35 * b for a, b in zip(th, pp)], 10), 0.8)

# chime: a notification (KJ, 14 Dec: a chime, not a page swipe): two soft bell notes, the second a fourth up, with a short ring.
n = int(R * 0.7)
ch = [0.0] * n
for k, f in enumerate([1318.5, 1760.0]):
    s = int(R * 0.11 * k)
    for i in range(n - s):
        t = i / R
        e = math.exp(-t * 7) * min(1, t * 250)
        ch[s + i] += e * (math.sin(2 * math.pi * f * t) + 0.25 * math.sin(2 * math.pi * f * 2.0 * t) * math.exp(-t * 9))
save('chime', fade(ch, 4), 0.55)
