#!/usr/bin/env python3
"""Write the HyperFrames project of the second demo film, video/hf2/, from the
beat sheet in video/SCRIPT.md.

    python3 tools/video/hf2-assets.py   # once: fonts, clips, stills, paper, sounds
    python3 tools/video/hf2-build.py    # index.html, compositions/*.html, voice.json

Every number in the film lives in the tables below, in the script's own terms:
clip times (C) and boxes in CSS px of the 390x844 page (390x512 for the card),
zoom Z relative to the whole phone fitted to the frame height (1.28 output px
per CSS px at Z 1). The camera of each shot is five CSS variables on its
`.shot` element (--cx, --cy: the point of the source shown at the window's
centre, in source px; --k: output px per source px; --ww, --wh: the window's
size in output px), so a move is one GSAP tween of those variables, eased
power2.inOut over 0.45 s, and the window, its double ink rule, the tap rings
and the pencil marks all follow from them.

If video/hf2/assets/voice.wav exists, the build adds it as the audio track
"voice" and ducks the music about 9 dB under each voiceover segment; without
it the film renders with music and sounds only. voice.json holds the
voiceover text at its film times, for generating that file.

Re-running this script overwrites the generated files; change the tables here,
not the HTML.
"""

import json
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HF = ROOT / "video" / "hf2"

FILM = 0.0         # set from the scene durations below
PH = 1.28          # output px per CSS px with the phone fitted to 1080 px (Z 1)
PAD_X = 6          # CSS px of page shown left and right of each box, so its own rules are not cut
PAD_Y = 2          # and above and below it (more would show slivers of the lines next to it)
FULL_Z = 0.72      # the whole page, with room for the frame and the caption below
WY = 462           # the window's centre line; the caption sits below it
MOVE = 0.45
CAP_MAX_TOP = 890  # caption top never lower than this (bottom stays inside 80% title-safe)
INK = "#2b2017"
GAME_PAPER = "#f0e8d5"

PHONE_SRC = (1170, 2532)
CARD_SRC = (1170, 1536)

# ------------------------------------------------------------------ camera


def phone_cam(x, y, w, h, z, src=PHONE_SRC):
    """A box of the page at zoom z, with PAD_X and PAD_Y CSS px of the page around it."""
    s = PH * z
    return {
        "cx": round((x + w / 2) * 3, 2),
        "cy": round((y + h / 2) * 3, 2),
        "k": round(s / 3, 5),
        "ww": round((w + 2 * PAD_X) * s, 1),
        "wh": round((h + 2 * PAD_Y) * s, 1),
    }


def full_phone():
    s = PH * FULL_Z
    return {"cx": 585, "cy": 1266, "k": round(s / 3, 5), "ww": round(390 * s, 1), "wh": round(844 * s, 1)}


def full_card(z):
    s = PH * z
    return {"cx": 585, "cy": 768, "k": round(s / 3, 5), "ww": round(390 * s, 1), "wh": round(512 * s, 1)}


def still_cam(x, y, w, h, scale):
    """A crop of a still in its own pixels, at a plain scale."""
    return {"cx": x + w / 2, "cy": y + h / 2, "k": scale, "ww": round(w * scale, 1), "wh": round(h * scale, 1)}


# ------------------------------------------------------------------ pencil marks


def wobble_line(x0, y0, x1, y1, seed):
    """A graphite underline in source px: a slightly uneven hand-drawn stroke."""
    rng = random.Random(seed)
    n = max(8, int(abs(x1 - x0) / 18))
    ph1, ph2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    pts = []
    for i in range(n + 1):
        t = i / n
        x = x0 + (x1 - x0) * t
        y = y0 + (y1 - y0) * t + 2.2 * math.sin(ph1 + t * 5.1) + 1.1 * math.sin(ph2 + t * 13.7)
        pts.append((x, y))
    # a small lift at the end, as a pencil leaves the paper
    ex, ey = pts[-1]
    pts.append((ex + 9, ey - 5))
    return "M" + " L".join(f"{px:.1f} {py:.1f}" for px, py in pts)


def wobble_ellipse(cx, cy, rx, ry, seed):
    """A graphite ring in source px that overshoots its start, like a quick hand."""
    rng = random.Random(seed)
    a0 = rng.uniform(2.2, 2.8)
    sweep = 2 * math.pi + 0.55
    n = 64
    ph = rng.uniform(0, 6.28)
    pts = []
    for i in range(n + 1):
        t = i / n
        a = a0 + sweep * t
        grow = 1 + 0.07 * t + 0.03 * math.sin(ph + t * 9)
        pts.append((cx + rx * grow * math.cos(a), cy + ry * grow * math.sin(a) - 4 * t))
    return "M" + " L".join(f"{px:.1f} {py:.1f}" for px, py in pts)


def underline(x0, x1, y, seed, y1=None):
    return ("line", wobble_line(x0 * 3, y * 3, x1 * 3, (y if y1 is None else y1) * 3, seed), abs(x1 - x0))


def ring(cx, cy, rx, ry, seed):
    return ("ring", wobble_ellipse(cx * 3, cy * 3, rx * 3, ry * 3, seed), 2 * math.pi * max(rx, ry))


