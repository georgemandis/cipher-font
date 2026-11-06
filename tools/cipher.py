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
import base64
import hashlib
import json
import string
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fontkit import PLEX_FAMILY, ROOT, FontKit, base_font_path, export, rename  # noqa: E402

LOWER = string.ascii_lowercase
DIGITS = string.digits

# Latin, for the demo page: a-z, accents, typographic punctuation, the euro.
LATIN = "0020-007E,00A0-024F,02C6-02DC,2010-2027,2030-205E,20AC,2122"
WEIGHTS = {"Thin": 100, "ExtraLight": 200, "Light": 300, "Regular": 400, "Text": 450,
           "Medium": 500, "SemiBold": 600, "Bold": 700}


def style_info(style: str) -> tuple[int, bool]:
    """'SemiBoldItalic' -> (600, True)."""
    italic = style.endswith("Italic")
    weight = WEIGHTS.get(style.removesuffix("Italic") or "Regular", 400)
    return weight, italic


def subset_latin(font: TTFont):
    opts = subset.Options(layout_features=["rlig", "kern", "mark", "mkmk", "ccmp", "locl"],
                          name_IDs=["*"], notdef_outline=True, glyph_names=True)
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=subset.parse_unicodes(LATIN))
    sub.subset(font)


def fingerprint(key: str) -> str:
    return hashlib.sha256(b"cipher-font:" + key.encode()).hexdigest()[:6]


def key_stream(key: str):
    """Bytes derived from the key: SHA-256(key, 0x00, counter) blocks. Simple
    enough to reimplement anywhere; web/cipher.js does, and must agree."""
    k = 0
    while True:
        yield from hashlib.sha256(key.encode() + b"\x00" + k.to_bytes(4, "big")).digest()
        k += 1


def permutation(key: str, digits: bool = True) -> dict[str, str]:
    """Deterministic letter (and digit) permutation from the key: Fisher-Yates
    driven by key_stream, with rejection sampling so it is unbiased and
    portable. Lower and upper case share one permutation so capitalisation
    survives."""
    stream = key_stream(key)

    def below(m: int) -> int:
        limit = (2**32 // m) * m
        while True:
            r = int.from_bytes(bytes(next(stream) for _ in range(4)), "big")
            if r < limit:
                return r % m

    table = {}
    for alphabet in (LOWER, DIGITS) if digits else (LOWER,):
        shuffled = list(alphabet)
        for i in range(len(shuffled) - 1, 0, -1):
            j = below(i + 1)
            shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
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


def build_one(table: dict[str, str] | None, family: str, side: str, style: str, out_dir: Path,
              latin: bool = True) -> list[Path]:
    """One font. `table` None builds *Plain*: the base face untouched except
    for the rename and subset, so a cipher run can hide inside it."""
    font = TTFont(base_font_path("serif", style))
    kit = FontKit(font)
    cmap = font.getBestCmap()
    if table is not None:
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
    if latin:
        subset_latin(font)
    legacy_style = style if style in ("Regular", "Bold", "Italic", "BoldItalic") else "Regular"
    typo_style = side if style == "Regular" else f"{style} {side}"
    stem = rename(font, f"{family} {side}", legacy_style, PLEX_FAMILY["serif"], "0.1",
                  typo_family=family, typo_style=typo_style)
    return export(font, out_dir, stem)


def build_web_base(style: str, out_dir: Path) -> Path:
    """The font web/cipher.js starts from: Plex Serif subset to Latin with
    its GSUB removed (the browser writes a fresh one) and renamed, since
    Plex is a Reserved Font Name. Name records for copyright and license
    stay, so the fonts built from it carry them."""
    font = TTFont(base_font_path("serif", style))
    subset_latin(font)
    del font["GSUB"]
    stem = rename(font, "Cipher Base", style, PLEX_FAMILY["serif"], "0.1")
    out_dir.mkdir(parents=True, exist_ok=True)
    p = out_dir / f"{stem}.ttf"
    font.save(p)
    return p


def write_demo(out_dir: Path, fp: str, fonts: list[dict]) -> Path:
    """Copy demo/index.html next to the fonts with every built TTF baked in,
    so the page works from a double-click (no server) and travels as one
    file. The page reads the substitution out of the fonts itself; it gets
    no table. `fonts` items: {side, style, weight, italic, path}."""
    template = (ROOT / "demo" / "index.html").read_text()
    marker = "/*EMBED*/null/*/EMBED*/"
    if marker not in template:
        raise RuntimeError("demo/index.html has lost its EMBED marker")
    embed = {"fp": fp, "fonts": [
        {"side": f["side"], "style": f["style"], "weight": f["weight"], "italic": f["italic"],
         "name": f["path"].name, "data": base64.b64encode(f["path"].read_bytes()).decode()}
        for f in fonts]}
    out = out_dir / "index.html"
    out.write_text(template.replace(marker, json.dumps(embed)))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--key", help="the secret; everything else comes from it")
    ap.add_argument("--web-base", action="store_true", help="write web/base/ fonts for the site instead")
    ap.add_argument("--style", action="append", help="Plex Serif style, repeatable (default Regular)")
    ap.add_argument("--no-digits", action="store_true", help="leave digits alone")
    ap.add_argument("--out", type=Path, default=ROOT / "build")
    ap.add_argument("--table", action="store_true", help="print the mapping instead of building")
    ap.add_argument("--encode", metavar="TEXT", help="print TEXT as the Write font would draw it")
    ap.add_argument("--decode", metavar="TEXT", help="print TEXT as the Read font would draw it")
    ap.add_argument("--no-demo", action="store_true", help="skip writing the demo page into the build folder")
    ap.add_argument("--no-subset", action="store_true", help="keep all of Plex's glyphs (default: Latin only)")
    args = ap.parse_args()

    if args.web_base:
        for style in args.style or ["Regular"]:
            p = build_web_base(style, ROOT / "web" / "base")
            print(f"  {p.relative_to(ROOT)}  {p.stat().st_size / 1024:,.1f} KB")
        return
    if not args.key:
        ap.error("--key is required")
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
    fonts = []
    for style in args.style or ["Regular"]:
        weight, italic = style_info(style)
        # Plain is the base face renamed: the same design as Read, so a
        # cipher run set in Read is invisible inside text set in Plain.
        for side, t in (("Write", table), ("Read", inverse), ("Plain", None)):
            for p in build_one(t, family, side, style, out_dir, latin=not args.no_subset):
                print(f"  {p.relative_to(ROOT)}  {p.stat().st_size / 1024:,.1f} KB")
                if p.suffix == ".ttf":
                    fonts.append({"side": side, "style": style, "weight": weight, "italic": italic, "path": p})
    if not args.no_demo:
        demo = write_demo(out_dir, fp, fonts)
        print(f"  {demo.relative_to(ROOT)}  {demo.stat().st_size / 1024:,.1f} KB  (demo page, fonts embedded)")
    print(f"sample: 'attack at dawn' -> '{apply_table('attack at dawn', table)}'")


if __name__ == "__main__":
    main()
