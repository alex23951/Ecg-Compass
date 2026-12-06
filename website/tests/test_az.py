import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402


@pytest.fixture(scope="module")
def dist(tmp_path_factory):
    out = tmp_path_factory.mktemp("dist")
    subprocess.run([sys.executable, str(ROOT / "build.py"), "--out", str(out)], check=True,
                   cwd=ROOT, stdout=subprocess.DEVNULL)
    return out


def test_slug():
    assert build.az_slug("STEMI inferior acut") == "stemi-inferior-acut"
    assert build.az_slug("BAV gradul II tip Mobitz I (Luciani-Wenckebach)") == \
        "bav-gradul-ii-tip-mobitz-i-luciani-wenckebach"
    assert build.az_slug("Fibrilație atrială") == "fibrilatie-atriala"


def test_stemi_page(dist):
    cases = json.loads((ROOT / "app" / "data" / "cases.json").read_text(encoding="utf-8"))
    page = (dist / "ecg-a-z" / "stemi-inferior-acut" / "index.html").read_text(encoding="utf-8")
    import html
    text = html.unescape(page)
    for sentence in cases["diagnoses"]["STEMI_INF"]["criteria"]["ro"]:
        assert sentence in text
    assert "Cazul 12" in text
    src = re.search(r'<figure.*?<img[^>]*src="([^"]+)"', page, re.S).group(1)
    assert (dist / "ecg-a-z" / "stemi-inferior-acut" / src).resolve().exists()
    assert 'loading="lazy"' in page and re.search(r'<img[^>]*width="\d+"[^>]*height="\d+"', page)


def test_english_page_alternates(dist):
    page = (dist / "en" / "ecg-a-z" / "inferior-stemi" / "index.html")
    if not page.exists():
        pages = list((dist / "en" / "ecg-a-z").glob("*/index.html"))
        assert pages
        page = pages[0]
    assert "hreflang=\"ro\"" in page.read_text(encoding="utf-8")


def test_every_entry_has_one_h1_and_figure_only_with_case(dist):
    pages = list((dist / "ecg-a-z").glob("*/index.html")) + list((dist / "en" / "ecg-a-z").glob("*/index.html"))
    assert len(pages) > 20
    for p in pages:
        html = p.read_text(encoding="utf-8")
        assert html.count("<h1") == 1, p
        assert ("<figure" in html) == ("#case-" in html), p
    assert any("<figure" not in p.read_text(encoding="utf-8") for p in pages)


def test_sitemap_lists_entries(dist):
    sm = (dist / "sitemap.xml").read_text(encoding="utf-8")
    assert "ecg-a-z/stemi-inferior-acut/" in sm
