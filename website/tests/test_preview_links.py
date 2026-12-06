"""The preview opens from plain files, so every link out of the trainer and the search index
must name a file (index.html), and the live build keeps its folder URLs."""
import html
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def build(out, *flags):
    subprocess.run([sys.executable, str(ROOT / "build.py"), *flags, "--out", str(out)], check=True,
                   cwd=ROOT, stdout=subprocess.DEVNULL)
    return out


@pytest.fixture(scope="module")
def preview(tmp_path_factory):
    return build(tmp_path_factory.mktemp("preview"), "--preview")


@pytest.fixture(scope="module")
def live(tmp_path_factory):
    return build(tmp_path_factory.mktemp("live"))


def site_links(dist):
    page = (dist / "app" / "index.html").read_text(encoding="utf-8")
    return json.loads(html.unescape(re.search(r'data-site="([^"]*)"', page).group(1)))


def az_links(dist):
    data = json.loads((dist / "app" / "data" / "cases.json").read_text(encoding="utf-8"))
    return {(k, l): v for k, d in data["diagnoses"].items() for l, v in d.get("az", {}).items()}


def test_preview_trainer_site_links_name_a_file(preview):
    links = site_links(preview)
    for lang in ("ro", "en"):
        assert {"home", "az", "search", "privacy", "terms", "about", "sources"} <= set(links[lang])
        for key, href in links[lang].items():
            assert href.endswith(".html"), (lang, key, href)
            assert (preview / "app" / href).resolve().is_file(), (lang, key, href)


def test_preview_az_links_resolve(preview):
    links = az_links(preview)
    assert links
    for (key, lang), href in links.items():
        assert href.endswith("index.html") and (preview / "app" / href).resolve().is_file(), href


def test_live_links_stay_folders(live):
    links = site_links(live)
    assert links["ro"]["az"] == "../ecg-a-z/" and links["en"]["home"] == "../en/"
    assert all(v.endswith("/") for v in az_links(live).values())


def test_preview_search_index_names_a_file(preview):
    for lang in ("ro", "en"):
        urls = [e["u"] for e in json.loads((preview / "static" / "data" / f"search.{lang}.json").read_text(encoding="utf-8"))]
        assert urls
        for u in urls:
            path = u.split("#")[0].split("?")[0]
            assert path.endswith(".html"), u


def test_home_weekly_picture_has_its_own_credit(preview):
    page = (preview / "index.html").read_text(encoding="utf-8")
    assert 'class="weekly panel"' in page
    assert re.search(r'<p class="small">ECG din baza PTB-XL, înregistrarea \S+', page)
