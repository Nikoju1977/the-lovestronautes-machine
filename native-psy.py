#!/usr/bin/env python3
"""Independent native psytrance pipeline. Python 3.10+; no cloud, no bundled engines.

Install upstream Phosphene and its library.phoswt, melody.phosmdl, bass.phosmdl.
Install Surge XT and build surgepy from upstream if generating multisamples.
Examples:
 python native-psy.py track --renderer /path/to/phos_render --style Full-On --seconds 420 --out ./psy-session
 python native-psy.py bank --patch /path/to/Lead.fxp --notes 48,55,60,67,72 --out ./lead-bank
 python native-psy.py track --renderer /path/to/phos_render --dry-run --out ./preview
The output directory must not already exist. Sources remain separate executables/libraries;
respect upstream AGPL-3.0 and GPL-3.0, and patch/sample rights.
"""
import argparse
import hashlib
import json
import math
import subprocess
import wave
from pathlib import Path

STYLES = ("Goa", "Full-On", "Progressive", "Dark Forest", "Hi-Tech")
DATA = ("library.phoswt", "melody.phosmdl", "bass.phosmdl")
NOTES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def track_command(renderer, out, style, seconds, seed, stems):
    cmd = [str(renderer), "--seconds", str(seconds), "--seed", str(seed),
           "--sr", "48000", "--quality", "desktop", "--pcm24",
           "--set", "compose.style=" + style, "--set", "compose.style_mix=Off",
           "--tracks", "--sections", "--report",
           "--out", str(out / "master.wav"), "--midi", str(out / "score.mid"),
           "--save-set", str(out / "session.phosset")]
    if stems:
        cmd.extend(["--stems", str(out / "stems")])
    return cmd


def audit_wav(path, seconds):
    with wave.open(str(path), "rb") as w:
        rate, frames, channels, width = (w.getframerate(), w.getnframes(),
                                         w.getnchannels(), w.getsampwidth())
        if (rate, channels, width) != (48000, 2, 3) or abs(frames/rate-seconds) > .05:
            raise ValueError("Unexpected master format/duration")
        peak, power, count, clips = 0, 0, 0, 0
        while raw := w.readframes(8192):
            for i in range(0, len(raw), 3):
                x = int.from_bytes(raw[i:i+3], "little", signed=True)
                peak = max(peak, abs(x))
                power += x*x
                clips += abs(x) >= 8388607
                count += 1
        if not count or peak < 1000 or clips:
            raise ValueError("Silent or clipped master")
        return {"seconds": frames/rate, "rate": rate, "channels": channels,
                "bits": 24, "sample_peak_dbfs": 20*math.log10(peak/8388608),
                "rms_dbfs": 10*math.log10(power/count/8388608**2),
                "clipped_samples": clips, "sha256": digest(path),
                "artistic_quality": "not assessed"}