# ------------------------------------------------------------------ the film
#
# Each scene is one sub-composition; scenes follow each other, so a scene's
# film start is the sum of the durations before it. `shots` are the takes
# inside a scene; `start` and `dur` are scene-local seconds.
#
# For a footage shot every time inside it (camera keys, rings, pencil notes,
# sounds) is a clip time C in seconds, as timing.json gives it; for a still
# it is shot-local. Camera keys: (t, camera) opens the shot or starts a 0.45 s
# move at t; (t, camera, "cut") jumps to that framing at t (used when the
# framing changes by more than a screen, so nothing whips past). `push` tweens
# only the zoom across the shot with the window held; `drift` pans the camera
# centre by that many CSS px across the shot. Rings: (t, x, y) with x, y in
# CSS px from timing.json. Pencil notes: (t_draw, t_clear, [marks]);
# underlines share one 0.4 s stroke, a ring takes 0.4 s. Sounds: (name, t, volume).

STAGE_DIED = (12, 43.8, 366, 222)     # the stage frame down to its own double rule (y 264); the Log
                                      # (y 281) and the erratum's heading (y 281) stay out of frame
STAGE_LIVED = (12, 43.8, 366, 239.7)  # the lived stage, whose caption runs to two lines (rule at y 283)
BAR = (12, 783, 366, 56)              # the bottom bar of buttons, where every tap lands


def cam(box, z, src=PHONE_SRC):
    return phone_cam(*box, z, src)


PLATE_CAM = phone_cam(12, 52.8, 366, 185, 2.1)
PLATE_DRIFT = 8
PLATE_END = dict(PLATE_CAM, cx=round(PLATE_CAM["cx"] + PLATE_DRIFT * 3 / 2, 2))

