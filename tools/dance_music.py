"""Louder dance music (KJ, 1 Dec: a Mothman danced and nobody noticed). A scene sound cannot be played above volume 1, so the loudness has
to be in the file. Each track is raised to TARGET_DB average, its peaks held under CEILING_DB by a look-ahead limiter. The originals are
left alone. Blender's python (or macOS /usr/bin/python3) ships numpy.
  /usr/bin/python3 tools/dance_music.py
"""
import os, subprocess, tempfile, wave
import numpy as np

MUSIC = 'assets/scene/Sounds/Music/'
TRACKS = ['danceMandolin', 'danceHero']
TARGET_DB, CEILING_DB = -11.5, -1.0
AHEAD_S, RELEASE_S = 0.004, 0.08


def limit(x, rate):
    ceiling = 10 ** (CEILING_DB / 20)
    peak = np.abs(x).max(axis=1)
    need = np.minimum(1.0, ceiling / np.maximum(peak, 1e-9))
    ahead = int(AHEAD_S * rate)
    wrapped = np.concatenate([need, need[:ahead]])  # the track loops
    held = np.lib.stride_tricks.sliding_window_view(wrapped, ahead + 1).min(axis=1)
    back = np.exp(-1 / (RELEASE_S * rate))
    gain = np.empty_like(held)
    g = 1.0
    for i, h in enumerate(held):
        g = h if h < g else h + (g - h) * back
        gain[i] = g
    return x * gain[:, None]


db = lambda v: 20 * np.log10(v + 1e-12)
for name in TRACKS:
    with tempfile.TemporaryDirectory() as d:
        raw, done = os.path.join(d, 'in.wav'), os.path.join(d, 'out.wav')
        subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16', MUSIC + name + '.mp3', raw], check=True)
        w = wave.open(raw)
        rate, ch = w.getframerate(), w.getnchannels()
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64).reshape(-1, ch) / 32768
        gain = 10 ** (TARGET_DB / 20) / np.sqrt(np.mean(x ** 2))
        for _ in range(6):  # limiting takes some loudness back: raise the gain until the average lands
            y = limit(x * gain, rate)
            gain *= 10 ** (TARGET_DB / 20) / np.sqrt(np.mean(y ** 2))
        o = wave.open(done, 'wb')
        o.setnchannels(ch)
        o.setsampwidth(2)
        o.setframerate(rate)
        o.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())
        o.close()
        out = MUSIC + name + 'Loud.mp3'
        subprocess.run(['/usr/local/bin/lame', '--quiet', '-b', '128', done, out], check=True)
        check = os.path.join(d, 'check.wav')
        subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16', out, check], check=True)
        c = wave.open(check)
        z = np.frombuffer(c.readframes(c.getnframes()), np.int16).astype(np.float64) / 32768
        print(f'{name}: average {db(np.sqrt(np.mean(x ** 2))):.1f} -> {db(np.sqrt(np.mean(z ** 2))):.1f} dB, peak {db(np.abs(z).max()):.1f} dB, '
              f'{len(x) / rate:.2f} s -> {c.getnframes() / c.getframerate():.2f} s, {os.path.getsize(out) // 1024} KB')
