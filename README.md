# Cipher font

A font generator. Give it a key and it builds three fonts:

- **Write**: every letter is drawn as a different letter. Type your message
  and what appears on screen is ciphertext.
- **Read**: the same substitution backwards. Type the ciphertext and the
  message appears.
- **Plain**: the base face untouched, so a run of ciphertext set in Read can
  sit inside text set in Plain and look like nothing happened.

All are IBM Plex Serif (Write and Read with one `rlig` lookup added), so they
look like an ordinary serif and work in any app that renders text. They are
subset to Latin to keep the demo page small; `--no-subset` keeps all of Plex.

    python tools/cipher.py --key "swordfish"
    # Cipher 40af70  (key fingerprint 40af70)
    #   build/40af70/Cipher40af70-Write.ttf / .woff / .woff2
    #   build/40af70/Cipher40af70-Read.ttf  / .woff / .woff2
    #   build/40af70/Cipher40af70-Plain.ttf / .woff / .woff2
    #   build/40af70/index.html  (demo page, fonts embedded)
    # sample: 'attack at dawn' -> 'oddols od ropf'

## The game

1. Build a pair. Open `build/<fingerprint>/index.html` (double-click works;
   the fonts are baked into the page).
2. Type your message. The **ciphertext** box fills with the gibberish as real
   text: copy it and send it however you like, as text.
3. Send your friend the Read font (the page has a download link). Installed,
   it makes any app draw that gibberish as the message. Or they open the same
   page, paste the ciphertext, and read it there.

The font is the key. The permutation lives in the font's `rlig` lookup, so
the page never needs the key or the generator: it reads the substitution out
of the font file (both the embedded ones and any `.ttf` you drop on it), and
that is all it needs to encode and decode. `demo/index.html` in the repo is
the same page with nothing embedded, for dropping fonts on.

Without a browser, `python tools/cipher.py --key "…" --encode "text"` and
`--decode "ciphertext"` do the same from the key.

### Hiding in a letter

The page's last section is a letter set in Plain. Select some words and
**hide** them: they are enciphered and set in Read. Same design, same
metrics, so the letter looks untouched, but the characters under those words
are gibberish, and anyone without the font sees gibberish there. Build with
`--style Bold --style Italic` (and so on) and bold or italic runs hide too.
**Download letter.html** gives a page that carries Plain inside it and
names the Read font by its installed name (`Cipher 40af70 Read`), so it
reads on a machine with Read installed and nowhere else.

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
                                        # (--no-demo skips the page)
    make test                           # builds the swordfish pair, proves Write∘Read = identity
    make shot                           # two screenshots via headless Chrome
    python tools/cipher.py --key "swordfish" --table

Built on [IBM Plex Serif](https://github.com/IBM/plex) (OFL; renamed because
"Plex" is a Reserved Font Name).