SCENES = [
    {
        "id": "open", "dur": 1.70,
        "title": "Probably Edible",
        "shots": [
            {"src": "footage/a-died.mp4", "media": 7.00, "start": 0, "dur": 1.70, "wy": 604,
             "keys": [(7.00, cam(STAGE_DIED, 2.0))],
             "push": cam(STAGE_DIED, 2.1)["k"],
             "sfx": [("stamp", 8.23, 1.0)]},          # the cross is full black at C8.23
        ],
    },
    {
        "id": "feed", "dur": 1.80,
        "shots": [
            {"still": "stills/feed-full.png", "size": (2688, 1387), "start": 0, "dur": 1.80,
             "keys": [(0, still_cam(615, 396, 715, 545, 1.42))], "push": 1.47},
        ],
    },
    {
        "id": "card", "dur": 2.20,
        "shots": [
            {"src": "footage/card.mp4", "size": CARD_SRC, "media": 1.50, "start": 0, "dur": 2.20,
             "keys": [(1.50, full_card(1.2)), (2.50, phone_cam(24, 264, 342, 142, 2.0, CARD_SRC))],
             "rings": [(3.52, 195, 381)],
             "sfx": [("tap", 3.52, 1.0)]},
        ],
    },
    {
        "id": "plate", "dur": 2.20,
        "shots": [
            {"src": "footage/a-plate.mp4", "media": 0.30, "start": 0, "dur": 2.20,
             "keys": [(0.30, PLATE_CAM)], "drift": PLATE_DRIFT},
        ],
    },
    {
        # opens on the plate's last framing, so the cut from a-plate reads as one shot
        "id": "lived", "dur": 8.85,
        "shots": [
            {"src": "footage/a-lived.mp4", "media": 0.25, "start": 0, "dur": 8.85,
             "keys": [
                 (0.25, PLATE_END),
                 (1.40, cam((12, 243.5, 366, 182.9), 2.1)),        # the tag and its tallies
                 (4.45, cam(BAR, 2.1), "cut"),                     # Call it / Stop here / Eat it
                 (5.55, cam(STAGE_LIVED, 2.0), "cut"),             # chewing from C5.26
             ],
             "rings": [(0.71, 195, 131), (4.98, 290, 811)],
             "pencil": [(2.25, 4.45, [underline(203, 321, 421, 11)])],     # P1: dark gills
             "sfx": [("tap", 0.71, 1.0), ("tap", 4.98, 1.0), ("chew", 5.30, 1.0), ("tick", 7.55, 1.0)]},
        ],
    },
    {
        "id": "died", "dur": 12.40,
        "shots": [
            {"src": "footage/a-died.mp4", "media": 0.00, "start": 0, "dur": 12.40,
             "keys": [
                 (0.00, cam(BAR, 2.1)),                            # Stop here / 2 bites left / Eat another
                 (0.95, cam((20, 52.8, 350, 156.9), 2.1), "cut"),  # back at the plate
                 (2.10, cam((12, 243.5, 366, 182.9), 2.1)),        # Fig. 4's tag
                 (5.10, cam(BAR, 2.1), "cut"),
                 (6.10, cam(STAGE_DIED, 2.0), "cut"),              # chewing from C5.97
                 (9.30, cam((12, 262, 366, 246), 2.0)),            # erratum and Log tally, the slip settles at C9.74
             ],
             "rings": [(0.61, 287, 811), (1.63, 265, 131), (5.70, 307, 811)],
             "pencil": [
                 # P2: "three eaten, three dead" under stout stem, and the five dots that pay five
                 (2.65, 5.10, [underline(203, 323, 374.5, 21), ring(95.5, 273.4, 86, 13, 22)]),
                 # P3: "Your death ruled out two theories." and the 2 of "6 4 2 theories left"
                 (9.95, 12.35, [underline(177, 304, 427.5, 31, 425.5), underline(97, 175, 446.5, 32, 445.5),
                                ring(303, 496, 12.5, 13, 33)]),
             ],
             "sfx": [("tap", 0.61, 1.0), ("tap", 1.63, 1.0), ("tap", 5.70, 1.0), ("chew", 6.00, 1.0),
                     ("stamp", 8.23, 1.0), ("flutter", 8.44, 1.0)]},
        ],
    },
    {
        "id": "call", "dur": 9.35,
        "shots": [
            {"src": "footage/a-call.mp4", "media": 0.10, "start": 0, "dur": 2.65,
             "keys": [(0.10, cam(BAR, 2.1)),                       # Call it anyway / See your day
                      (1.05, cam((12, 43.8, 366, 161), 2.1), "cut")],   # the form, open at C1.01
             "rings": [(0.71, 89, 811)],
             "sfx": [("tap", 0.71, 1.0)]},
            # the second blank's word chips: the call is built by tapping words
            {"src": "footage/a-call.mp4", "media": 5.55, "start": 2.45, "dur": 1.80, "dissolve": 0.20,
             "keys": [(5.55, cam((12, 573, 366, 199), 2.0))],
             "rings": [(6.34, 104, 750)],
             "sfx": [("tap", 6.34, 1.0)]},
            {"src": "footage/a-call.mp4", "media": 7.35, "start": 4.05, "dur": 2.25, "dissolve": 0.20,
             "keys": [(7.35, cam((12, 111.6, 366, 170), 2.1))],
             "pencil": [(8.00, 9.55, [underline(197, 367, 237, 41), underline(15, 105, 256, 42)])]},  # P4
            {"src": "footage/a-call.mp4", "media": 9.40, "start": 6.30, "dur": 3.05,
             "keys": [(9.40, cam(BAR, 2.1)),                       # Not yet / Sign and call it
                      (10.32, cam((12, 278.7, 366, 119), 2.2), "cut")],  # the account is drawn by C10.35
             "rings": [(10.01, 280, 811)],
             # P6: the struck-out 1 of "Points today 1 8": the bite points are gone, the 8 is the call
             "pencil": [(10.95, 12.40, [ring(349, 379, 9, 11.5, 61)])],
             "sfx": [("nib", 10.01, 1.0), ("tick", 10.34, 1.0)]},
        ],
    },
    {
        "id": "forager", "dur": 5.95,
        "shots": [
            {"src": "footage/b-crack.mp4", "media": 1.85, "start": 0, "dur": 1.40,
             "keys": [(1.85, cam((12, 52.8, 366, 185), 2.1))],     # the plate, the coach hint below stays out
             "rings": [(2.13, 125, 131)],
             "sfx": [("tap", 2.13, 1.0)]},
            # the verdict and its words: "Your tasting ruled out one theory. That tasting cracked the flush."
            {"src": "footage/b-crack.mp4", "media": 7.72, "start": 1.40, "dur": 2.60,
             "keys": [(7.72, cam((12, 43.8, 366, 312), 1.9))],
             "sfx": [("tick", 7.85, 1.0), ("page", 8.60, 1.0)]},
            # whose bite it was: "u/mossgate_pip, in account with the Patch ... Your tasting cracked the flush"
            {"src": "footage/b-guide.mp4", "media": 1.15, "start": 4.00, "dur": 1.95,
             "keys": [(1.15, cam((12, 167, 366, 130), 2.1))]},
        ],
    },
    {
        "id": "cracked", "dur": 5.85,
        "shots": [
            {"src": "footage/cracked.mp4", "media": 1.60, "start": 0, "dur": 1.85,
             "keys": [(1.60, cam((12, 64.3, 366, 121.7), 2.2))]},
            # a hard cut to the honours: the pan between them would smear Fig. A and B past
            {"src": "footage/cracked.mp4", "media": 3.45, "start": 1.85, "dur": 2.00,
             "keys": [(3.45, cam((12, 548.4, 366, 117), 2.2))],
             "pencil": [(3.85, 5.40, [underline(112, 363, 632, 51), underline(112, 172, 652, 52)])]},  # P5
            # starts at C6.30: the Field Guide replaces the cracked page at C6.25
            {"src": "footage/cracked.mp4", "media": 6.30, "start": 3.85, "dur": 2.00,
             "keys": [(6.30, cam((12, 43, 366, 144), 2.1))]},
        ],
    },
    {
        "id": "after", "dur": 2.00,
        "shots": [
            {"src": "footage/card-after.mp4", "size": CARD_SRC, "media": 1.20, "start": 0, "dur": 2.00,
             "keys": [(1.20, phone_cam(24, 264, 342, 86, 2.1, CARD_SRC))]},
        ],
    },
    {
        "id": "share", "dur": 2.40,
        "shots": [
            {"src": "footage/a-end.mp4", "media": 0.30, "start": 0, "dur": 2.40,
             "keys": [(0.30, phone_cam(12, 460, 366, 86, 2.1))]},
        ],
    },
    {
        "id": "thread", "dur": 2.30,
        "shots": [
            # the stickied comment and the one real reply, header to reply text
            {"still": "stills/thread-full.png", "size": (2667, 1365), "start": 0, "dur": 2.30,
             "keys": [(0, still_cam(597, 826, 440, 150, 2.25))]},
        ],
    },
    {"id": "end", "dur": 2.20, "endcard": True, "shots": []},
]

_t = 0.0
for _sc in SCENES:
    _sc["start"] = round(_t, 3)
    _t += _sc["dur"]
FILM = round(_t, 2)
SC = {sc["id"]: sc for sc in SCENES}

# Footage shots give their times in clip seconds; turn them into shot-local seconds.
for _sc in SCENES:
    for _sh in _sc["shots"]:
        off = _sh.get("media", 0.0) if "src" in _sh else 0.0
        _sh["keys"] = [(round(k[0] - off, 3),) + tuple(k[1:]) for k in _sh["keys"]]
        _sh["rings"] = [(round(t - off, 3), x, y) for t, x, y in _sh.get("rings", [])]
        _sh["pencil"] = [(round(a - off, 3), round(b - off, 3), m) for a, b, m in _sh.get("pencil", [])]
        _sh["sfx"] = [(n, round(t - off, 3), v) for n, t, v in _sh.get("sfx", [])]


