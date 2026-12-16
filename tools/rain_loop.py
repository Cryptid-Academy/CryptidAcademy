"""Cut the rain loop from a short recording: overlapping slices from different points (so a 4 s take does not audibly repeat) stretched to
12.5 s, with the half-second equal-power fades the game overlaps (src/client/rain.ts RAIN_CLIP_S / RAIN_FADE_S). Blender's python ships numpy.
  /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/rain_loop.py rain.wav assets/scene/Sounds/Ambience/rainLoop.mp3
"""
import subprocess, sys, tempfile, wave
import numpy as np

CLIP_S, FADE_S, SLICE_S, JOIN_S = 12.5, 0.5, 2.4, 0.5
src, out = sys.argv[1:3]
w = wave.open(src)
assert w.getsampwidth() == 2, '16-bit WAV expected'
rate = w.getframerate()
x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64).reshape(-1, w.getnchannels()).mean(axis=1) / 32768
# even out the take's own swell (it starts quiet), or the loop breathes every time a slice comes from there
k = int(0.4 * rate)
power = np.convolve(np.pad(x ** 2, (k // 2, k - k // 2 - 1), mode='reflect'), np.ones(k) / k, mode='valid')
x = x / np.sqrt(power + 1e-9) * np.sqrt(np.mean(x ** 2))
n, sl, jn = int(CLIP_S * rate), int(min(SLICE_S, len(x) / rate * 0.75) * rate), int(JOIN_S * rate)
ramp = np.sin(np.linspace(0, np.pi / 2, jn))
rng = np.random.default_rng(4)
y = np.zeros(n + sl)
at = 0
last = -1e9
while at < n:
    for _ in range(20):  # a start well away from the previous slice's
        start = rng.integers(0, len(x) - sl)
        if abs(start - last) > (len(x) - sl) * 0.35:
            break
    last = start
    seg = x[start:start + sl].copy()
    if at > 0:
        seg[:jn] *= ramp
    seg[-jn:] *= ramp[::-1]
    y[at:at + sl] += seg
    at += sl - jn
y = y[:n]
y *= min(0.11 / np.sqrt(np.mean(y ** 2)), 0.9 / np.abs(y).max())
f = int(FADE_S * rate)
edge = np.sin(np.linspace(0, np.pi / 2, f))
y[:f] *= edge
y[-f:] *= edge[::-1]
with tempfile.NamedTemporaryFile(suffix='.wav') as t:
    o = wave.open(t.name, 'wb')
    o.setnchannels(1)
    o.setsampwidth(2)
    o.setframerate(rate)
    o.writeframes((y * 32767).astype(np.int16).tobytes())
    o.close()
    subprocess.run(['/usr/local/bin/lame', '--quiet', '-b', '64', '-m', 'm', t.name, out], check=True)
print(out, round(len(y) / rate, 2), 's')
