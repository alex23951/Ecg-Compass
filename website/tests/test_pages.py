"""Every built page shares the new style: one h1, base.css, no eyebrow/card/icon, full footer.

Builds the live site, the preview and the paid-launch site (a copy of the config with
free_launch off) into temporary folders.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

FOOTER = {
    "ro": ["Despre", "Sursele ECG-urilor", "Confidențialitate", "Contact"],
    "en": ["About", "ECG sources", "Privacy", "Contact"],
}


def build(out, *args, cwd=ROOT):
    subprocess.run([sys.executable, str(ROOT / "build.py"), "--out", str(out), *args],
                   check=True, cwd=cwd, stdout=subprocess.DEVNULL)


@pytest.fixture(scope="module", params=["live", "preview", "paid"])
def dist(request, tmp_path_factory):
    out = tmp_path_factory.mktemp(request.param)
    if request.param == "paid":
        # build.py reads site.config.json next to itself: run a copy of the site with the flag off.
        work = tmp_path_factory.mktemp("paid-src")
        subprocess.run(["cp", "-r", str(ROOT), str(work / "website")], check=True)
        cfg = work / "website" / "site.config.json"
        data = json.loads(cfg.read_text(encoding="utf-8"))
        data["free_launch"] = False
        cfg.write_text(json.dumps(data), encoding="utf-8")
        subprocess.run([sys.executable, str(work / "website" / "build.py"), "--preview", "--out", str(out)],
                       check=True, stdout=subprocess.DEVNULL)
    else:
        build(out, *(["--preview"] if request.param == "preview" else []))
    return out


def pages(dist):
    # The trainer shell (dist/app/) is a single-page app whose h1 is drawn by JS.
    return [p for p in dist.rglob("*.html") if "app" not in p.relative_to(dist).parts[:1]]


def test_every_page(dist):
    found = pages(dist)
    assert len(found) > 10
    for page in found:
        html = page.read_text(encoding="utf-8")
        name = page.relative_to(dist).as_posix()
        assert len(re.findall(r"<h1[ >]", html)) == 1, name
        assert "static/css/base.css" in html, name
        assert 'class="eyebrow"' not in html, name
        assert 'class="card"' not in html, name
        assert '<svg class="icon' not in html, name
        foot = html[html.index('<footer class="foot">'):]
        lang = re.search(r'<html lang="(\w+)"', html)
        lang = lang.group(1) if lang else "ro"
        for label in FOOTER[lang]:
            assert label in foot, f"{name}: footer lacks {label}"
        assert "PTB-XL" in foot or "ECG-uri:" in foot or "ECGs:" in foot, f"{name}: footer credits"


def test_about_and_sources(dist):
    for slug, lang in (("despre/", "ro"), ("surse-ecg/", "ro"), ("en/about/", "en"), ("en/ecg-sources/", "en")):
        html = (dist / slug / "index.html").read_text(encoding="utf-8")
        assert "Alex" not in html
        if slug.endswith("sources/") or slug == "surse-ecg/":
            assert "PTB-XL" in html
        else:
            assert "class=\"sq\"" in html


def test_home_lesson_count_is_true(dist):
    """The steps row says how many lessons it lists (the intro plus the 8 steps)."""
    for slug, word in (("", "lecții"), ("en/", "lessons")):
        html = (dist / slug / "index.html").read_text(encoding="utf-8")
        said = re.search(r'<span class="sub">(\d+) (?:short )?' + word, html)
        if not said:  # the paid home has no lesson list
            continue
        assert int(said.group(1)) == len(re.findall(r'href="[^"]*#lesson-', html)), slug


def test_sample_note_reads_once(dist):
    """A sample digest issue says "număr de probă" once, not as a tag and again in the note."""
    for page in (dist / "ecg-saptamanii").glob("*/index.html") if (dist / "ecg-saptamanii").exists() else []:
        main = page.read_text(encoding="utf-8").split('<footer class="foot">')[0]
        assert main.lower().count("număr de probă") <= 1, page