def at(scene, t, shot=1):
    """Film time of clip time t in a scene's shot (shot-local t for a still or the end card)."""
    sc = SC[scene]
    if not sc["shots"]:
        return round(sc["start"] + t, 3)
    sh = sc["shots"][shot - 1]
    off = sh.get("media", 0.0) if "src" in sh else 0.0
    return round(sc["start"] + sh["start"] + t - off, 3)


def end(scene):
    return round(SC[scene]["start"] + SC[scene]["dur"], 3)


# Captions: (text, fade in at, its slot ends at). One at a time, each up for at
# least 1.5 s. There is no voice yet, so the captions carry the whole story.
CAPTIONS = [
    ("Every day, a subreddit tries not to get poisoned.", at("feed", 0.15), end("feed")),
    ("Theories left: the rules it could still be.", at("card", 2.10), end("card")),
    ("Five mushrooms. One hidden rule.", at("plate", 0.50), at("lived", 1.40)),
    ("Its tag: what happened to others like it.", at("lived", 1.45), at("lived", 4.45)),
    ("Looks safe. It pays just one point.", at("lived", 4.55), at("lived", 7.50)),
    ("Lived. One point banked.", at("lived", 7.55), end("lived")),
    ("Two bites left. Stop, or eat another?", at("died", 0.15), at("died", 2.55)),
    ("Stout stem: three for three dead. It pays five.", at("died", 2.60), at("died", 5.15)),
    ("u/thistledown eats it anyway.", at("died", 5.25), at("died", 8.25)),
    ("Dead. Bite points gone.", at("died", 8.30), at("died", 9.95)),
    ("A death crosses off possible rules. 4 left, now 2.", at("died", 10.00), end("died")),
    ("The dead still get one guess at the rule.", at("call", 0.30), at("call", 5.55, 2)),
    ("The rule is built from trait words.", at("call", 5.58, 2), at("call", 7.35, 3)),
    ("Name the rule. Earlier pays more.", at("call", 7.45, 3), at("call", 9.40, 4)),
    ("Right. The call pays eight, the bites nothing.", at("call", 10.45, 4), end("call")),
    ("Later, another forager tries one.", at("forager", 1.95), at("forager", 8.05, 2)),
    ("It lives. Only one possible rule is left.", at("forager", 8.10, 2), at("forager", 1.15, 3)),
    ("u/mossgate_pip’s bite cracked the round.", at("forager", 1.25, 3), end("forager")),
    ("The rule, printed for everyone.", at("cracked", 1.75), at("cracked", 3.45, 2)),
    ("Honours: the most useful death, the boldest call.", at("cracked", 3.55, 2), at("cracked", 6.30, 3)),
    ("Into the subreddit’s Field Guide.", at("cracked", 6.40, 3), end("cracked")),
    ("A harder round sprouts. Tomorrow, a new rule.", at("after", 1.35), end("after")),
    ("Share your day and streak, if you like.", at("share", 0.45), end("share")),
    ("Results and theories go under the pinned comment.", at("thread", 0.15), end("thread")),
]

# The voiceover, for whoever records it: each line at its film time. The build
# adds assets/voice.wav (if present) and ducks the music under these segments.
VOICE = [
    (0.10, 0.95, "Probably Edible."),
    (at("feed", 0.05), at("card", 2.90), "Every day, a whole subreddit tries not to get poisoned."),
    (at("plate", 0.45), at("lived", 1.20), "Five invented mushrooms. A hidden rule makes some deadly."),
    (at("lived", 1.50), at("lived", 4.50), "Its tag shows how others like it fared. Mostly fine."),
    (at("lived", 5.40), at("lived", 6.90), "It pays just one point."),
    (at("lived", 7.65), at("lived", 8.15), "Lived."),
    (at("died", 0.10), at("died", 1.60), "Then, a greedier second bite."),
    (at("died", 2.60), at("died", 5.40), "Stout stems: three tried, three dead. It pays five."),
    (at("died", 8.90), at("died", 12.30), "Dead, points and all. But it rules out two possible rules."),
    (at("call", 0.30), at("call", 2.40), "The dead may still make one call."),
    (at("call", 5.65, 2), at("call", 7.05, 2), "Built word by word."),
    (at("call", 7.45, 3), at("call", 9.20, 3), "Thistledown names one of the two."),
    (at("call", 10.50, 4), at("call", 12.00, 4), "Right. Eight points."),
    (at("forager", 1.95), at("forager", 3.25), "Later, another forager tries one."),
    (at("forager", 7.95, 2), at("forager", 8.45, 2), "Lives."),
    (at("forager", 8.75, 2), at("forager", 3.10, 3), "That leaves one rule. The round is cracked."),
    (at("cracked", 1.75), at("cracked", 3.35), "Its rule is printed."),
    (at("cracked", 3.65, 2), at("cracked", 5.25, 2), "Thistledown called it."),
    (at("cracked", 6.40, 3), at("cracked", 8.20, 3), "Into the subreddit’s own Field Guide."),
    (at("after", 1.30), at("after", 3.10), "A harder round sprouts at once."),
    (at("share", 0.45), at("share", 2.60), "Share your day under the pinned comment."),
    (at("thread", 0.10), at("thread", 1.90), "Theories go there too."),
    (at("end", 0.25), at("end", 2.00), "Please do not eat real mushrooms."),
]

