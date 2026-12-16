#!/usr/bin/env python3
"""The glint that drifts up from a sample (KJ, 14 Dec: the particles were see-through squares, no texture at all): a soft
four-pointed star in a faint halo, white so the emitter's colour tints it. Standard library only.
   python3 tools/glint_art.py  ->  assets/scene/Images/glint.png"""
import math, struct, zlib

N = 128


def alpha(x, y):
    u, v = (x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1
    r = math.hypot(u, v)
    halo = 0.4 * math.exp(-(r / 0.34) ** 2)
    core = math.exp(-(r / 0.16) ** 2)
    ray = max(math.exp(-(abs(a) / 0.045) ** 1.2) * max(0.0, 1 - abs(b) / 0.95) ** 1.6 for a, b in ((u, v), (v, u)))
    return min(1.0, halo + core + ray)


rows = b''.join(b'\x00' + b''.join(bytes((255, 255, 255, round(alpha(x, y) * 255))) for x in range(N)) for y in range(N))
chunk = lambda tag, data: struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
with open('assets/scene/Images/glint.png', 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))
print('ok')
