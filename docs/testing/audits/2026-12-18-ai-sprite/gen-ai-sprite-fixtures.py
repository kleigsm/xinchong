from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(r"D:\xinchongup\.t\audit\ai-sprite-fixtures")
OUT.mkdir(parents=True, exist_ok=True)


def chibi(draw, cx, cy, r, color):
    outline = (52, 44, 46, 255)
    # head
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color + (255,), outline=outline, width=max(4, r // 22))
    # ears / tufts
    draw.ellipse([cx - r * 0.85, cy - r * 1.05, cx - r * 0.3, cy - r * 0.5], fill=(255, 205, 120, 255), outline=outline, width=6)
    draw.ellipse([cx + r * 0.3, cy - r * 1.05, cx + r * 0.85, cy - r * 0.5], fill=(255, 205, 120, 255), outline=outline, width=6)
    # body
    draw.rounded_rectangle([cx - r * 0.72, cy + r * 0.8, cx + r * 0.72, cy + r * 2.2], radius=int(r * 0.5), fill=(245, 180, 70, 255), outline=outline, width=max(4, r // 22))
    # eyes
    for ex in (-r * 0.34, r * 0.34):
        draw.ellipse([cx + ex - r * 0.11, cy - r * 0.14, cx + ex + r * 0.11, cy + r * 0.14], fill=(45, 35, 38, 255))
        draw.ellipse([cx + ex - r * 0.03, cy - r * 0.09, cx + ex + r * 0.04, cy - r * 0.02], fill=(255, 255, 255, 255))
    # cheeks
    for ex in (-r * 0.55, r * 0.55):
        draw.ellipse([cx + ex - r * 0.13, cy + r * 0.18, cx + ex + r * 0.13, cy + r * 0.34], fill=(255, 140, 150, 255))
    # smile
    draw.arc([cx - r * 0.18, cy + r * 0.22, cx + r * 0.18, cy + r * 0.46], 10, 170, fill=(70, 45, 40, 255), width=max(3, r // 28))


# 1) transparent illustration 512x512, passes L2 check
ill = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
d = ImageDraw.Draw(ill)
chibi(d, 256, 210, 95, (255, 170, 120))
ill.save(OUT / "illustration.png")

# 2) "photo": single subject on a gradient-ish background
ph = Image.new("RGB", (900, 1100), (196, 214, 228))
dp = ImageDraw.Draw(ph)
dp.rectangle([0, 0, 900, 1100], fill=(196, 214, 228))
dp.rectangle([0, 820, 900, 1100], fill=(164, 188, 208))
dp.ellipse([290, 200, 610, 560], fill=(250, 224, 208))  # head
dp.rectangle([290, 500, 610, 1080], fill=(96, 142, 184))  # body
dp.ellipse([335, 330, 390, 400], fill=(50, 50, 60))
dp.ellipse([510, 330, 565, 400], fill=(50, 50, 60))
dp.arc([390, 430, 510, 520], 10, 170, fill=(160, 80, 90), width=10)
ph.save(OUT / "photo.png")

# 3) character redraw response: opaque white background + chibi in center
char = Image.new("RGB", (1024, 1024), (255, 255, 255))
dc = ImageDraw.Draw(char)
# dark outline-ish colored body ensures flood fill won't eat interior
chibi(dc, 512, 380, 190, (255, 160, 120))
dc.rectangle([330, 840, 390, 980], fill=(90, 66, 70, 255))
dc.rectangle([634, 840, 694, 980], fill=(90, 66, 70, 255))
dc.arc([420, 700, 604, 820], 190, 350, fill=(90, 66, 70, 255), width=14)
char.save(OUT / "character.png")

# 4) batches: one 1024x1024 image with 2x2 four frames per batch.
#    Different white-background frames have different bounding boxes (tests alignment).
names = ["idleA", "idleB", "click", "drag", "sleep"]
for bi, name in enumerate(names):
    img = Image.new("RGB", (1024, 1024), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    for qi in range(4):
        col, row = qi % 2, qi // 2
        ox, oy = col * 512, row * 512
        # body blob centered in each quadrant with varying height; keep 60px margin
        width = 190 + (qi * 14 + bi * 7) % 40
        height = 220 + (qi * 23 + bi * 19) % 80
        cx = ox + 256
        bottom = oy + 452
        top = bottom - height
        color = (255, 120 + bi * 18, 110 + qi * 20)
        # outline first (dark) then fill so white background flood fill stops at outline
        draw.rounded_rectangle([cx - width // 2 - 8, top - 8, cx + width // 2 + 8, bottom + 8], radius=70, fill=(64, 50, 56))
        draw.rounded_rectangle([cx - width // 2, top, cx + width // 2, bottom], radius=62, fill=color)
        # eyes
        eye_y = top + int(height * 0.33)
        for ex in (-width // 6, width // 6):
            draw.ellipse([cx + ex - 9, eye_y - 11, cx + ex + 9, eye_y + 11], fill=(40, 30, 36))
        # tiny movement per quadrant: arm or foot shift
        foot_x = cx - 30 + qi * 6
        draw.rounded_rectangle([foot_x, bottom - 8, foot_x + 36, bottom + 30], radius=9, fill=(70, 56, 62))
    img.save(OUT / f"batch-{name}.png")

# 5) a transparent-background variant of one batch, to test the "already alpha" path
t = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
dt = ImageDraw.Draw(t)
for qi in range(4):
    col, row = qi % 2, qi // 2
    ox, oy = col * 512, row * 512
    dt.rounded_rectangle([ox + 140, oy + 150 + qi * 8, ox + 372, oy + 430], radius=60, fill=(120, 190, 235, 255), outline=(40, 60, 80, 255), width=8)
t.save(OUT / "batch-click-transparent.png")

# 6) blank white batch (for negative test / validation)
Image.new("RGB", (1024, 1024), (255, 255, 255)).save(OUT / "batch-blank.png")

print("fixtures written to", OUT)
for p in sorted(OUT.glob("*.png")):
    im = Image.open(p)
    print(p.name, im.size, im.mode, p.stat().st_size)