# Sound cues: (file, film time, volume), from each shot's own list.
SFX = sorted(
    [(n, round(sc["start"] + sh["start"] + t, 3), v)
     for sc in SCENES for sh in sc["shots"] for n, t, v in sh.get("sfx", [])],
    key=lambda c: c[1])
SFX_LEN = {"stamp": 0.4, "tap": 0.2, "chew": 1.6, "tick": 0.45, "nib": 0.3, "flutter": 0.5, "page": 0.6}

MUSIC_LAST_CHORD = 57.87                              # in the file
MUSIC_OFFSET = round(MUSIC_LAST_CHORD - (SC["end"]["start"] + 0.30), 2)   # lands just after the end card opens
MUSIC_LEVEL = 0.9
DUCK = 10 ** (-9 / 20)
EAT2 = at("died", 5.70)       # the second Eat it: the music drops 6 dB for the chew
STAMP2 = at("died", 8.23)     # and sits lowest for the stamp
FADE_OUT = round(FILM - 1.2, 2)


# ------------------------------------------------------------------ helpers


def r(v, n=3):
    return float(f"{v:.{n}f}")


def cam_style(c, wy):
    return (f"--cx:{c['cx']};--cy:{c['cy']};--k:{c['k']};--ww:{c['ww']};--wh:{c['wh']};--wy:{wy}")


def cam_js(c):
    return "{" + ", ".join(f'"--{key}": {c[key]}' for key in ("cx", "cy", "k", "ww", "wh")) + "}"


def window_bottom(shot, t):
    """Lowest edge of a shot's window (frame included) at scene time t; moves count both ends."""
    wy = shot.get("wy", WY)
    keys = shot["keys"]
    hs = []
    for i, key in enumerate(keys):
        kt, c = key[0], key[1]
        nxt = keys[i + 1] if i + 1 < len(keys) else None
        until = 1e9 if nxt is None else nxt[0] + (0 if len(nxt) > 2 else MOVE)
        if kt <= t < until:
            hs.append(c["wh"])
    if not hs:
        hs = [keys[0][1]["wh"]]
    return wy + max(hs) / 2 + 14


FONT_FACES = """
      @font-face { font-family: 'Fell'; src: url('assets/fonts/fell-regular.woff2') format('woff2'); font-style: normal; font-weight: 400; }
      @font-face { font-family: 'Fell'; src: url('assets/fonts/fell-italic.woff2') format('woff2'); font-style: italic; font-weight: 400; }
      @font-face { font-family: 'Fell SC'; src: url('assets/fonts/fell-sc.woff2') format('woff2'); }"""

SHOT_CSS = f"""
      #root {{ position: absolute; inset: 0; color: {INK}; font-family: 'Fell', Georgia, serif;
        font-synthesis: none; -webkit-font-smoothing: antialiased; }}
      /* the game's plate mark around every crop: 3px rule, 3px gap, 1px rule, on the game's paper */
      .shot {{ position: absolute; inset: 0; }}
      .frame {{ position: absolute; left: calc(960px - var(--ww) * 0.5px - 14px);
        top: calc(var(--wy) * 1px - var(--wh) * 0.5px - 14px);
        width: calc(var(--ww) * 1px + 28px); height: calc(var(--wh) * 1px + 28px);
        border: 3px solid {INK}; background: {GAME_PAPER}; }}
      .frame::after {{ content: ''; position: absolute; inset: 3px; border: 1px solid {INK}; }}
      .win {{ position: absolute; left: calc(960px - var(--ww) * 0.5px);
        top: calc(var(--wy) * 1px - var(--wh) * 0.5px);
        width: calc(var(--ww) * 1px); height: calc(var(--wh) * 1px);
        overflow: hidden; background: {GAME_PAPER}; }}
      /* the source at its own pixel size, scaled by --k about the point --cx, --cy */
      .cam {{ position: absolute; left: 0; top: 0; transform-origin: 0 0;
        transform: translate(calc(var(--ww) * 0.5px - var(--cx) * var(--k) * 1px),
                             calc(var(--wh) * 0.5px - var(--cy) * var(--k) * 1px)) scale(var(--k)); }}
      .cam video, .cam img {{ position: absolute; left: 0; top: 0; display: block; }}
      .cam svg {{ position: absolute; left: 0; top: 0; overflow: visible; }}
      .cam path {{ fill: none; stroke: #555; stroke-linecap: round; stroke-linejoin: round; }}
      /* a tap: a small ink ring where the finger landed */
      .tap {{ position: absolute; width: 64px; height: 64px; margin: -32px 0 0 -32px;
        left: calc(var(--ww) * 0.5px + (var(--rx) - var(--cx)) * var(--k) * 1px);
        top: calc(var(--wh) * 0.5px + (var(--ry) - var(--cy)) * var(--k) * 1px);
        border: 3px solid {INK}; border-radius: 50%; opacity: 0; }}"""


