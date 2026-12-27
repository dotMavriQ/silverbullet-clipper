#!/bin/sh
# Pack the add-on as an .xpi (a zip with the manifest at its root).
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
import json, os, zipfile
v = json.load(open("manifest.json"))["version"]
out = f"silverbullet-clipper-{v}.xpi"
files = ["manifest.json", "background.js", "common.js", "extract.js", "popup.html", "popup.js",
         "options.html", "options.js", "style.css"]
files += [os.path.join(d, f) for d in ("icons", "lib") for f in sorted(os.listdir(d))]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        z.write(f)
print(out)
PY
