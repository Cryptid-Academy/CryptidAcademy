"""The close pass sound (src/client/closePass.ts): one take timed to the pictures, made from noise and sine only, so nothing to license.
Soft footfalls, heavy breaths, a held silence, steps leaving. Every attack is eased in: it must never be a bang.
  PYTHONDONTWRITEBYTECODE=1 /Applications/Blender.app/Contents/Resources/4.2/python/bin/python3.11 tools/close_pass_sound.py
"""
import subprocess, tempfile, wave
import numpy as np

RATE, LENGTH_S, OUT = 44100, 7.2, 'assets/scene/Sounds/Fx/closePass.mp3'
rng = np.random.default_rng(7)
y = np.zeros(int(RATE * LENGTH_S))

def band(n, lo, hi):  # noise between two pitches, soft at both ends, peak 1
    f = np.fft.rfftfreq(n, 1 / RATE)
    gain = 1 / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 4)
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * gain, n)
    return x / np.abs(x).max()

def add(at, x, level):
    i = int(at * RATE)
    x = x[:len(y) - i]
    y[i:i + len(x)] += x * level

def step(at, level):  # a deep body for headphones, a duller scuff that a phone speaker can still play
    n = int(0.5 * RATE)
    t = np.arange(n) / RATE
    rise = np.clip(t / 0.025, 0, 1)
    body = np.sin(2 * np.pi * np.cumsum(42 + 40 * np.exp(-t / 0.05)) / RATE) * np.exp(-t / 0.13)
    thud = band(n, 90, 280) * np.exp(-t / 0.07)
    grit = band(n, 700, 2600) * np.exp(-t / 0.11) * np.clip(t / 0.06, 0, 1)
    add(at, (body * 0.75 + thud * 0.55 + grit * 0.12) * rise * np.clip((0.5 - t) / 0.08, 0, 1), level)

def breath(at, dur, lo, hi, level):
    n = int(dur * RATE)
    s = np.sin(np.linspace(0, np.pi, n)) ** 1.6
    rattle = 1 + 0.35 * np.sin(2 * np.pi * 27 * np.arange(n) / RATE)  # a throat, not wind
    add(at, band(n, lo, hi) * s * rattle, level)

step(0.9, 0.42)
for at, level in ((2.05, 0.55), (2.65, 0.7), (3.2, 0.82), (3.75, 0.7)):
    step(at, level)
breath(2.25, 0.65, 350, 1400, 0.16)
breath(2.95, 0.95, 160, 700, 0.3)
breath(4.15, 0.75, 130, 520, 0.2)  # while it looks
for at, level in ((4.95, 0.6), (5.4, 0.45), (5.8, 0.3), (6.2, 0.18), (6.6, 0.09)):
    step(at, level)
y /= np.abs(y).max()
# Louder (KJ, 11 Dec: louder when it crosses the screen): a soft limiter lifts the steps' tails and the breaths about 2.3x while the
# loudest footfall only reaches 0.97, so it is much louder without clipping.
DRIVE = 2.5
y = np.tanh(DRIVE * y) / np.tanh(DRIVE) * 0.97
with tempfile.NamedTemporaryFile(suffix='.wav') as t:
    o = wave.open(t.name, 'wb')
    o.setnchannels(1)
    o.setsampwidth(2)
    o.setframerate(RATE)
    o.writeframes((y * 32767).astype(np.int16).tobytes())
    o.close()
    subprocess.run(['/usr/local/bin/lame', '--quiet', '-b', '96', '-m', 'm', t.name, OUT], check=True)
print(OUT, LENGTH_S, 's')