def scene_html(sc):
    sid = sc["id"]
    css = SHOT_CSS
    body = []
    js = []

    if sc.get("title"):
        css += """
      .title { position: absolute; left: 0; right: 0; top: 92px; text-align: center; margin: 0;
        font-weight: 400; font-size: 118px; line-height: 1; letter-spacing: 0; }"""

    for n, shot in enumerate(sc["shots"], start=1):
        shid = f"{sid}-s{n}"
        wy = shot.get("wy", WY)
        first = shot["keys"][0][1]
        hidden = shot["start"] > 0
        style = cam_style(first, wy) + (";opacity:0" if hidden else "")
        sw, sh = shot.get("size", PHONE_SRC)
        if "still" in shot:
            media = (f'<img id="{shid}-img" src="assets/{shot["still"]}" width="{sw}" height="{sh}" alt="" />')
        else:
            media = (f'<video id="{shid}-v" class="clip" src="assets/{shot["src"]}" width="{sw}" height="{sh}" '
                     f'data-start="{r(shot["start"])}" data-duration="{r(shot["dur"])}" '
                     f'data-media-start="{r(shot["media"])}" data-hf-media-start-basis="local" data-track-index="{n}" muted playsinline></video>')
        marks = []
        for pn, (t0, t1, items) in enumerate(shot.get("pencil", []), start=1):
            # the stroke is 2.2 output px at the zoom the note is drawn at
            k = next(key[1]["k"] for key in reversed(shot["keys"]) if key[0] <= t0 + 1e-6)
            sw_src = round(2.2 / k, 2)
            gid = f"{shid}-p{pn}"
            paths = []
            # underlines share one 0.4 s stroke, split by length; a ring then takes its own 0.4 s
            line_total = sum(it[2] for it in items if it[0] == "line")
            at = shot["start"] + t0
            for mn, (kind, d, length) in enumerate(items, start=1):
                pid = f"{gid}-{mn}"
                paths.append(f'<path id="{pid}" d="{d}" pathLength="1" stroke-dasharray="1" '
                             f'stroke-dashoffset="1" stroke-width="{sw_src}" />')
                if kind == "line":
                    dur = max(0.12, 0.4 * length / line_total)
                    gap = 0.04
                else:
                    at += 0.12
                    dur, gap = 0.4, 0.0
                js.append(f'tl.fromTo("#{pid}", {{ strokeDashoffset: 1 }}, {{ strokeDashoffset: 0, duration: {r(dur)}, ease: "power1.inOut" }}, {r(at)});')
                at += dur + gap
            marks.append(f'<g id="{gid}">' + "".join(paths) + "</g>")
            js.append(f'tl.to("#{gid}", {{ opacity: 0, duration: 0.15, ease: "power1.in" }}, {r(shot["start"] + t1 - 0.15)});')
        svg = ""
        if marks:
            svg = (f'<svg id="{shid}-pencil" width="{sw}" height="{sh}" viewBox="0 0 {sw} {sh}" aria-hidden="true">'
                   + "".join(marks) + "</svg>")
        taps = []
        for tn, (t, x, y) in enumerate(shot.get("rings", []), start=1):
            tid = f"{shid}-tap{tn}"
            taps.append(f'<div id="{tid}" class="tap" style="--rx:{x * 3};--ry:{y * 3}"></div>')
            at = shot["start"] + t
            js.append(f'tl.fromTo("#{tid}", {{ opacity: 0, scale: 0.55 }}, {{ opacity: 0.9, scale: 1, duration: 0.12, ease: "power2.out" }}, {r(at)});')
            js.append(f'tl.to("#{tid}", {{ opacity: 0, scale: 1.12, duration: 0.23, ease: "power1.in" }}, {r(at + 0.12)});')

        body.append(
            f'<div id="{shid}" class="shot" style="{style}">\n'
            f'          <div id="{shid}-frame" class="frame"></div>\n'
            f'          <div id="{shid}-win" class="win" data-layout-allow-overflow>\n'
            f'            <div id="{shid}-cam" class="cam" style="width:{sw}px;height:{sh}px">\n'
            f'              {media}\n'
            + (f'              {svg}\n' if svg else "")
            + "            </div>\n"
            + "".join(f"            {t}\n" for t in taps)
            + "          </div>\n        </div>"
        )

        # visibility of the shot's frame and window
        s0, s1 = shot["start"], shot["start"] + shot["dur"]
        if hidden:
            if shot.get("dissolve"):
                js.append(f'tl.fromTo("#{shid}", {{ opacity: 0 }}, {{ opacity: 1, duration: {shot["dissolve"]}, ease: "none" }}, {r(s0)});')
            else:
                js.append(f'tl.set("#{shid}", {{ opacity: 1 }}, {r(s0)});')
        if s1 < sc["dur"] - 1e-6:
            js.append(f'tl.set("#{shid}", {{ opacity: 0 }}, {r(s1)});')

        # camera
        keys = shot["keys"]
        for i in range(1, len(keys)):
            t, c = keys[i][0], keys[i][1]
            prev = keys[i - 1][1]
            if len(keys[i]) > 2:   # a cut: the new framing from this frame on
                js.append(f'tl.set("#{shid}", {cam_js(c)}, {r(s0 + t)});')
            else:
                js.append(f'tl.fromTo("#{shid}", {cam_js(prev)}, {{ ...{cam_js(c)}, duration: {MOVE}, ease: "power2.inOut", immediateRender: false }}, {r(s0 + t)});')
        if "push" in shot:
            js.append(f'tl.fromTo("#{shid}", {{ "--k": {first["k"]} }}, {{ "--k": {shot["push"]}, duration: {r(shot["dur"])}, ease: "sine.inOut" }}, {r(s0)});')
        if "drift" in shot:
            d = shot["drift"] * 3 / 2
            js.append(f'tl.fromTo("#{shid}", {{ "--cx": {r(first["cx"] - d, 2)} }}, {{ "--cx": {r(first["cx"] + d, 2)}, duration: {r(shot["dur"])}, ease: "sine.inOut" }}, {r(s0)});')

    if sc.get("title"):
        body.insert(0, f'<h1 id="{sid}-title" class="title">{sc["title"]}</h1>')
        js.insert(0, f'tl.fromTo("#{sid}-title", {{ opacity: 0 }}, {{ opacity: 1, duration: 0.35, ease: "power2.out" }}, 0.05);')

    if sc.get("endcard"):
        css += f"""
      .end {{ position: absolute; left: 0; right: 0; top: 0; bottom: 0; display: flex; flex-direction: column;
        align-items: center; justify-content: center; padding-bottom: 40px; }}
      .end-name {{ margin: 0; font-weight: 400; font-size: 150px; line-height: 1; letter-spacing: 0; }}
      .end-rule {{ width: 520px; height: 7px; border-top: 3px solid {INK}; border-bottom: 1px solid {INK}; margin: 40px 0 34px; }}
      .end-sub {{ margin: 0; font-style: italic; font-size: 68px; line-height: 1.1; }}
      .end-line {{ display: block; width: 966px; height: 198px; margin-top: 56px; }}"""
        body.append(
            f'<div id="{sid}-card" class="end">\n'
            f'          <h1 id="{sid}-name" class="end-name">Probably Edible</h1>\n'
            f'          <div id="{sid}-rule" class="end-rule"></div>\n'
            f'          <p id="{sid}-sub" class="end-sub">r/ProbablyEdible</p>\n'
            f'          <img id="{sid}-line" class="end-line" src="assets/stills/card-line.png" width="644" height="132" '
            f'alt="None of these exist. Do not eat real mushrooms because of a Reddit game." />\n'
            f'        </div>'
        )
        for el, at in (("name", 0.0), ("rule", 0.05), ("sub", 0.1), ("line", 0.35)):
            js.append(f'tl.fromTo("#{sid}-{el}", {{ opacity: 0 }}, {{ opacity: 1, duration: 0.4, ease: "power2.out" }}, {at});')

    return f"""<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
  </head>
  <body>
    <!-- generated by tools/video/hf2-build.py from video/SCRIPT.md; edit the tables there -->
    <template>
      <style>{FONT_FACES}{css}
      </style>
      <div id="root" data-composition-id="{sid}" data-width="1920" data-height="1080" data-duration="{r(sc['dur'])}">
        {chr(10).join('        ' + b if i else b for i, b in enumerate(body))}
      </div>
      <script>
        const tl = gsap.timeline({{ paused: true }});
        {(chr(10) + '        ').join(js)}
        window.__timelines["{sid}"] = tl;
      </script>
    </template>
  </body>
</html>
"""


