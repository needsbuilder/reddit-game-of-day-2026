#!/usr/bin/env python3
"""Prepare the assets of the second demo film in video/hf2/assets/.

Run from anywhere after tools/video/story.ts has written video/footage2/:

    python3 tools/video/hf2-assets.py

It copies the fonts and the music, re-encodes the story clips at their full
1170x2532 (3x) size with a small luma lift so the phone page matches the
paper (the composition scales them, never above 0.94x, so Chrome only ever
shrinks a frame a little), copies the two real Reddit screenshots and the
card still, draws the paper ground, and synthesises the sound cues.

The sound cues are the game's own Web Audio sounds (src/client/sound.ts)
rendered offline with the same envelopes and filters: the stamp is the game's
thud, the tap is a quieter snap, the chew is its chew, the tick is its pencil
scratch. A few have no game equivalent and are made the same way from
filtered noise (the slip's flutter, the page turn).

Needs ffmpeg, Pillow, numpy and scipy. Everything written under
video/hf2/assets/ is derived and can be rebuilt; footage/ and music/ there are
gitignored.
"""

import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.signal import lfilter

ROOT = Path(__file__).resolve().parents[2]
FOOTAGE = ROOT / "video" / "footage2"
REDDIT = ROOT / "video" / "footage" / "reddit"
ASSETS = ROOT / "video" / "hf2" / "assets"

CLIPS = ["card", "a-plate", "a-lived", "a-died", "a-call", "b-crack", "b-guide", "cracked", "card-after", "a-end"]

PAPER = (240, 232, 213)  # --paper, #f0e8d5

# The harness clips come out 2 levels darker than the page they were shot
# from (paper 238,231,211 in the clip against 240,232,213 in the PNG still).
LUMA_LIFT = 2

SR = 48000


def run(*args: str) -> None:
    subprocess.run(args, check=True)


def encode_clip(name: str) -> None:
    src = FOOTAGE / f"{name}.mp4"
    out = ASSETS / "footage" / f"{name}.mp4"
    run(
        "ffmpeg", "-loglevel", "error", "-y", "-i", str(src),
        "-vf", (
            f"format=yuv420p,lutyuv=y='clip(val+{LUMA_LIFT},16,235)',"
            "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
        ),
        "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-g", "15",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
        "-movflags", "+faststart", "-an", str(out),
    )


def smooth_noise(rng: np.random.Generator, shape: tuple[int, int], cells: tuple[int, int]) -> np.ndarray:
    h, w = shape
    raw = rng.standard_normal((cells[1], cells[0])).astype(np.float32)
    img = Image.fromarray(raw, mode="F").resize((w, h), Image.BICUBIC)
    arr = np.asarray(img).astype(np.float32)
    arr -= arr.mean()
    return arr / (arr.std() + 1e-6)


def paper() -> None:
    """The same quiet laid paper as the first film (same seed)."""
    rng = np.random.default_rng(1868)
    h, w = 1080, 1920
    tone = smooth_noise(rng, (h, w), (16, 9)) * 1.6 + smooth_noise(rng, (h, w), (240, 135)) * 0.6
    tooth = rng.standard_normal((h, w)).astype(np.float32) * 1.0
    laid = np.sin(np.arange(h, dtype=np.float32) * (2 * np.pi / 7.0))[:, None] * 0.3
    delta = np.clip(tone + tooth + laid, -6, 6)
    base = np.array(PAPER, dtype=np.float32)[None, None, :]
    warm = np.array([1.0, 1.0, 1.15], dtype=np.float32)[None, None, :]
    img = base + delta[:, :, None] * warm
    Image.fromarray(img.round().clip(0, 255).astype(np.uint8)).save(ASSETS / "paper.png", optimize=True)


