"""Voiceover for the second-cut film, from video/hf2/voice.json, with ElevenLabs.

    set -a; source .env; set +a
    python3 tools/video/voice.py [--voice JBFqnCBsd6RMkjVDRZzb] [--fresh]

Each segment is spoken separately (with the lines around it passed as
context, so the reading stays continuous) and cached in video/footage2/voice/
by its text and settings. A take that runs past the gap before the next line
is asked for again a little faster (ElevenLabs speed, at most 1.2), then, if
it still runs over, sped up by ffmpeg (atempo, at most 1.1). The takes are
laid at their film times into video/hf2/assets/voice.wav (48 kHz mono),
which hf2-build.py picks up and ducks the music under.
"""

import hashlib
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEGMENTS = json.loads((ROOT / "video/hf2/voice.json").read_text())["segments"]
CACHE = ROOT / "video/footage2/voice"
OUT = ROOT / "video/hf2/assets/voice.wav"
FILM = 59.2
MODEL = "eleven_multilingual_v2"
SETTINGS = {"stability": 0.55, "similarity_boost": 0.75, "style": 0.12, "use_speaker_boost": True}

args = sys.argv[1:]
voice = args[args.index("--voice") + 1] if "--voice" in args else "JBFqnCBsd6RMkjVDRZzb"  # George
fresh = "--fresh" in args
key = os.environ.get("ELEVENLABS_API_KEY")
if not key:
    sys.exit("ELEVENLABS_API_KEY is not set (source .env first)")
CACHE.mkdir(parents=True, exist_ok=True)


def duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def speak(i: int, speed: float) -> Path:
    seg = SEGMENTS[i]
    body = {
        "text": seg["text"],
        "model_id": MODEL,
        "voice_settings": {**SETTINGS, "speed": round(speed, 3)},
        "previous_text": " ".join(s["text"] for s in SEGMENTS[max(0, i - 2):i]) or None,
        "next_text": " ".join(s["text"] for s in SEGMENTS[i + 1:i + 3]) or None,
    }
    tag = hashlib.sha1(json.dumps([voice, body], sort_keys=True).encode()).hexdigest()[:12]
    mp3 = CACHE / f"{i:02d}-{tag}.mp3"
    if mp3.exists() and not fresh:
        return mp3
    req = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128",
        data=json.dumps(body).encode(),
        headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg", "User-Agent": "curl/8.7.1"},
    )
    with urllib.request.urlopen(req, timeout=120) as res:
        mp3.write_bytes(res.read())
    return mp3


def trimmed(src: Path, dst: Path, tempo: float) -> Path:
    # Trim the silence ElevenLabs leaves at both ends, then apply any tempo.
    chain = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse"
    if tempo > 1.0:
        chain += f",atempo={tempo:.3f}"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(src), "-af", chain, "-ar", "48000", "-ac", "1", str(dst)], check=True)
    return dst


takes = []
for i, seg in enumerate(SEGMENTS):
    nxt = SEGMENTS[i + 1]["start"] if i + 1 < len(SEGMENTS) else FILM - 0.1
    room = nxt - seg["start"] - 0.12
    speed, tempo = 1.0, 1.0
    mp3 = speak(i, speed)
    wav = trimmed(mp3, CACHE / f"{i:02d}.wav", 1.0)
    d = duration(wav)
    if d > room:
        speed = min(1.2, d / room * 1.03)
        mp3 = speak(i, speed)
        wav = trimmed(mp3, CACHE / f"{i:02d}.wav", 1.0)
        d = duration(wav)
    if d > room:
        tempo = min(1.1, d / room * 1.01)
        wav = trimmed(mp3, CACHE / f"{i:02d}.wav", tempo)
        d = duration(wav)
    flag = "  OVER" if d > room else ""
    print(f"{seg['start']:6.2f} {d:5.2f}s of {room:5.2f}s room  speed {speed:.2f} tempo {tempo:.2f}  {seg['text']}{flag}")
    takes.append((seg["start"], wav))

# Lay every take at its film time on a silent bed, then level the whole voice.
inputs, filters = ["-f", "lavfi", "-t", str(FILM), "-i", "anullsrc=r=48000:cl=mono"], []
for n, (start, wav) in enumerate(takes, start=1):
    inputs += ["-i", str(wav)]
    ms = int(round(start * 1000))
    filters.append(f"[{n}:a]adelay={ms}|{ms}[d{n}]")
mix = "[0:a]" + "".join(f"[d{n}]" for n in range(1, len(takes) + 1))
filters.append(f"{mix}amix=inputs={len(takes) + 1}:normalize=0,loudnorm=I=-17:TP=-1.5:LRA=7[v]")
subprocess.run(
    ["ffmpeg", "-loglevel", "error", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[v]", "-t", str(FILM), "-ar", "48000", "-ac", "1", str(OUT)],
    check=True,
)
print(f"wrote {OUT} ({duration(OUT):.2f} s)")