def track(a):
    exe, out = a.renderer.resolve(), a.out.resolve()
    cmd = track_command(exe, out, a.style, a.seconds, a.seed, a.stems)
    if a.dry_run:
        print(json.dumps(cmd, ensure_ascii=False))
        return
    if not exe.is_file():
        raise ValueError("Install the official phos_render executable first")
    missing = [n for n in DATA if not (exe.parent/n).is_file()]
    if missing:
        raise ValueError("Missing full-quality Phosphene data: " + ", ".join(missing))
    out.mkdir(parents=True, exist_ok=False)
    if a.stems:
        (out/"stems").mkdir()
    with (out/"renderer.log").open("w", encoding="utf-8") as log:
        subprocess.run(cmd, cwd=exe.parent, stdout=log, stderr=subprocess.STDOUT,
                       check=True, timeout=3600)
    report = audit_wav(out/"master.wav", a.seconds)
    for name in ("score.mid", "session.phosset"):
        if not (out/name).is_file() or not (out/name).stat().st_size:
            raise ValueError("Missing output: " + name)
    report.update({"engine": "Phosphene external", "style": a.style, "seed": a.seed,
                   "renderer_sha256": digest(exe),
                   "data_sha256": {n: digest(exe.parent/n) for n in DATA}})
    (out/"report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


def audition(a):
    """Render independent candidates. Do not rank subjective quality by RMS."""
    out = a.out.resolve()
    exe = a.renderer.resolve()
    candidates = []
    for i in range(a.count):
        seed = (a.seed + i * 2654435761) % (2**64)
        folder = out / ("candidate-%02d" % (i+1))
        cmd = track_command(exe, folder, a.style, a.seconds, seed, False)
        candidates.append({"id": i+1, "seed": seed, "command": cmd})
    if a.dry_run:
        print(json.dumps(candidates, ensure_ascii=False, indent=2))
        return
    if not exe.is_file() or any(not (exe.parent/n).is_file() for n in DATA):
        raise ValueError("Install the complete Phosphene renderer and data first")
    out.mkdir(parents=True, exist_ok=False)
    for c in candidates:
        options = argparse.Namespace(renderer=exe, out=out/("candidate-%02d" % c["id"]),
            style=a.style, seconds=a.seconds, seed=c["seed"], stems=False, dry_run=False)
        track(options)
        c["master"] = "candidate-%02d/master.wav" % c["id"]
        c["report"] = "candidate-%02d/report.json" % c["id"]
    (out/"audition.json").write_text(json.dumps({"style":a.style,
        "duration":a.seconds,"candidates":candidates,"winner":None,
        "note":"Listen to candidates at matched loudness before choosing. No automated artistic score."},
        indent=2), encoding="utf-8")
    print("Audition bank ready:", out)


def parse_notes(text):
    notes = [int(x) for x in text.split(",")]
    if not 1 <= len(notes) <= 12 or len(set(notes)) != len(notes) or not all(0 <= x <= 127 for x in notes):
        raise ValueError("Provide 1 to 12 distinct MIDI notes")
    return notes


def bank(a):
    import numpy as np
    import surgepy
    patch, out = a.patch.resolve(), a.out.resolve()
    if not patch.is_file() or patch.suffix.lower() != ".fxp":
        raise ValueError("Select an actual Surge XT FXP patch")
    notes = parse_notes(a.notes)
    rate = 48000
    out.mkdir(parents=True, exist_ok=False)
    entries = []
    for note in notes:
        synth = surgepy.createSurge(rate)
        if not synth.loadPatch(str(patch)):
            raise ValueError("Surge could not load patch")
        size = synth.getBlockSize()
        hold, tail = math.ceil(.8*rate/size), math.ceil(.6*rate/size)
        audio = synth.createMultiBlock(hold+tail)
        synth.playNote(0, note, 100, 0)
        synth.processMultiBlock(audio, 0, hold)
        synth.releaseNote(0, note, 0)
        synth.processMultiBlock(audio, hold, tail)
        data = np.asarray(audio, dtype=np.float64).T
        if data.shape != ((hold+tail)*size, 2) or not np.isfinite(data).all():
            raise ValueError("Invalid Surge output")
        peak = float(np.max(np.abs(data)))
        if peak < 1e-4:
            raise ValueError("Silent patch at MIDI note " + str(note))
        # Never amplify each note independently: preserve the preset dynamics.
        data *= min(1., .89/peak)
        data[-480:] *= np.linspace(1., 0., 480)[:, None]
        pcm = np.round(np.clip(data, -1, 1)*32767).astype("<i2")
        filename = NOTES[note%12]+str(note//12-1)+".wav"
        path = out/filename
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(rate)
            w.writeframes(pcm.tobytes())
        entries.append({"note": note, "file": filename, "sha256": digest(path)})
    (out/"bank.json").write_text(json.dumps({"engine":"Surge XT / surgepy",
        "patch_sha256":digest(patch), "rate":rate, "notes":entries}, indent=2), encoding="utf-8")
    print("Bank ready:", out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    t = sub.add_parser("track")
    t.add_argument("--renderer", type=Path, required=True)
    t.add_argument("--out", type=Path, required=True)
    t.add_argument("--style", choices=STYLES, default="Full-On")
    t.add_argument("--seconds", type=int, choices=range(5, 601), default=420, metavar="5..600")
    t.add_argument("--seed", type=int, default=1977)
    t.add_argument("--stems", action="store_true")
    t.add_argument("--dry-run", action="store_true")
    u = sub.add_parser("audition", help="Render 2–5 independent native candidates")
    u.add_argument("--renderer", type=Path, required=True)
    u.add_argument("--out", type=Path, required=True)
    u.add_argument("--style", choices=STYLES, default="Full-On")
    u.add_argument("--seconds", type=int, choices=range(5, 121), default=60, metavar="5..120")
    u.add_argument("--seed", type=int, default=1977)
    u.add_argument("--count", type=int, choices=range(2, 6), default=3)
    u.add_argument("--dry-run", action="store_true")
    b = sub.add_parser("bank")
    b.add_argument("--patch", type=Path, required=True)
    b.add_argument("--notes", default="36,48,60,72,84")
    b.add_argument("--out", type=Path, required=True)
    a = parser.parse_args()
    if a.mode in ("track", "audition") and not 0 <= a.seed < 2**64:
        parser.error("Seed out of range")
    try:
        {"track":track, "audition":audition, "bank":bank}[a.mode](a)
    except (OSError, ValueError, ImportError, subprocess.SubprocessError) as exc:
        parser.exit(1, str(exc)+"\n")


if __name__ == "__main__":
    main()
