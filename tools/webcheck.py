#!/usr/bin/env python
"""Prove web/cipher.js agrees with tools/cipher.py: same table from the same
key, and the fonts it builds in the browser shape exactly like ours. Needs
node."""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from fontTools.ttLib import TTFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check import spell  # noqa: E402
from cipher import apply_table, fingerprint, permutation  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
KEYS = ["swordfish", "", "a", "ünïcødé key", "x" * 100, "correct horse battery staple"]
TEXT = "Attack at dawn, 1990. The quick brown fox jumps over the lazy dog!"


def node(*args: str) -> str:
    return subprocess.run(["node", ROOT / "tools/webcheck.js", *args], check=True, capture_output=True, text=True).stdout


def main():
    if not shutil.which("node"):
        sys.exit("node is required for the web check")
    for key in KEYS:
        js = json.loads(node("table", key))
        assert js["fp"] == fingerprint(key), (key, js["fp"])
        assert js["table"] == permutation(key), key
    print(f"table: js and python agree on {len(KEYS)} keys")

    base = ROOT / "web/base/CipherBase-Regular.ttf"
    assert base.exists(), "run `make web` first"
    key = "swordfish"
    table = permutation(key)
    with tempfile.TemporaryDirectory() as tmp:
        fonts = {}
        for side in ("Write", "Read"):
            out = Path(tmp) / f"{side}.ttf"
            node("build", str(base), key, side, str(out))
            fonts[side] = out
            tt = TTFont(out)  # fontTools must be able to read it: tables, checksums, offsets
            names = {n.nameID: n.toUnicode() for n in tt["name"].names}
            assert names[1] == f"Cipher {fingerprint(key)} {side}", names[1]
            assert names[6] == f"Cipher{fingerprint(key)}-{side}", names[6]
            assert names[16] == f"Cipher {fingerprint(key)}" and names[17] == side
            assert 13 in names and "SIL" in names[13], "license text must survive"
            parsed = json.loads(node("parse", str(out)))
            assert parsed["side"] == side and parsed["fingerprint"] == fingerprint(key)
            want = table if side == "Write" else {b: a for a, b in table.items()}
            assert parsed["sub"] == {a: b for a, b in want.items() if a != b and not a.isupper()}, side
        cipher = spell(fonts["Write"], TEXT)
        assert cipher == apply_table(TEXT, table), (cipher, apply_table(TEXT, table))
        back = spell(fonts["Read"], cipher)
        assert back == TEXT, back
        size = fonts["Write"].stat().st_size
    print(f"fonts: browser-built Write/Read shape correctly under HarfBuzz ({size / 1024:,.1f} KB)\n    {TEXT}\n    {cipher}\n    {back}")


if __name__ == "__main__":
    main()
