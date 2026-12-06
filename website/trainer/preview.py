#!/usr/bin/env python3
"""Make the trainer's claude.ai preview: a page fragment plus its files.

    python3 trainer/preview.py OUT_DIR

Writes OUT_DIR/index.html (no <html>/<head>/<body>; claude.ai adds them), copies
app/css, app/js and app/data next to it, plus the shared look (static/css/fonts.css,
static/css/base.css and the Literata files they load), and writes OUT_DIR/files.json,
the map of published paths to source files for the Artifact tool. The preview serves
the same self-hosted fonts as the live site.
"""
import json
import re
import shutil
import sys
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
STATIC = APP.parent / "static"
SHARED_CSS = ("fonts.css", "base.css")  # loaded before css/app.css, as in app/index.html


def main():
    out = Path(sys.argv[1]).resolve()
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    page = (APP / "index.html").read_text(encoding="utf-8")
    body = re.search(r"<!-- trainer:start -->(.*)<!-- trainer:end -->", page, re.S).group(1)
    body = body.replace('data-mode="live"', 'data-mode="preview"')
    (out / "index.html").write_text(
        "<title>ECG Compass Trainer</title>\n"
        + "".join(f'<link rel="stylesheet" href="static/css/{name}">\n' for name in SHARED_CSS)
        + '<link rel="stylesheet" href="css/app.css">\n'
        f"{body.strip()}\n",
        encoding="utf-8")
    files = {}
    for sub in ("css", "js", "data"):
        shutil.copytree(APP / sub, out / sub)
    (out / "static" / "css").mkdir(parents=True)
    for name in SHARED_CSS:
        css = STATIC / "css" / name
        shutil.copy(css, out / "static" / "css" / name)
        for font in re.findall(r"url\(\.\./fonts/([^)]+)\)", css.read_text(encoding="utf-8")):
            (out / "static" / "fonts").mkdir(exist_ok=True)
            shutil.copy(STATIC / "fonts" / font, out / "static" / "fonts" / font)
    for f in sorted(out.rglob("*")):
        if f.is_file() and f.name not in ("index.html", "files.json"):
            rel = f.relative_to(out).as_posix()
            files[rel] = str(f)
    (out / "files.json").write_text(json.dumps(files, indent=1))
    print(f"{len(files)} files in {out}")


if __name__ == "__main__":
    main()
