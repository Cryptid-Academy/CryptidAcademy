#!/usr/bin/env python3
"""Mrs Thistle's picture for the task card (a player who does not read must know who to find): auburn bun, warm face,
thistle-green collar, in her avatar's colours.   python3 tools/keeper_portrait_art.py  ->  assets/scene/Images/keeperThistle.png"""
import struct, zlib

N, SS = 128, 3
SKIN, HAIR, HAIR_HI = (224, 176, 140), (150, 40, 22), (190, 68, 36)
DRESS, COLLAR, INK, CHEEK = (74, 98, 62), (240, 228, 200), (58, 34, 22), (214, 128, 112)


def ellipse(cx, cy, rx, ry):
    return lambda x, y: ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1


def below(test, y0):
    return lambda x, y: y >= y0 and test(x, y)


def above(test, y0):
    return lambda x, y: y <= y0 and test(x, y)


def arc(cx, cy, r, w, up):
    return lambda x, y: abs(((x - cx) ** 2 + (y - cy) ** 2) ** 0.5 - r) <= w and ((y < cy - r * 0.45) if up else (y > cy + r * 0.55))


fringe_cut = ellipse(70, 79, 34, 35)
SHAPES = [  # back to front
    (ellipse(64, 20, 20, 17), HAIR),  # the bun
    (ellipse(58, 15, 8, 5), HAIR_HI),
    (ellipse(64, 63, 40, 41), HAIR),
    (below(ellipse(64, 134, 52, 40), 96), DRESS),
    (lambda x, y: 82 <= y <= 100 and abs(x - 64) <= 11, SKIN),  # neck
    (below(ellipse(64, 96, 18, 14), 97), COLLAR),
    (ellipse(64, 63, 29, 33), SKIN),
    (above(lambda x, y: ellipse(64, 60, 33, 35)(x, y) and not fringe_cut(x, y), 66), HAIR),
    (ellipse(45, 74, 7, 4.5), CHEEK),
    (ellipse(83, 74, 7, 4.5), CHEEK),
    (ellipse(52, 63, 3.4, 4.2), INK),
    (ellipse(76, 63, 3.4, 4.2), INK),
    (arc(52, 63, 10, 1.4, True), INK),  # brows
    (arc(76, 63, 10, 1.4, True), INK),
    (arc(64, 70, 14, 1.8, False), INK),  # smile
]

rows = b''
for py in range(N):
    row = b''
    for px in range(N):
        r = g = b = hits = 0
        for j in range(SS):
            for i in range(SS):
                x, y = px + (i + 0.5) / SS, py + (j + 0.5) / SS
                for test, col in reversed(SHAPES):
                    if test(x, y):
                        r, g, b, hits = r + col[0], g + col[1], b + col[2], hits + 1
                        break
        row += bytes((r // hits, g // hits, b // hits, round(255 * hits / SS ** 2))) if hits else b'\x00\x00\x00\x00'
    rows += b'\x00' + row


def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))


with open('assets/scene/Images/keeperThistle.png', 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))