def caption_tops():
    """Each caption sits under the lowest window edge seen while it is up."""
    tops = []
    for text, t_in, t_end in CAPTIONS:
        low = 0
        t = t_in
        while t < t_end:
            for sc in SCENES:
                if sc["start"] <= t < sc["start"] + sc["dur"]:
                    lt = t - sc["start"]
                    for shot in sc["shots"]:
                        if shot["start"] <= lt < shot["start"] + shot["dur"]:
                            low = max(low, window_bottom(shot, lt - shot["start"]))
            t += 0.05
        tops.append(min(CAP_MAX_TOP, round(low + 40)))
    return tops


def captions_html():
    tops = caption_tops()
    items, js = [], []
    for n, ((text, t_in, t_end), top) in enumerate(zip(CAPTIONS, tops), start=1):
        cid = f"cap-{n:02d}"
        start, end = t_in, t_end - 0.05
        items.append(f'<div id="{cid}" class="clip cap" style="top:{top}px" data-start="{r(start)}" '
                     f'data-duration="{r(end - start)}" data-track-index="1"><span id="{cid}-t">{text}</span></div>')
        js.append(f'tl.fromTo("#{cid}-t", {{ opacity: 0 }}, {{ opacity: 1, duration: 0.2, ease: "power1.out" }}, {r(start)});')
        js.append(f'tl.to("#{cid}-t", {{ opacity: 0, duration: 0.2, ease: "power1.in" }}, {r(end - 0.2)});')
    return f"""<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
  </head>
  <body>
    <!-- generated by tools/video/hf2-build.py from video/SCRIPT.md; edit the tables there -->
    <template>
      <style>{FONT_FACES}
      #root {{ position: absolute; inset: 0; color: {INK}; font-family: 'Fell', Georgia, serif;
        font-synthesis: none; -webkit-font-smoothing: antialiased; }}
      /* one printed caption at a time, centred under the crop, inside the title-safe box */
      .cap {{ position: absolute; left: 192px; right: 192px; text-align: center; font-size: 60px;
        line-height: 1.15; letter-spacing: 0; white-space: nowrap; }}
      .cap span {{ display: inline-block; }}
      </style>
      <div id="root" data-composition-id="captions" data-width="1920" data-height="1080" data-duration="{FILM}">
        {(chr(10) + '        ').join(items)}
      </div>
      <script>
        const tl = gsap.timeline({{ paused: true }});
        {(chr(10) + '        ').join(js)}
        window.__timelines["captions"] = tl;
      </script>
    </template>
  </body>
</html>
"""


