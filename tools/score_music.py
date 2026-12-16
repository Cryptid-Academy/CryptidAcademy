"""The background music (KJ, 15 Dec: one 30 s theme on repeat was too much): her three ElevenLabs tracks, levelled to one another,
eased in and saved smaller for the World. Never writes over its sources.
  /usr/bin/python3 tools/score_music.py
"""
import array, math, os, subprocess, tempfile, wave

MUSIC = 'assets/scene/Sounds/Music/'
TARGET_DB = -18.0  # the old theme's level, so the volume in ambience.json still fits
PEAK_DB = -1.0
FADE_IN_S = 1.5
TRACKS = {'Academy_Lanterns_2026-12-14T234132': 'lanterns', 'Quiet_Shelves_2026-12-15T000229': 'quietShelves', 'Twilight_Grounds_2026-12-15T000513': 'twilight'}

for src, name in TRACKS.items():
    with tempfile.TemporaryDirectory() as tmp:
        raw, out = os.path.join(tmp, 'in.wav'), os.path.join(tmp, 'out.wav')
        subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16', MUSIC + src + '.mp3', raw], check=True)
        with wave.open(raw) as w:
            params, data = w.getparams(), array.array('h', w.readframes(w.getnframes()))
        rms = math.sqrt(sum(x * x for x in data) / len(data)) / 32768
        peak = max(abs(x) for x in data) / 32768
        gain = min(10 ** (TARGET_DB / 20) / rms, 10 ** (PEAK_DB / 20) / peak)
        fade = int(FADE_IN_S * params.framerate) * params.nchannels
        for i, x in enumerate(data):
            data[i] = max(-32768, min(32767, int(x * gain * (min(1.0, i / fade)))))
        with wave.open(out, 'wb') as w:
            w.setparams(params)
            w.writeframes(data.tobytes())
        subprocess.run(['lame', '--quiet', '-b', '96', out, MUSIC + name + '.mp3'], check=True)
        print(f'{name}: {len(data) / params.nchannels / params.framerate:.1f} s, gain {20 * math.log10(gain):+.1f} dB, {os.path.getsize(MUSIC + name + ".mp3") // 1024} KB')
