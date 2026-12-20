#!/usr/bin/env python3
"""Generate the synthetic sample answer sheet and the boxes that go with it.

The sheet is made here, so the answer boxes are exact rather than guessed: the
same rectangles a vision model would have to estimate are measured off the page.
Writes samples/sample-answer-sheet.png and assets/sample.js.
"""
import json, random, textwrap
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 1240, 1460
MARGIN = 88
INK = (32, 30, 28)
BLUE = (26, 42, 108)
RULE = (216, 226, 238)

F_PRINT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
F_PRINT_R = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
F_HAND = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf"

im = Image.new("RGB", (W, H), (253, 252, 247))
d = ImageDraw.Draw(im)

# ruled paper
y = 300
while y < H - 40:
    d.line([(MARGIN - 30, y), (W - MARGIN + 30, y)], fill=RULE, width=1)
    y += 52
# margin rule
d.line([(MARGIN - 12, 250), (MARGIN - 12, H - 40)], fill=(232, 200, 200), width=2)

# header
head = "UNIT TEST  —  PHYSICS (CLASS 12)"
sub = "Chapter 3: Current Electricity      Maximum marks 11      Time allowed 30 minutes"
f1 = ImageFont.truetype(F_PRINT, 34)
f2 = ImageFont.truetype(F_PRINT_R, 21)
w1 = d.textbbox((0, 0), head, font=f1)[2]
d.text(((W - w1) / 2, 96), head, font=f1, fill=INK)
w2 = d.textbbox((0, 0), sub, font=f2)[2]
d.text(((W - w2) / 2, 148), sub, font=f2, fill=(70, 66, 60))
d.line([(MARGIN, 196), (W - MARGIN, 196)], fill=INK, width=2)

fname = ImageFont.truetype(F_HAND, 26)
d.text((MARGIN, 212), "Name:  (sample sheet, no real student)", font=fname, fill=BLUE)
d.text((820, 212), "Roll no:  -", font=fname, fill=BLUE)

rnd = random.Random(7)


def hand_block(lines, x, y, size=30, width=1020, seed=1):
    """Draw jittered, slightly rotated words so it reads as handwriting, not print.
    A line may be a dict: {"t": text, "strike": True} is written, then crossed out;
    {"t": text, "size": 25} is written smaller, the way a student squeezes in a fix."""
    r = random.Random(seed)
    cy = y
    for line in lines:
        strike = False
        lsize = size
        if isinstance(line, dict):
            strike = bool(line.get("strike"))
            lsize = int(line.get("size", size))
            line = line["t"]
        font = ImageFont.truetype(F_HAND, lsize + r.randint(-1, 2))
        cx = x
        line_top = cy
        line_bottom = cy + lsize
        for word in line.split(" "):
            bb = d.textbbox((0, 0), word, font=font)
            ww, wh = bb[2] - bb[0], bb[3] - bb[1]
            tile = Image.new("RGBA", (ww + 16, wh + 22), (0, 0, 0, 0))
            td = ImageDraw.Draw(tile)
            td.text((8 - bb[0], 10 - bb[1]), word, font=font, fill=BLUE + (255,))
            tile = tile.rotate(r.uniform(-4.2, 4.2), resample=Image.BICUBIC, expand=1)
            im.paste(tile, (int(cx), int(cy + r.uniform(-2.4, 2.4))), tile)
            cx += ww + r.uniform(7, 14)
            if cx > x + width - 70:
                cx = x
                cy += lsize + 14
                line_bottom = cy
        if strike:
            # the student's own pen through it: two passes, not a ruled line
            for k in range(2):
                pts = []
                step = 12
                px = x - 4
                while px < min(cx, x + width - 20):
                    pts.append((px, line_top + 12 + r.uniform(-3.5, 3.5) + k * 3))
                    px += step
                if len(pts) > 1:
                    d.line(pts, fill=(38, 40, 52), width=2)
        cy += lsize + 14
    return cy