def stills() -> None:
    out = ASSETS / "stills"
    # The real Reddit captures, whole: the film crops them with its camera.
    for f in ("feed-full.png", "thread-full.png"):
        Image.open(REDDIT / f).convert("RGB").save(out / f, optimize=True)
    # The game's own line under the feed card (card still, 3x):
    # "None of these exist. Do not eat real mushrooms because of a Reddit game."
    # Cut out of its paper (alpha from how far each pixel is darker than the
    # paper), so it sits on the film's paper without a lighter box around it.
    card = Image.open(FOOTAGE / "stills" / "card.png").convert("RGB").crop((36, 1272, 680, 1404))
    rgb = np.asarray(card).astype(np.float32)
    lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    paper_lum = float(np.median(lum))
    alpha = np.clip((paper_lum - lum) / (paper_lum - 70.0), 0, 1)
    ink = rgb[alpha > 0.9].mean(axis=0)  # the line's own grey-brown, one colour
    rgba = np.dstack([np.broadcast_to(ink, rgb.shape), alpha * 255]).round().astype(np.uint8)
    Image.fromarray(rgba, "RGBA").save(out / "card-line.png", optimize=True)


# ---------------------------------------------------------------- sound


def lcg_noise(n: int) -> np.ndarray:
    """The game's fixed LCG noise (sound.ts noiseBuffer), so it is the same hiss."""
    out = np.empty(n, dtype=np.float64)
    seed = 0x2F6B
    for i in range(n):
        seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
        out[i] = (seed / 0x7FFFFFFF) * 2 - 1
    return out


NOISE = lcg_noise(SR * 2)


def biquad(kind: str, freq: float, q: float) -> tuple[np.ndarray, np.ndarray]:
    """RBJ cookbook biquads, as Web Audio's BiquadFilterNode computes them."""
    w0 = 2 * np.pi * freq / SR
    cos, sin = np.cos(w0), np.sin(w0)
    if kind == "lowpass":
        alpha = sin / (2 * 10 ** (q / 20))
        b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
    elif kind == "highpass":
        alpha = sin / (2 * 10 ** (q / 20))
        b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
    else:  # bandpass, constant 0 dB peak
        alpha = sin / (2 * q)
        b = [alpha, 0, -alpha]
    a = [1 + alpha, -2 * cos, 1 - alpha]
    return np.array(b) / a[0], np.array(a) / a[0]


def env(n: int, peak: float, attack: float, decay: float) -> np.ndarray:
    """Exponential ramps from 0.0001 to peak and back, as the game's envelope()."""
    t = np.arange(n) / SR
    g = np.full(n, 0.0001)
    a = t < attack
    g[a] = 0.0001 * (peak / 0.0001) ** (t[a] / attack)
    d = (t >= attack) & (t < attack + decay)
    g[d] = peak * (0.0001 / peak) ** ((t[d] - attack) / decay)
    return g


def noise(buf: np.ndarray, at: float, peak: float, attack: float, decay: float,
          kind: str, freq: float, q: float, length: float, offset: int = 0) -> None:
    n = int(length * SR)
    b, a = biquad(kind, freq, q)
    sig = lfilter(b, a, NOISE[offset:offset + n]) * env(n, peak, attack, decay)
    i = int(at * SR)
    buf[i:i + n] += sig[: len(buf) - i]


def tone(buf: np.ndarray, at: float, peak: float, attack: float, decay: float,
         freq: float, to: float | None = None) -> None:
    n = int((attack + decay + 0.05) * SR)
    t = np.arange(n) / SR
    if to is None:
        f = np.full(n, freq)
    else:
        span = attack + decay
        f = freq * (to / freq) ** np.minimum(t / span, 1)
    phase = 2 * np.pi * np.cumsum(f) / SR
    sig = np.sin(phase) * env(n, peak, attack, decay)
    i = int(at * SR)
    buf[i:i + n] += sig[: len(buf) - i]


# Each cue is normalised to its own peak (dBFS), so the taps and the chew carry
# over the music bed at volume 1 in the composition.
PEAK_DBFS = {"stamp": -1.5, "tap": -4.5, "chew": -4.0, "tick": -5.0, "nib": -5.0, "flutter": -6.0, "page": -6.0}


