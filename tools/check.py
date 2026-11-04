#!/usr/bin/env python
"""Build a pair for a test key and prove, with HarfBuzz, that Write then Read
is the identity, and that the key is deterministic."""
import subprocess
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.ttLib import TTFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cipher import apply_table, fingerprint, permutation  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
KEY = "swordfish"
TEXT = "Attack at dawn, 1990. The quick brown fox jumps over the lazy dog!"


def spell(font_path: Path, text: str) -> str:
    tt = TTFont(font_path)
    rev = {}
    for cp, name in tt.getBestCmap().items():
        rev.setdefault(name, chr(cp))
    font = hb.Font(hb.Face(hb.Blob.from_file_path(str(font_path))))
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(font, buf)
    return "".join(rev.get(font.get_glyph_name(i.codepoint), "?") for i in buf.glyph_infos)


def main():
    fp = fingerprint(KEY)
    assert fp == "40af70", fp  # the key must always give the same fonts
    table = permutation(KEY)
    assert sorted(table[c] for c in "abcdefghijklmnopqrstuvwxyz") == list("abcdefghijklmnopqrstuvwxyz")
    subprocess.run([sys.executable, ROOT / "tools/cipher.py", "--key", KEY], check=True, capture_output=True)
    out = ROOT / "build" / fp
    write, read = out / f"Cipher{fp}-Write.ttf", out / f"Cipher{fp}-Read.ttf"
    cipher = spell(write, TEXT)
    assert cipher == apply_table(TEXT, table), (cipher, apply_table(TEXT, table))
    assert cipher != TEXT
    back = spell(read, cipher)
    assert back == TEXT, back
    print(f"ok\n    {TEXT}\n    {cipher}\n    {back}")


if __name__ == "__main__":
    main()