def music_lane(with_voice):
    """Volume of the music bed over film time (clip-local, the clip starts at 0)."""
    def level(t):
        v = MUSIC_LEVEL
        v *= min(1.0, t / 0.4)                                   # fade in
        # the second Eat it: 6 dB lower for the chew, lowest for the stamp, back over 1.5 s
        a, b, c, d, e = EAT2, EAT2 + 0.3, STAMP2 - 0.29, STAMP2 - 0.04, STAMP2 + 0.76
        if a <= t < b:
            v *= 1 - 0.5 * (t - a) / 0.3
        elif b <= t < c:
            v *= 0.5
        elif c <= t < d:
            v *= 0.5 - 0.15 * (t - c) / 0.25
        elif d <= t < e:
            v *= 0.35
        elif e <= t < e + 1.5:
            v *= 0.35 + 0.65 * (t - e) / 1.5
        if with_voice:
            duck = 1.0
            for s, e, _ in VOICE:
                if s - 0.12 <= t < s:
                    duck = min(duck, 1 - (1 - DUCK) * (t - (s - 0.12)) / 0.12)
                elif s <= t < e:
                    duck = min(duck, DUCK)
                elif e <= t < e + 0.3:
                    duck = min(duck, DUCK + (1 - DUCK) * (t - e) / 0.3)
            v *= duck
        if t >= FADE_OUT:
            v *= max(0.0, 1 - (t - FADE_OUT) / (FILM - FADE_OUT))
        return v

    ts = {0.0, 0.4, EAT2, EAT2 + 0.3, STAMP2 - 0.29, STAMP2 - 0.04, STAMP2 + 0.76, STAMP2 + 2.26, FADE_OUT, FILM}
    if with_voice:
        for s, e, _ in VOICE:
            ts |= {max(0.0, s - 0.12), s, e, min(FILM, e + 0.3)}
    pts = []
    for t in sorted(ts):
        for tt in (t - 0.001, t) if t > 0 else (t,):
            pts.append({"t": r(tt), "v": r(level(tt), 4)})
    # drop exact duplicates in a row
    out = []
    for p in pts:
        if out and out[-1]["v"] == p["v"] and len(out) > 1 and out[-2]["v"] == p["v"]:
            out[-1] = p
        else:
            out.append(p)
    return {"version": 1, "lanes": [{"target": "volume", "points": out}]}


def index_html():
    with_voice = (HF / "assets" / "voice.wav").exists()
    hosts = []
    for i, sc in enumerate(SCENES):
        hosts.append(
            f'      <div id="{sc["id"]}" data-composition-id="{sc["id"]}" data-composition-src="compositions/{sc["id"]}.html"\n'
            f'        data-start="{r(sc["start"])}" data-duration="{r(sc["dur"])}" data-track-index="{1 + i % 2}"\n'
            f'        data-track-kind="graphics" data-width="1920" data-height="1080" style="z-index: {2 + i}"></div>'
        )
    hosts.append(
        f'      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html"\n'
        f'        data-start="0" data-duration="{FILM}" data-track-index="3" data-track-kind="captions"\n'
        f'        data-width="1920" data-height="1080" style="z-index: 40"></div>'
    )
    audio = [
        f"""      <audio id="music" class="clip" src="assets/music/parlour-a.mp3" data-start="0" data-duration="{FILM}"
        data-media-start="{MUSIC_OFFSET}" data-track-index="5"
        data-automation='{json.dumps(music_lane(with_voice), separators=(",", ":"))}'></audio>"""
    ]
    if with_voice:
        audio.append(f'      <audio id="voice" class="clip" src="assets/voice.wav" data-start="0" data-track-index="6"></audio>')
    lanes_end = {}
    counts = {}
    for name, t, vol in SFX:
        counts[name] = counts.get(name, 0) + 1
        ln = SFX_LEN[name]
        track = 7
        while lanes_end.get(track, -1) > t:
            track += 1
        lanes_end[track] = t + ln
        audio.append(f'      <audio id="sfx-{name}-{counts[name]}" class="clip" src="assets/sfx/{name}.wav" '
                     f'data-start="{r(t)}" data-duration="{ln}" data-volume="{vol}" data-track-index="{track}"></audio>')
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <title>Probably Edible: demo film, second cut</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: {GAME_PAPER}; }}
      #root {{ position: relative; width: 100%; height: 100%; background: {GAME_PAPER}; }}
      #paper {{ position: absolute; inset: 0; width: 1920px; height: 1080px; z-index: 0; }}
    </style>
  </head>
  <body>
    <!--
      Probably Edible, demo film, second cut. 1920x1080, 30 fps, {FILM} s.
      Generated by tools/video/hf2-build.py from the beat sheet in video/SCRIPT.md (edit the tables there).
      One continuous story (u/thistledown on day 7, then u/mossgate_pip) from video/footage2/, each beat
      shown as a big crop of the real phone page inside the game's double ink rule, one caption at a time.
      Music: assets/music/parlour-a.mp3 from {MUSIC_OFFSET} s, so its last chord lands just after the end card opens.
      Voice: {"assets/voice.wav, music ducked 9 dB under it" if with_voice else "none yet; add assets/voice.wav (see voice.json) and rebuild"}.
    -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="{FILM}" data-width="1920" data-height="1080">
      <img id="paper" src="assets/paper.png" alt="" />
{chr(10).join(hosts)}
{chr(10).join(audio)}
    </div>
    <script>
      const tl = gsap.timeline({{ paused: true }});
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
"""


def main():
    (HF / "compositions").mkdir(parents=True, exist_ok=True)
    for sc in SCENES:
        (HF / "compositions" / f"{sc['id']}.html").write_text(scene_html(sc))
    (HF / "compositions" / "captions.html").write_text(captions_html())
    (HF / "index.html").write_text(index_html())
    voice = {"segments": [{"start": s, "end": e, "text": t} for s, e, t in VOICE]}
    (HF / "voice.json").write_text(json.dumps(voice, indent=2, ensure_ascii=False) + "\n")
    for (text, t_in, _), top in zip(CAPTIONS, caption_tops()):
        print(f"{t_in:6.2f}  top {top:4d}  {text}")


if __name__ == "__main__":
    main()
