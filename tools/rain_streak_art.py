#!/usr/bin/env python3
"""A falling raindrop for the rain particles: a thin upright streak, bright at its head and fading up its tail.
   python3 tools/rain_streak_art.py  ->  assets/scene/Images/rainStreak.png"""
import struct, zlib

N = 64
rows = b''
for y in range(N):
    t = y / (N - 1)  # 0 at the top of the tail, 1 at the head
    along = max(0.0, min(1.0, t * 1.15)) ** 1.4 * min(1.0, (1 - t) / 0.08)
    row = b''
    for x in range(N):
        across = max(0.0, 1 - abs(x - (N - 1) / 2) / (1.2 + 2.0 * t))
        row += bytes((255, 255, 255, round(255 * min(1.0, along * across * 1.5))))
    rows += b'\x00' + row


def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))


with open('assets/scene/Images/rainStreak.png', 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))
