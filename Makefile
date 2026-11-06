PY := .venv/bin/python

.PHONY: setup fetch build test shot web serve clean

setup:
	python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
	./scripts/fetch-plex.sh

fetch:
	./scripts/fetch-plex.sh

# make build KEY="swordfish"            Regular only
# make build KEY="swordfish" S="--style Regular --style Bold --style Italic --style BoldItalic"
build:
	$(PY) tools/cipher.py --key "$(KEY)" $(S)

test:
	$(PY) tools/check.py
	$(PY) tools/webcheck.py

shot: test
	$(PY) tools/shot.py build/40af70/Cipher40af70-Write.woff2 build/40af70/write.png "Attack at dawn." "Meet me at the old mill at 9."
	$(PY) tools/shot.py build/40af70/Cipher40af70-Read.woff2 build/40af70/read.png "$$($(PY) tools/cipher.py --key swordfish --encode 'Attack at dawn.')" "$$($(PY) tools/cipher.py --key swordfish --encode 'Meet me at the old mill at 9.')"

# the base font the website builds cipher fonts from (committed in web/base)
web:
	$(PY) tools/cipher.py --web-base

# run the website locally (it fetches web/base/, so file:// won't do)
serve:
	cd web && python3 -m http.server 8765

clean:
	rm -rf build
