#!/usr/bin/env python
"""Cipher font generator.

A key makes a pair of fonts. In the *Write* font every letter is drawn as a
different letter (a keyed substitution cipher); in the *Read* font the
substitution runs backwards. Type a message in Write, screenshot it, send
the picture. The reader types what they see in Read and the message appears.

    python tools/cipher.py --key "swordfish"              # build the pair
    python tools/cipher.py --key "swordfish" --table      # show the mapping
    python tools/cipher.py --key "swordfish" --encode "attack at dawn"
    python tools/cipher.py --key "swordfish" --decode "ciphertext"

The key never leaves your machine; the font only contains the permutation.
The family name carries a six-character fingerprint of the key so the two
sides can tell which pair they have. This is a monoalphabetic substitution
cipher: a party trick, not cryptography. Anyone with the picture and a few
sentences of ciphertext can break it with frequency analysis.
"""
from __future__ import annotations

import argparse
import hashlib
import random
import string
import sys
from pathlib import Path

from fontTools.ttLib import TTFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fontkit import PLEX_FAMILY, ROOT, FontKit, base_font_path, export, rename  # noqa: E402

LOWER = string.ascii_lowercase
DIGITS = string.digits


def fingerprint(key: str) -> str:
    return hashlib.sha256(b"cipher-font:" + key.encode()).hexdigest()[:6]


def permutation(key: str, digits: bool = True) -> dict[str, str]:
    """Deterministic letter (and digit) permutation from the key. Lower and
    upper case share one permutation so capitalisation survives."""
    seed = hashlib.sha256(key.encode()).digest()
    rng = random.Random(seed)
    table = {}
    for alphabet in (LOWER, DIGITS) if digits else (LOWER,):
        shuffled = list(alphabet)
        rng.shuffle(shuffled)
        table.update(zip(alphabet, shuffled))
    for a, b in list(table.items()):
        if a.isalpha():
            table[a.upper()] = b.upper()
    return table


def apply_table(text: str, table: dict[str, str]) -> str:
    return "".join(table.get(c, c) for c in text)


def drop_feature(font: TTFont, tag: str):
    gsub = font["GSUB"].table
    keep = [i for i, fr in enumerate(gsub.FeatureList.FeatureRecord) if fr.FeatureTag != tag]
    remap = {old: new for new, old in enumerate(keep)}
    gsub.FeatureList.FeatureRecord = [gsub.FeatureList.FeatureRecord[i] for i in keep]
    gsub.FeatureList.FeatureCount = len(keep)
    for sr in gsub.ScriptList.ScriptRecord:
        for ls in ([sr.Script.DefaultLangSys] if sr.Script.DefaultLangSys else []) + \
                  [l.LangSys for l in sr.Script.LangSysRecord]:
            ls.FeatureIndex = [remap[i] for i in ls.FeatureIndex if i in remap]
            ls.FeatureCount = len(ls.FeatureIndex)


def build_one(table: dict[str, str], family: str, side: str, style: str, out_dir: Path) -> list[Path]:
    font = TTFont(base_font_path("serif", style))
    kit = FontKit(font)
    cmap = font.getBestCmap()
    drop_feature(font, "liga")  # fi/fl would fuse before the cipher ran
    # A single-substitution lookup in `rlig` (required ligatures: on
    # everywhere, and not something apps offer to switch off).
    subs = "\n  ".join(f"sub {cmap[ord(a)]} by {cmap[ord(b)]};" for a, b in table.items() if a != b)
    kit.add_fea(f"""
languagesystem DFLT dflt;
languagesystem latn dflt;
feature rlig {{
  {subs}
}} rlig;
""")
    kit.finalize()
    legacy_style = style if style in ("Regular", "Bold", "Italic", "BoldItalic") else "Regular"
    typo_style = side if style == "Regular" else f"{style} {side}"
    stem = rename(font, f"{family} {side}", legacy_style, PLEX_FAMILY["serif"], "0.1",
                  typo_family=family, typo_style=typo_style)
    return export(font, out_dir, stem)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--key", required=True)
    ap.add_argument("--style", action="append", help="Plex Serif style, repeatable (default Regular)")
    ap.add_argument("--no-digits", action="store_true", help="leave digits alone")
    ap.add_argument("--out", type=Path, default=ROOT / "build")
    ap.add_argument("--table", action="store_true", help="print the mapping instead of building")
    ap.add_argument("--encode", metavar="TEXT", help="print TEXT as the Write font would draw it")
    ap.add_argument("--decode", metavar="TEXT", help="print TEXT as the Read font would draw it")
    args = ap.parse_args()

    table = permutation(args.key, digits=not args.no_digits)
    inverse = {b: a for a, b in table.items()}
    fp = fingerprint(args.key)
    if args.table:
        print(f"fingerprint {fp}")
        for a in LOWER + DIGITS:
            if a in table:
                print(f"  {a} -> {table[a]}")
        return
    if args.encode is not None:
        print(apply_table(args.encode, table))
        return
    if args.decode is not None:
        print(apply_table(args.decode, inverse))
        return

    family = f"Cipher {fp}"
    out_dir = args.out / fp
    print(f"{family}  (key fingerprint {fp})")
    for style in args.style or ["Regular"]:
        for side, t in (("Write", table), ("Read", inverse)):
            for p in build_one(t, family, side, style, out_dir):
                print(f"  {p.relative_to(ROOT)}  {p.stat().st_size / 1024:,.1f} KB")
    print(f"sample: 'attack at dawn' -> '{apply_table('attack at dawn', table)}'")


if __name__ == "__main__":
    main()