def scrawl(x, y, seed=5):
    """A small impatient squiggle in the margin."""
    r = random.Random(seed)
    pts = []
    px, py = x, y
    for i in range(26):
        px += r.uniform(1.5, 4.5)
        py += r.uniform(-7, 7)
        pts.append((px, py))
    d.line(pts, fill=BLUE, width=2)


QUESTIONS = [
    dict(number="Q1", marks=2,
         text="State Ohm's law and write its mathematical form.",
         lines=["Ohm's law: at constant temperature, the current through",
                "a conductor is directly proportional to the p.d. across it.",
                "So V = I R"]),
    dict(number="Q2", marks=3,
         text="A wire of resistance 12 ohm is stretched uniformly to three times its original length. Find its new resistance.",
         lines=["Volume stays the same, so R is proportional to L.",
                {"t": "R = 12 x 9 = 108 ohm", "strike": True},
                "New R = 12 x 3 = 36 ohm"]),
    dict(number="Q3", marks=2,
         text="Two resistors of 4 ohm and 6 ohm are connected in parallel. Find their equivalent resistance.",
         lines=["R = R1 + R2 = 4 + 6 = 10 ohm",
                {"t": "or 1/R = 1/4 + 1/6 ?", "size": 25}]),
    dict(number="Q4", marks=3,
         text="State Kirchhoff's junction rule and write it in mathematical form.",
         lines=["At a junction the total current entering is equal to the",
                "total current leaving it.  Sum I(in) = Sum I(out)",
                {"t": "sign convention ... ", "size": 25}]),
    dict(number="Q5", marks=1,
         text="A resistor of 5 ohm carries a current of 2 A. Find the potential difference across it.",
         lines=["V = I R = 5 x 2 = 10"]),
]

fq = ImageFont.truetype(F_PRINT, 24)
fq_r = ImageFont.truetype(F_PRINT_R, 24)

y = 300
boxes = {}
for i, q in enumerate(QUESTIONS):
    label = "%s  (%d marks)" % (q["number"], q["marks"])
    d.text((MARGIN, y), label, font=fq, fill=INK)
    lab_w = d.textbbox((0, 0), label, font=fq)[2]
    x0 = MARGIN + lab_w + 14
    avail = W - MARGIN - 24 - x0
    words, wrapped, cur = q["text"].split(), [], ""
    for word in words:
        trial = (cur + " " + word).strip()
        if d.textbbox((0, 0), trial, font=fq_r)[2] <= avail:
            cur = trial
        else:
            wrapped.append(cur); cur = word
    if cur:
        wrapped.append(cur)
    ty = y
    first = True
    for line in wrapped:
        d.text((x0 if first else MARGIN + 30, ty), line, font=fq_r, fill=INK)
        ty += 34
        first = False
    ans_top = ty + 16
    ans_bottom = hand_block(q["lines"], MARGIN + 34, ans_top, seed=i + 3)
    boxes[q["number"]] = dict(
        x=round((MARGIN + 20) / W, 4),
        y=round((ans_top - 6) / H, 4),
        w=round((W - 2 * MARGIN - 10) / W, 4),
        h=round((ans_bottom - ans_top + 14) / H, 4),
    )
    y = ans_bottom + 46

scrawl(MARGIN - 34, y - 90, seed=11)
d.text((MARGIN, y + 6), "— end of paper —", font=ImageFont.truetype(F_PRINT_R, 20), fill=(120, 114, 104))

# a little photo character: soft vignette
vign = Image.new("L", (W, H), 0)
vd = ImageDraw.Draw(vign)
vd.rectangle([26, 26, W - 26, H - 26], fill=255)
vign = vign.filter(ImageFilter.GaussianBlur(30))
im = Image.composite(im, Image.new("RGB", (W, H), (232, 228, 218)), vign)

im.save("samples/sample-answer-sheet.png", optimize=True)
print(json.dumps(boxes, indent=2))
with open("/tmp/boxes.json", "w") as fh:
    json.dump(boxes, fh)
