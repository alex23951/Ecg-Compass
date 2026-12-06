import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


@pytest.fixture(scope="module")
def dist(tmp_path_factory):
    out = tmp_path_factory.mktemp("dist")
    subprocess.run([sys.executable, str(ROOT / "build.py"), "--out", str(out)], check=True,
                   cwd=ROOT, stdout=subprocess.DEVNULL)
    return out


def index(dist, lang):
    return json.loads((dist / "static" / "data" / f"search.{lang}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("lang", ["ro", "en"])
def test_index_has_diagnoses_and_lessons(dist, lang):
    kinds = {e["k"] for e in index(dist, lang)}
    assert {"dx", "lesson"} <= kinds
    assert kinds <= {"dx", "lesson", "digest"}
    for e in index(dist, lang):
        assert set(e) == {"t", "x", "u", "k"} and e["t"]


@pytest.mark.parametrize("lang", ["ro", "en"])
def test_index_never_holds_cases(dist, lang):
    cases = json.loads((ROOT / "app" / "data" / "cases.json").read_text(encoding="utf-8"))["cases"]
    blob = json.dumps(index(dist, lang), ensure_ascii=False)
    assert all(e["k"] != "case" for e in index(dist, lang))
    for c in cases:
        assert c["id"] not in blob
        assert f"app/#case-{c['id']}" not in blob


def test_stemi_entry_url(dist):
    stemi = [e for e in index(dist, "ro") if e["t"] == "STEMI inferior acut"]
    assert len(stemi) == 1 and stemi[0]["u"].endswith("ecg-a-z/stemi-inferior-acut/")
    assert (dist / stemi[0]["u"] / "index.html").exists()


def test_lesson_urls_and_live_only(dist):
    lessons = [e for e in index(dist, "ro") if e["k"] == "lesson"]
    approved = json.loads((ROOT / "trainer" / "content" / "approved.json").read_text(encoding="utf-8"))["lessons"]
    assert {e["u"] for e in lessons} == {f"app/#lesson-{i}" for i in approved}


def test_search_pages_and_header_link(dist):
    ro = (dist / "cauta" / "index.html").read_text(encoding="utf-8")
    en = (dist / "en" / "search" / "index.html").read_text(encoding="utf-8")
    assert 'id="search-q"' in ro and "<label" in ro and "Caută" in ro
    assert 'id="search-q"' in en and "Search" in en
    home = (dist / "index.html").read_text(encoding="utf-8")
    assert 'href="cauta/"' in home and 'class="menu-search"' in home
    app = (dist / "app" / "index.html").read_text(encoding="utf-8")
    assert "../cauta/" in app and "../en/search/" in app
