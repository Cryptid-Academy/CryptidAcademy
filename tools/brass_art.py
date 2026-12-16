# Shared by the screen-icon scripts (magnifier_art.py, lamp_art.py): a brass-coloured paint kit on a square canvas, drawn four times
# larger and averaged down for smooth edges, then written as a PNG. Needs numpy only.
import struct
import zlib
import numpy as np

S, SS = 256, 4
N = S * SS
y, x = np.mgrid[0:N, 0:N] / N


def rgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def mix(a, b, t):
    return a + (b - a) * np.clip(t, 0, 1)[..., None]


INK, BRASS_DARK, BRASS, BRASS_LIGHT = rgb('3a2412'), rgb('8a5f1e'), rgb('b8862f'), rgb('e8c878')


class Canvas:
    def __init__(self):
        self.img = np.zeros((N, N, 4))

    def paint(self, mask, colour, alpha=1.0):
        img = self.img
        a = (mask * alpha)[..., None]
        out_a = a + img[..., 3:] * (1 - a)
        img[..., :3] = (colour * a + img[..., :3] * img[..., 3:] * (1 - a)) / np.maximum(out_a, 1e-6)
        img[..., 3:] = out_a

    def save(self, path):
        # average down (colour weighted by alpha) and write the PNG
        a = self.img[..., 3:]
        pm = (self.img[..., :3] * a).reshape(S, SS, S, SS, 3).mean((1, 3))
        a = a.reshape(S, SS, S, SS, 1).mean((1, 3))
        out = (np.clip(np.concatenate([pm / np.maximum(a, 1e-6), a], -1), 0, 1) * 255 + 0.5).astype(np.uint8)

        def chunk(tag, data):
            return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))

        raw = b''.join(b'\x00' + row.tobytes() for row in out)
        open(path, 'wb').write(
            b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', S, S, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
