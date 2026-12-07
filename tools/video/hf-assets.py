#!/usr/bin/env python3
"""Prepare the assets of the HyperFrames demo film in video/hf/assets/.

Run from the repository root after tools/video/capture.ts has written
video/footage/. It copies the fonts and the music, scales each clip to the exact
pixel size it is shown at in the film (Lanczos, so Chrome never has to shrink a
3x frame itself), crops the specimen stills used on the title and end cards and
draws the paper ground.

    python3 tools/video/hf-assets.py

Needs ffmpeg, Pillow and numpy. Everything it writes under video/hf/assets/ is
derived and can be rebuilt; footage/ and music/ there are gitignored.
"""

import shutil
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FOOTAGE = ROOT / "video" / "footage"
ASSETS = ROOT / "video" / "hf" / "assets"

# 390x844 CSS px shown 944 px tall (scale 1.1185). The card (390x512) is shown
# at 1.7026 so its print reads at about 25 px.
PHONE = (436, 944)
CARD = (664, 872)
PHONE_CLIPS = ["plate", "log", "lived", "died", "call", "cracked", "end"]

PAPER = (240, 232, 213)  # --paper, #f0e8d5

# The captured clips come out of the render about 4 levels darker in every
# channel than the page they were shot from (the game page #f0e8d5 measured
# 236,229,209 in a snapshot, the vermilion button 174,42,20 against 179,47,24).
# A flat lift of 4 luma codes brings both back within one level, so the phone
# page and the feed card sit on the HTML paper without a darker box around
# them. Measured with `hyperframes snapshot` on the card beat.
LUMA_LIFT = 4


def run(*args: str) -> None:
    subprocess.run(args, check=True)


def scale_clip(name: str, size: tuple[int, int]) -> None:
    src = FOOTAGE / f"{name}.mp4"
    out = ASSETS / "footage" / f"{name}.mp4"
    w, h = size
    run(
        "ffmpeg", "-loglevel", "error", "-y", "-i", str(src),
        "-vf", (
            f"scale={w}:{h}:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p,"
            f"lutyuv=y='clip(val+{LUMA_LIFT},16,235)',"
            "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
        ),
        "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-g", "15",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
        "-movflags", "+faststart", "-an", str(out),
    )


def smooth_noise(rng: np.random.Generator, shape: tuple[int, int], cells: tuple[int, int]) -> np.ndarray:
    """Noise drawn on a coarse grid and enlarged bicubically: soft, no streaks."""
    h, w = shape
    raw = rng.standard_normal((cells[1], cells[0])).astype(np.float32)
    img = Image.fromarray(raw, mode="F").resize((w, h), Image.BICUBIC)
    arr = np.asarray(img).astype(np.float32)
    arr -= arr.mean()
    return arr / (arr.std() + 1e-6)


def paper() -> None:
    """A quiet laid paper: broad mottling, a little tooth, nothing that moves."""
    rng = np.random.default_rng(1868)
    h, w = 1080, 1920
    tone = smooth_noise(rng, (h, w), (16, 9)) * 1.6 + smooth_noise(rng, (h, w), (240, 135)) * 0.6
    tooth = rng.standard_normal((h, w)).astype(np.float32) * 1.0
    # faint horizontal laid lines, the way rag paper holds the mould
    laid = np.sin(np.arange(h, dtype=np.float32) * (2 * np.pi / 7.0))[:, None] * 0.3
    delta = np.clip(tone + tooth + laid, -6, 6)
    base = np.array(PAPER, dtype=np.float32)[None, None, :]
    warm = np.array([1.0, 1.0, 1.15], dtype=np.float32)[None, None, :]
    img = base + delta[:, :, None] * warm
    Image.fromarray(img.round().clip(0, 255).astype(np.uint8)).save(ASSETS / "paper.png", optimize=True)


def stills() -> None:
    out = ASSETS / "stills"
    card = Image.open(FOOTAGE / "stills" / "card.png").convert("RGB")
    # the three figures of the feed card, with their labels, above its rule
    card.crop((60, 330, 1110, 784)).save(out / "three-figures.png", optimize=True)
    cracked = Image.open(FOOTAGE / "stills" / "cracked.png").convert("RGB")
    # Fig. A deadly (stamped) and Fig. B wholesome (ticked) from the cracked page
    cracked.crop((40, 700, 1150, 1560)).save(out / "fig-a-b.png", optimize=True)


def reddit() -> None:
    """The two real Reddit screenshots of beat 7, shown at 1:1 in a 744 px window.

    The feed shot is cropped to the post column (the sidebar starts at x 760),
    13 px in from the left so its feed card's left edge (x 20) sits where the
    thread shot's card does (x 7). The cards differ in width (700 and 732 px),
    so the film never lays one over the other: it fades through white.
    """
    src = FOOTAGE / "reddit"
    out = ASSETS / "footage"
    Image.open(src / "feed.png").convert("RGB").crop((13, 0, 757, 992)).save(out / "reddit-feed.png", optimize=True)
    Image.open(src / "thread.png").convert("RGB").save(out / "reddit-thread.png", optimize=True)


def main() -> None:
    for sub in ("fonts", "footage", "music", "stills"):
        (ASSETS / sub).mkdir(parents=True, exist_ok=True)
    for f in ("fell-regular.woff2", "fell-italic.woff2", "fell-sc.woff2", "aurore.woff2",
              "OFL-IM-Fell-English.txt", "OFL-La-Belle-Aurore.txt"):
        shutil.copy2(ROOT / "public" / "fonts" / f, ASSETS / "fonts" / f)
    shutil.copy2(ROOT / "video" / "music" / "parlour-a.mp3", ASSETS / "music" / "parlour-a.mp3")
    for name in PHONE_CLIPS:
        scale_clip(name, PHONE)
    scale_clip("card", CARD)
    stills()
    reddit()
    paper()
    print("assets written to", ASSETS)


if __name__ == "__main__":
    main()
