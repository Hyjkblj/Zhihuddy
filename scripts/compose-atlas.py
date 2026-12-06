"""Compose cached frames into the pet atlas using scripts/pet-poses.json.

Frames arrive at 1024x1024 with the character floating on white. Each action is
trimmed to its ink, scaled by one shared factor so the character does not pulse,
then placed bottom-centre in its cell. Unused cells stay fully transparent.
"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw

MANIFEST = json.loads(Path("scripts/pet-poses.json").read_text(encoding="utf-8"))
CELL = MANIFEST["cell"]
COLS = MANIFEST["columns"]
ACTIONS = MANIFEST["actions"]
ROWS = len(ACTIONS)
PAD = 8
WHITE = 245

def ink_bbox(img):
    mask = img.convert("L").point(lambda v: 255 if v < WHITE else 0)
    return mask.getbbox()

BACKGROUND_SENTINEL = (255, 0, 255)


def to_ink(im):
    """Strip the white backdrop, keeping the character's own white body.

    The character is white-filled with a black outline on a white canvas, so
    luminance cannot separate them: a brightness threshold would hollow out the
    body. Instead flood-fill the background from the canvas edges and keep every
    pixel the fill could not reach. White enclosed by the outline survives.
    """
    rgb = im.convert("RGB")
    width, height = rgb.size

    # Flood the image itself, never a dilated copy: dilating the barrier would
    # stop the fill early and leave a white halo around the outline in the alpha.
    work = rgb.copy()
    for seed in ((0, 0), (width - 1, 0), (0, height - 1), (width - 1, height - 1)):
        ImageDraw.floodfill(work, seed, BACKGROUND_SENTINEL, thresh=32)

    # A frame whose fill reached the centre has a broken outline; its body would
    # render hollow. Drop it and let the row cycle what is left.
    if work.getpixel((width // 2, height // 2)) == BACKGROUND_SENTINEL:
        return None

    out = rgb.convert("RGBA")
    alpha = Image.new("L", work.size, 255)
    alpha.putdata([0 if px == BACKGROUND_SENTINEL else 255 for px in work.getdata()])
    out.putalpha(alpha)
    return out


def load_frames(state, count):
    d = Path(".cache/frames") / state
    files = sorted(d.glob("*.png"))[:count]
    out = []
    for p in files:
        im = Image.open(p).convert("RGB")
        ink = to_ink(im)
        if ink is None:
            print(f"skipped broken frame: {p}")
            continue
        box = ink.getchannel("A").getbbox()
        if box is None:
            continue
        out.append(ink.crop(box))
    return out

def build(out_path):
    atlas = Image.new("RGBA", (COLS * CELL, ROWS * CELL), (0, 0, 0, 0))
    report = []
    idle = load_frames("idle", COLS)

    # One scale for the whole atlas. Scaling per action makes the character jump
    # in size whenever the state changes, which the QA rubric forbids.
    every = []
    for entry in ACTIONS:
        every.extend(load_frames(entry["state"], len(entry["poses"])))
    if not every:
        raise SystemExit("no usable frames")
    global_scale = min(
        (CELL - 2 * PAD) / max(f.height for f in every),
        (CELL - 2 * PAD) / max(f.width for f in every),
        1.0,
    )
    print("global scale", round(global_scale, 4))
    for action in ACTIONS:
        wanted = len(action["poses"])
        frames = load_frames(action["state"], wanted)
        source = "generated"
        if not frames:
            # Art is generated in batches and the account can run out mid-run. A
            # row with no frames would leave the pet invisible in that state, so
            # an unfinished row borrows the idle loop instead.
            frames = idle[:wanted] if idle else []
            source = "idle-fallback"
        elif len(frames) < wanted:
            # A short row cycles what it has so the loop still closes. The rubric
            # prefers real variants, so the row is reported for regeneration.
            frames = [frames[i % len(frames)] for i in range(wanted)]
            source = "cycled"
        if not frames:
            report.append({"row": action["row"], "state": action["state"], "frames": 0, "source": "empty"})
            continue
        scale = global_scale
        for col, im in enumerate(frames[:COLS]):
            w, h = max(1, round(im.width * scale)), max(1, round(im.height * scale))
            scaled = im.resize((w, h), Image.LANCZOS)
            x = col * CELL + (CELL - w) // 2
            y = action["row"] * CELL + CELL - PAD - h
            atlas.paste(scaled, (x, y))
        report.append({"row": action["row"], "state": action["state"], "frames": len(frames[:COLS]), "source": source})
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    atlas.save(out_path, "WEBP", quality=92, method=6)
    return report

if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "src/desktop/renderer/assets/spritesheet.webp"
    print(json.dumps(build(target), ensure_ascii=False))
    im = Image.open(target)
    print("size", im.size, "bytes", Path(target).stat().st_size)