def write_wav(name: str, buf: np.ndarray, gain: float) -> None:
    del gain  # kept for the shape of the calls below; the level is PEAK_DBFS
    pcm = np.clip(buf / np.abs(buf).max() * 10 ** (PEAK_DBFS[name] / 20), -1, 1)
    data = (pcm * 32767).astype("<i2")
    with wave.open(str(ASSETS / "sfx" / f"{name}.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


def sfx() -> None:
    def blank(seconds: float) -> np.ndarray:
        return np.zeros(int(seconds * SR))

    # Stamp: the game's thud, plus the dry slap of rubber on paper. No tail.
    b = blank(0.4)
    tone(b, 0.0, 0.22, 0.003, 0.16, 120, 55)
    noise(b, 0.0, 0.10, 0.002, 0.06, "lowpass", 700, 0.7, 0.08)
    noise(b, 0.0, 0.07, 0.001, 0.035, "bandpass", 1400, 0.9, 0.05, 4000)
    write_wav("stamp", b, 1.9)

    # Tap: the game's stem snap, softer and shorter: a fingertip on paper.
    b = blank(0.2)
    noise(b, 0.0, 0.22, 0.002, 0.04, "bandpass", 2200, 1.2, 0.07)
    noise(b, 0.008, 0.08, 0.002, 0.05, "lowpass", 800, 0.7, 0.08, 9000)
    write_wav("tap", b, 1.0)

    # Chew: three of the game's soft chews, a little apart, then nothing.
    b = blank(1.6)
    for k, at in enumerate((0.0, 0.55, 1.1)):
        noise(b, at, 0.12, 0.02, 0.14, "lowpass", 520, 1.1, 0.2, 3000 * k)
        noise(b, at + 0.04, 0.05, 0.01, 0.08, "bandpass", 1500, 2, 0.12, 20000 + 3000 * k)
    write_wav("chew", b, 5.0)

    # Tick: the game's pencil scratch (one stroke), with a small dry pluck
    # for the points (the game's bell, cut short so it leaves no ring).
    b = blank(0.45)
    noise(b, 0.0, 0.06, 0.008, 0.07, "highpass", 3800, 0.9, 0.1)
    for ratio, peak, decay in ((1, 0.06, 0.22), (2.76, 0.02, 0.12)):
        tone(b, 0.07, peak, 0.004, decay, 1320 * ratio)
    write_wav("tick", b, 2.2)

    # Nib: the game's two-stroke pencil scratch, for signing.
    b = blank(0.3)
    noise(b, 0.0, 0.05, 0.01, 0.09, "highpass", 3800, 0.9, 0.12)
    noise(b, 0.09, 0.035, 0.01, 0.07, "highpass", 4200, 0.9, 0.1, 7000)
    write_wav("nib", b, 2.2)

    # Flutter: the slip tipping in, a few quick soft paper flaps.
    b = blank(0.5)
    for k, at in enumerate((0.0, 0.07, 0.15, 0.24)):
        noise(b, at, 0.05 - 0.008 * k, 0.01, 0.06, "bandpass", 1100 + 150 * k, 0.8, 0.09, 5000 * k)
    write_wav("flutter", b, 5.0)

    # Page turn: one longer airy sweep of paper.
    b = blank(0.6)
    noise(b, 0.0, 0.05, 0.12, 0.3, "bandpass", 1800, 0.6, 0.45, 12000)
    noise(b, 0.25, 0.03, 0.01, 0.08, "lowpass", 900, 0.7, 0.1, 30000)
    write_wav("page", b, 3.5)


def main() -> None:
    import sys
    for sub in ("fonts", "footage", "music", "stills", "sfx"):
        (ASSETS / sub).mkdir(parents=True, exist_ok=True)
    # `hf2-assets.py sfx` or `hf2-assets.py clip b-guide` redoes just that part
    if sys.argv[1:2] == ["sfx"]:
        sfx()
        return
    if sys.argv[1:2] == ["clip"]:
        for name in sys.argv[2:]:
            encode_clip(name)
        return
    for f in ("fell-regular.woff2", "fell-italic.woff2", "fell-sc.woff2",
              "OFL-IM-Fell-English.txt"):
        shutil.copy2(ROOT / "public" / "fonts" / f, ASSETS / "fonts" / f)
    shutil.copy2(ROOT / "video" / "music" / "parlour-a.mp3", ASSETS / "music" / "parlour-a.mp3")
    for name in CLIPS:
        encode_clip(name)
    stills()
    paper()
    sfx()
    print("assets written to", ASSETS)


if __name__ == "__main__":
    main()
