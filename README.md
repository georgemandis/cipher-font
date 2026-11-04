# Cipher font

A font generator. Give it a key and it builds two fonts:

- **Write**: every letter is drawn as a different letter. Type your message
  and what appears on screen is ciphertext.
- **Read**: the same substitution backwards. Type the ciphertext and the
  message appears.

Both are IBM Plex Serif with one `rlig` lookup added, so they look like an
ordinary serif and work in any app that renders text.

    python tools/cipher.py --key "swordfish"
    # Cipher 40af70  (key fingerprint 40af70)
    #   build/40af70/Cipher40af70-Write.ttf / .woff / .woff2
    #   build/40af70/Cipher40af70-Read.ttf  / .woff / .woff2
    # sample: 'attack at dawn' -> 'oddols od ropf'

## The game

1. You and a friend agree on a key. You each build the pair (same key, same
   fonts: the fingerprint in the family name tells you they match).
2. You install Write, type a message anywhere, screenshot it, send the picture.
   The picture is just letters; the real text never left your machine.
3. Your friend types what they see in the picture, in Read, and reads it.

Step 3 is the slow one: a human has to transcribe the picture. The demo page
(`demo/index.html` after a build) helps on the sending side with a **save as
PNG** button that renders the Write box to an image with no text layer, so
you don't have to screenshot. On the reading side, if you'd rather not type,
`python tools/cipher.py --key "…" --decode "ciphertext"` does it without the
font, and `--encode` goes the other way.

## What it is and isn't

A monoalphabetic substitution cipher: a party trick, not cryptography. A few
sentences of ciphertext fall to frequency analysis in minutes, and the word
shapes, spaces and punctuation are all preserved. The fingerprint is six hex
characters of a salted SHA-256 of the key; it identifies the pair without
revealing the key, but a weak key can be brute-forced from it.

Lower and upper case share one permutation, so capitals stay capitals.
Digits are permuted too (`--no-digits` to leave them). Punctuation, spaces
and anything outside a-z/0-9 are untouched. Plex's fi/fl ligatures are
removed so they cannot fuse letters before the cipher runs.

## Build

    make setup                          # venv + download Plex Serif
    make build KEY="swordfish"          # Regular; add S="--style Bold" for more
    make test                           # builds the swordfish pair, proves Write∘Read = identity
    make shot                           # two screenshots via headless Chrome
    python tools/cipher.py --key "swordfish" --table

Built on [IBM Plex Serif](https://github.com/IBM/plex) (OFL; renamed because
"Plex" is a Reserved Font Name).
