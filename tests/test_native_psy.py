"""Fast local contract tests, without Phosphene or Surge installed.
Run: python -m unittest discover -s tests -p test_native_psy.py
No audio quality claims: fixtures are intentionally synthetic.
"""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import wave

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "native-psy.py"
spec = importlib.util.spec_from_file_location("native_psy", SCRIPT)
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)


class NativeContract(unittest.TestCase):
    def test_style_locked(self):
        for style in native.STYLES:
            args = native.track_command(Path("phos_render"), Path("test"), style, 420, 1977, True)
            self.assertIn("compose.style=" + style, args)
            self.assertIn("compose.style_mix=Off", args)
            self.assertIn("--stems", args)
            self.assertEqual(args[args.index("--seconds")+1], "420")

    def test_audition_dry_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "audition"
            args = [sys.executable, str(SCRIPT), "audition", "--renderer",
                    "missing", "--out", str(out), "--count", "3", "--dry-run"]
            a = subprocess.check_output(args, text=True)
            self.assertEqual(a, subprocess.check_output(args, text=True))
            candidates = json.loads(a)
            self.assertEqual(len({c["seed"] for c in candidates}), 3)
            self.assertTrue(all("compose.style_mix=Off" in c["command"] for c in candidates))
            self.assertFalse(out.exists())

    def test_missing_engine_refuses_to_render(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "output"
            result = subprocess.run([sys.executable, str(SCRIPT), "track",
                "--renderer", str(Path(tmp)/"missing"), "--out", str(out)],
                capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(out.exists())

    def test_pcm_audit(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"fixture.wav"
            def write(amplitude):
                with wave.open(str(path), "wb") as w:
                    w.setnchannels(2); w.setsampwidth(3); w.setframerate(48000)
                    w.writeframes(amplitude.to_bytes(3, "little", signed=True)*96000)
            write(2000000)
            report = native.audit_wav(path, 1)
            self.assertEqual(report["seconds"], 1)
            self.assertEqual(report["clipped_samples"], 0)
            self.assertEqual(report["artistic_quality"], "not assessed")
            with self.assertRaises(ValueError):
                native.audit_wav(path, 2)
            for x in (0, 8388607):
                write(x)
                with self.assertRaises(ValueError):
                    native.audit_wav(path, 1)

    def test_note_validation(self):
        self.assertEqual(native.parse_notes("36,48,60"), [36,48,60])
        for bad in ("36,36", "-1", "128", "oops"):
            with self.assertRaises(ValueError):
                native.parse_notes(bad)


if __name__ == "__main__":
    unittest.main()
