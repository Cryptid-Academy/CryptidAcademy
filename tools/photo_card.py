"""The photograph the camera hands you: the portrait printed in sepia on an aged Victorian card with photo corners. No portrait = a blank
smudge for creatures with no model yet. The lower margin is left clear for the stars.
  python tools/photo_card.py portrait.png|- out.png      (Blender's python ships Pillow)
"""
import sys, random
from PIL import Image, ImageDraw, ImageFilter, ImageOps, ImageChops

random.seed(7)
S = 2
W, H = 256 * S, 320 * S
PHOTO = (22 * S, 22 * S, 234 * S, 246 * S)

def noise(size, amount, blur):
    n = Image.effect_noise(size, amount)
    return n.filter(ImageFilter.GaussianBlur(blur))

def stain(base, colour, strength, blur):
    mask = noise(base.size, 90, blur).point(lambda v: int(max(0, v - 128) * strength))
    return Image.composite(Image.new('RGB', base.size, colour), base, mask)

card = Image.new('RGB', (W, H), (226, 209, 174))
card = stain(card, (170, 128, 78), 5.0, 14 * S)
card = ImageChops.multiply(card, noise((W, H), 12, 0.6).point(lambda v: min(255, v + 118)).convert('RGB'))
# browned edges
edge = Image.new('L', (W, H), 255)
ImageDraw.Draw(edge).rounded_rectangle((14 * S, 14 * S, W - 14 * S, H - 14 * S), 18 * S, fill=0)
card = Image.composite(Image.new('RGB', (W, H), (140, 102, 62)), card, edge.filter(ImageFilter.GaussianBlur(12 * S)))
d = ImageDraw.Draw(card)
d.rectangle((6 * S, 6 * S, W - 6 * S, H - 6 * S), outline=(122, 90, 52), width=S)

pw, ph = PHOTO[2] - PHOTO[0], PHOTO[3] - PHOTO[1]
# the studio backdrop: light behind the sitter, falling to dark at the corners
back = Image.new('L', (pw, ph), 70)
ImageDraw.Draw(back).ellipse((pw * 0.08, ph * 0.02, pw * 0.92, ph * 0.98), fill=196)
back = back.filter(ImageFilter.GaussianBlur(30 * S))
ground = ImageDraw.Draw(back)
if sys.argv[1] != '-':
    sitter = Image.open(sys.argv[1]).convert('RGBA')
    sitter = sitter.crop(sitter.getbbox())
    k = min(pw * 0.9 / sitter.width, ph * 0.9 / sitter.height)
    sitter = sitter.resize((int(sitter.width * k), int(sitter.height * k)), Image.LANCZOS)
    at = ((pw - sitter.width) // 2, int(ph * 0.95) - sitter.height)
    shadow = Image.new('L', (pw, ph), 0)
    ImageDraw.Draw(shadow).ellipse((pw * 0.22, ph * 0.89, pw * 0.78, ph * 0.98), fill=150)
    back = Image.composite(Image.new('L', (pw, ph), 30), back, shadow.filter(ImageFilter.GaussianBlur(6 * S)))
    grey = ImageOps.autocontrast(sitter.convert('RGB').convert('L'), 1)
    grey = grey.point(lambda v: int(24 + v * 0.8))
    back.paste(grey, at, sitter.split()[3])
else:
    ImageDraw.Draw(back).ellipse((pw * 0.32, ph * 0.28, pw * 0.68, ph * 0.9), fill=48)
    back = back.filter(ImageFilter.GaussianBlur(9 * S))
back = back.filter(ImageFilter.GaussianBlur(0.6 * S))
back = ImageChops.multiply(back, noise((pw, ph), 22, 0.5).point(lambda v: min(255, v + 124)))
vig = Image.new('L', (pw, ph), 0)
ImageDraw.Draw(vig).ellipse((-pw * 0.08, -ph * 0.08, pw * 1.08, ph * 1.08), fill=255)
back = Image.composite(back, back.point(lambda v: int(v * 0.35)), vig.filter(ImageFilter.GaussianBlur(24 * S)))
sepia = ImageOps.colorize(back, black=(32, 20, 12), mid=(138, 104, 70), white=(238, 218, 178))
card.paste(sepia, PHOTO[:2])
d.rectangle(PHOTO, outline=(70, 48, 28), width=2 * S)
for x, y, dx, dy in [(PHOTO[0], PHOTO[1], 1, 1), (PHOTO[2], PHOTO[1], -1, 1), (PHOTO[0], PHOTO[3], 1, -1), (PHOTO[2], PHOTO[3], -1, -1)]:
    a, b = 6 * S, 26 * S
    d.polygon([(x - dx * a, y - dy * a), (x + dx * b, y - dy * a), (x - dx * a, y + dy * b)], fill=(48, 31, 20))
    d.line([(x + dx * (b - 7 * S), y - dy * 2 * S), (x - dx * 2 * S, y + dy * (b - 7 * S))], fill=(150, 112, 62), width=S)
card = card.resize((W // S, H // S), Image.LANCZOS)
card.quantize(128, dither=Image.Dither.FLOYDSTEINBERG).save(sys.argv[2], optimize=True)
