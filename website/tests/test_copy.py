"""Interface text: no translated-sounding words in Romanian, the same keys in both languages.

Reads the trainer strings (app/js/i18n.js) through node, so function strings are checked by
their source text, and every string value of the Romanian site files.
"""
import json
import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
RO_JSON = [ROOT / "content" / "ro.json", ROOT / "content" / "free.ro.json"]
ALL_JSON = RO_JSON + [ROOT / "content" / "en.json", ROOT / "content" / "free.en.json"]

# Words the owner flagged as calques, plus the polite form ("tu" everywhere).
BANNED = ["Antrenor", "stăpân", "Nou la ECG", "Voltaj", "Mergi la cadrul", "Specialitatea casei", "dumneavoastră"]
# "Din nou" was the old rating button; lower-case "din nou" ("Încearcă din nou") is ordinary Romanian.
BANNED_EXACT = ["Din nou"]

DUMP = """
const { STRINGS } = await import(process.argv[1]);
const out = {};
for (const [lang, table] of Object.entries(STRINGS)) {
  out[lang] = Object.fromEntries(Object.entries(table).map(([k, v]) => [k, typeof v === "function" ? v.toString() : v]));
}
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def strings():
    run = subprocess.run(["node", "--input-type=module", "-e", DUMP, (ROOT / "app" / "js" / "i18n.js").as_uri()],
                         check=True, capture_output=True, text=True)
    return json.loads(run.stdout)


def values(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for v in node.values():
            yield from values(v)
    elif isinstance(node, list):
        for v in node:
            yield from values(v)


def offending(texts):
    found = []
    for where, text in texts:
        low = text.lower()
        found += [(where, w) for w in BANNED if w.lower() in low]
        found += [(where, w) for w in BANNED_EXACT if w in text]
    return found


def test_trainer_romanian_has_no_banned_words(strings):
    assert offending(strings["ro"].items()) == []


def test_site_romanian_has_no_banned_words():
    texts = [(p.name, v) for p in RO_JSON for v in values(json.loads(p.read_text(encoding="utf-8")))]
    assert offending(texts) == []


def test_trainer_keys_match(strings):
    ro, en = set(strings["ro"]), set(strings["en"])
    assert sorted(ro - en) == [] and sorted(en - ro) == []


def site_texts(files):
    return [v for p in files for v in values(json.loads(p.read_text(encoding="utf-8")))]


def test_no_exclamation_marks(strings):
    """In either language; "!==" in a plural rule's source is code, not text."""
    texts = [v for lang in strings.values() for v in lang.values()] + site_texts(ALL_JSON)
    assert [t for t in texts if re.search(r"!(?!=)", t)] == []


def test_comma_below_diacritics_only(strings):
    """ș and ț take the comma below (U+0219, U+021B), never the cedilla (ş, ţ)."""
    texts = list(strings["ro"].values()) + site_texts(RO_JSON)
    assert [t for t in texts if any(ch in t for ch in "şţŞŢ")] == []


def test_owner_not_named_in_interface(strings):
    texts = [v for lang in strings.values() for v in lang.values()] + site_texts(ALL_JSON)
    assert [t for t in texts if "Alex" in t] == []


def test_owner_not_named_in_shipped_code():
    files = [f for pat in ("app/js/*.js", "app/css/*.css", "static/js/*.js", "static/css/*.css", "templates/*.html")
             for f in ROOT.glob(pat)]
    assert files
    assert [f.name for f in files if re.search(r"\bAlex\b", f.read_text(encoding="utf-8"))] == []


def test_english_uses_american_practice(strings):
    """Owner's rule: "practice / practiced / practicing", never "practise" (JSON keys are internal names)."""
    en_json = [ROOT / "content" / "en.json", ROOT / "content" / "free.en.json"]
    texts = list(strings["en"].values()) + site_texts(en_json)
    assert [t for t in texts if "practis" in t.lower()] == []


# --- round 5: no sentence about the author, no decoration that reads as generated ---
AUTHOR_WORDS = ["electrofiziolog", "electrophysiolog", "cardiolog"]


def test_no_author_lines():
    """Nothing shipped says who writes the site. The review tool's database strings (keys review_*)
    are about PTB-XL's own cardiologists and stay."""
    hits = []
    files = list((ROOT / "content").glob("*.json")) + list((ROOT / "templates").glob("*.html")) + [ROOT / "app" / "js" / "i18n.js"]
    for path in files:
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if path.name == "i18n.js" and line.strip().startswith("review_"):
                continue
            low = line.lower()
            hits += [f"{path.name}:{n}: {w}" for w in AUTHOR_WORDS if w in low]
    assert hits == []


def test_no_ai_tells():
    """The mechanical anti-goals of the round-5 design: no all-caps labels, shadows, gradients, arrows."""
    css = list((ROOT / "static" / "css").glob("*.css")) + [ROOT / "app" / "css" / "app.css"]
    bad = []
    for path in css:
        text = path.read_text(encoding="utf-8")
        for pat in (r"text-transform:\s*uppercase", r"box-shadow", r"linear-gradient"):
            if re.search(pat, text):
                bad.append(f"{path.name}: {pat}")
    for path in list((ROOT / "templates").glob("*.html")) + list((ROOT / "content").glob("*.json")) + [ROOT / "app" / "js" / "i18n.js"]:
        if "→" in path.read_text(encoding="utf-8"):
            bad.append(f"{path.name}: arrow")
    assert bad == []
