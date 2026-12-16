#!/usr/bin/env python3
"""A bold tick for the field guide's done cards, white on transparent like the other icons.
   python3 tools/check_icon_art.py  ->  assets/scene/Images/icons/check.png"""
import struct, zlib

N, SS = 128, 3
STROKES = [((24, 68), (52, 96)), ((52, 96), (106, 34))]


def near(x, y, a, b, r=11):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0.0, min(1.0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)))
    return (x - a[0] - t * dx) ** 2 + (y - a[1] - t * dy) ** 2 <= r * r


rows = b''
for py in range(N):
    row = b''
    for px in range(N):
        hits = sum(any(near(px + (i + 0.5) / SS, py + (j + 0.5) / SS, a, b) for a, b in STROKES) for j in range(SS) for i in range(SS))
        row += bytes((255, 255, 255, round(255 * hits / SS ** 2)))
    rows += b'\x00' + row


def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))


with open('assets/scene/Images/icons/check.png', 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))
