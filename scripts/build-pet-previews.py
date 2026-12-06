import json
from pathlib import Path
from PIL import Image, ImageDraw

M = json.loads(Path("scripts/pet-poses.json").read_text(encoding="utf-8"))
CELL = M["cell"]
COLS, ROWS = M["columns"], len(M["actions"])
atlas = Image.open("src/desktop/renderer/assets/spritesheet.webp").convert("RGBA")

# icons from the idle frame
frame = atlas.crop((0, 0, CELL, CELL))
box = frame.getchannel("A").getbbox()
if box: frame = frame.crop(box)
for size, name in [(32, "tray-32.png"), (16, "tray-16.png"), (256, "icon-256.png")]:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sc = min((size - 2) / frame.height, (size - 2) / frame.width)
    w, h = max(1, round(frame.width * sc)), max(1, round(frame.height * sc))
    small = frame.resize((w, h), Image.LANCZOS)
    canvas.paste(small, ((size - w) // 2, (size - h) // 2), small)
    canvas.save(f"src/desktop/renderer/assets/{name}")
print("icons done")

# gifs
out_dir = Path("docs/pet-refs/gifs"); out_dir.mkdir(parents=True, exist_ok=True)
for a in M["actions"]:
    n = min(len(a["poses"]), COLS)
    frames = []
    for c in range(n):
        cell = atlas.crop((c*CELL, a["row"]*CELL, (c+1)*CELL, (a["row"]+1)*CELL))
        bg = Image.new("RGB", cell.size, (236,241,249)); bg.paste(cell,(0,0),cell)
        frames.append(bg.resize((CELL*2, CELL*2), Image.LANCZOS))
    frames[0].save(out_dir / f"{a['state']}.gif", save_all=True, append_images=frames[1:],
                   duration=a["durations"], loop=0, disposal=2)
print("gifs done")

# contact sheet over a checkerboard
sheet = Image.new("RGB", (COLS * CELL, ROWS * CELL), (255, 255, 255))
d = ImageDraw.Draw(sheet)
for y in range(0, ROWS * CELL, 24):
    for x in range(0, COLS * CELL, 24):
        if (x // 24 + y // 24) % 2 == 0:
            d.rectangle([x, y, x + 23, y + 23], fill=(214, 228, 243))
for r, a in enumerate(M["actions"]):
    for c in range(COLS):
        cell = atlas.crop((c*CELL, r*CELL, (c+1)*CELL, (r+1)*CELL))
        sheet.paste(cell, (c*CELL, r*CELL), cell)
sheet.resize((COLS*CELL//2, ROWS*CELL//2), Image.LANCZOS).save("docs/pet-refs/atlas-contact-sheet.png")
print("sheet done")
