#!/usr/bin/env python3
"""Build the public website into dist/.

    python3 build.py                 the real site (only issues Alex has checked)
    python3 build.py --preview       a preview: forms send nothing, drafts are shown

The output is plain HTML, CSS and JS. Upload dist/ (plus functions/ for the sign-up
endpoint) to the host; see README.md.

Needs: Python 3.10+ and Jinja2 (pip install jinja2).
"""
import argparse
import datetime as dt
import html as html_lib
import json
import posixpath
import re
import shutil
import sys
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup

sys.path.insert(0, str(Path(__file__).resolve().parent / "tools"))
import ecg_svg  # noqa: E402

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"  # replaced by --out
CASE_NUMBERS = ROOT / "content" / "case-numbers.json"
LANGS = ["ro", "en"]
UPDATED = "2026-10-12"
UPDATED_FREE = "2026-11-03"
DIGEST_SLUGS = {"ro": "ecg-saptamanii/", "en": "en/ecg-of-the-week/"}
# The three diagnoses named on the home page.
AZ_EXAMPLES = ("MOBITZ1", "LBBB", "AF", "AFL", "WPW", "STEMI_INF")  # span the topics; shown by name
HERO_ECG_ID = 33  # PTB-XL record shown in the home hero (static/img/hero-ecg.svg)
AZ_SLUGS = {"ro": "ecg-a-z/", "en": "en/ecg-a-z/"}


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def load_case_numbers(case_ids):
    """The fixed number of every case ("Cazul 12"), from content/case-numbers.json."""
    nums = load_json(CASE_NUMBERS)
    missing = [i for i in case_ids if i not in nums]
    if missing:
        raise SystemExit(f"{CASE_NUMBERS.name}: no number for {missing}")
    bad = {i: n for i, n in nums.items() if not isinstance(n, int) or isinstance(n, bool) or n < 1}
    if bad:
        raise SystemExit(f"{CASE_NUMBERS.name}: numbers must be whole numbers from 1: {bad}")
    seen = {}
    for i, n in nums.items():
        if n in seen:
            raise SystemExit(f"{CASE_NUMBERS.name}: number {n} is used by {seen[n]} and {i}")
        seen[n] = i
    return nums


def ro_de(n, lang):
    """Romanian counts of 20 and up take "de" ("28 de cazuri"); below 20 they don't ("6 teme")."""
    return "de " if lang == "ro" and (n % 100 == 0 or n % 100 >= 20) else ""


def strip_accents(text):
    import unicodedata
    return "".join(ch for ch in unicodedata.normalize("NFD", text) if unicodedata.category(ch) != "Mn")


def fill(text, values):
    """Replace {name} placeholders without tripping over other braces."""
    return re.sub(r"\{(\w+)\}", lambda m: str(values.get(m.group(1), m.group(0))), text)


def az_slug(name):
    """"STEMI inferior acut" -> "stemi-inferior-acut" (no accents, lowercase, dashes)."""
    return re.sub(r"[^a-z0-9]+", "-", strip_accents(name).lower()).strip("-")


def patient_line(case, lang):
    """"Femeie, 67 de ani" / "Woman, 67", as the trainer words it; "" when the record has none."""
    p = case.get("patient")
    if case.get("layout") == "monitor" or not p:
        return ""
    if lang == "en":
        return ("Woman" if p["sex"] == "F" else "Man") + (f", {p['age']}" if p.get("age") else ", over 89")
    age = p.get("age")
    who = "Femeie" if p["sex"] == "F" else "Bărbat"
    if not age:
        return who + ", peste 89 de ani"
    return f"{who}, {age} " + ("an" if age == 1 else "de ani" if age % 100 == 0 or age % 100 >= 20 else "ani")


def step_name(title):
    """"Pasul 4: unda P" -> "Unda P" (the list shows the step number beside it)."""
    name = re.sub(r"^(Pasul|Step) \d+:\s*", "", title)
    return name[:1].upper() + name[1:]


def load_issues(config, preview):
    """Every weekly issue for the digest pages, newest first.

    The real site lists only issues where every paper has checked_by_alex set;
    the preview also lists unchecked and sample issues (marked as samples).
    """
    issues_dir = (ROOT / config["issues_dir"]).resolve()
    out = []
    for path in sorted(issues_dir.glob("*/issue.json")):
        try:
            issue = load_json(path)
        except (OSError, json.JSONDecodeError):
            continue
        if "ecg" not in issue:
            continue
        papers = issue.get("papers", [])
        checked = bool(papers) and all(p.get("checked_by_alex") for p in papers)
        if not checked and not preview:
            continue
        meta = {}
        meta_file = path.parent / issue["ecg"].get("meta", "ecg.json")
        if meta_file.exists():
            meta = load_json(meta_file)
        out.append({"folder": path.parent, "data": issue, "meta": meta, "checked": checked})
    # Real issues (with a week) before samples, newest week first.
    out.sort(key=lambda i: (i["data"].get("week") is not None, i["data"].get("week") or "",
                            i["data"].get("issue_number", 0)), reverse=True)
    return out


def load_issue(config, preview):
    """The newest weekly issue to feature on the home page.

    The real site only uses issues where every paper has checked_by_alex set;
    the preview falls back to the newest issue of any kind (marked as a sample).
    """
    issues_dir = (ROOT / config["issues_dir"]).resolve()
    found = []
    for path in sorted(issues_dir.glob("*/issue.json")):
        try:
            issue = load_json(path)
        except (OSError, json.JSONDecodeError):
            continue
        if "ecg" not in issue:
            continue
        papers = issue.get("papers", [])
        checked = bool(papers) and all(p.get("checked_by_alex") for p in papers)
        found.append((checked, issue.get("issue_number", 0), path.parent, issue))
    ready = [f for f in found if f[0]]
    pool = ready or (found if preview else [])
    if not pool:
        return None
    checked, _, folder, issue = max(pool, key=lambda f: (f[1], f[2].name))
    meta = {}
    if (folder / issue["ecg"].get("meta", "ecg.json")).exists():
        meta = load_json(folder / issue["ecg"].get("meta", "ecg.json"))
    return {"folder": folder, "data": issue, "meta": meta, "checked": checked}


class Site:
    def __init__(self, preview, fragment_root=False):
        self.preview = preview
        # The claude.ai preview wraps the first page in its own <html>/<head>/<body>.
        self.fragment_root = fragment_root
        self.config = load_json(ROOT / "site.config.json")
        self.strings = {lang: load_json(ROOT / "content" / f"{lang}.json") for lang in LANGS}
        self.free = bool(self.config.get("free_launch"))
        self.signup = bool(self.config.get("signup", True)) or not self.free
        for lang in LANGS:
            free_file = ROOT / "content" / f"free.{lang}.json"
            if free_file.exists():
                self.strings[lang]["free"] = load_json(free_file)
            if self.free:
                self.strings[lang]["slugs"]["digest"] = DIGEST_SLUGS[lang]
                self.strings[lang]["slugs"]["az"] = AZ_SLUGS[lang]
        self.issues = load_issues(self.config, preview) if self.free else []
        self.app_data = self.trainer_data()
        self.env = Environment(
            loader=FileSystemLoader(ROOT / "templates"),
            autoescape=select_autoescape(["html"]),
            trim_blocks=True, lstrip_blocks=True)
        self.issue = load_issue(self.config, preview)
        if self.free:
            self.issue = self.issues[0] if self.issues else None
        self.trace = load_json(ROOT / "static" / "data" / "hero-trace.json")
        self.az = {l: self.az_entries(l) for l in LANGS}
        self.az_by_key = {l: {e["key"]: e for e in self.az[l]} for l in LANGS}

    # Paths ------------------------------------------------------------------
    def page_file(self, slug):
        return slug + "index.html" if slug == "" or slug.endswith("/") else slug

    def make_url(self, current_slug, root=False):
        current_dir = posixpath.dirname(self.page_file(current_slug)) or "."

        def url(target):
            """Relative link from the current page to a site path."""
            is_dir = target == "" or target.endswith("/")
            path = self.page_file(target) if is_dir else target
            if root:
                return "/" + (path[: -len("index.html")] if is_dir else path)
            rel = posixpath.relpath(path, current_dir)
            if is_dir and not self.preview:
                rel = rel[: -len("index.html")] or "./"
            return rel
        return url

    def absolute(self, slug):
        return self.config["site_url"].rstrip("/") + "/" + slug

    # Rendering --------------------------------------------------------------
    def values(self, lang):
        c = self.config
        return {
            "brand": c["brand"], "email": c["contact_email"],
            "price_ron": c["founding"]["price_ron"], "price_eur": c["founding"]["price_eur"],
            "regular_ron": c["founding"]["regular_ron"], "regular_eur": c["founding"]["regular_eur"],
            "company_name": c["company"]["name"], "cui": c["company"]["cui"],
            "trade_register": c["company"]["trade_register"], "address": c["company"]["address"],
        }

    def render(self, template, lang, page_key, out_slug=None, alt_slugs=None, **extra):
        s = self.strings[lang]
        other = "en" if lang == "ro" else "ro"
        slug = s["slugs"][page_key] if out_slug is None else out_slug
        url = self.make_url(slug, root=bool(extra.get("root_base")))
        values = self.values(lang)

        def f(text, **more):
            return fill(text, {**values, **more})

        def link(key, target_lang=None):
            return url(self.strings[target_lang or lang]["slugs"][key])

        def app_url(hash_=""):
            """The trainer, opened in the page's language."""
            return url("app/") + ("?lang=en" if lang == "en" else "") + hash_

        ctx = {
            "s": s, "c": self.config, "lang": lang, "page_key": page_key,
            "preview": self.preview, "url": url, "link": link, "f": f,
            "html": lambda text, **more: Markup(f(text, **more)),
            "other_lang": other, "app_url": app_url,
            "other_url": (url(alt_slugs[other]) if alt_slugs else
                          link(page_key, other) if page_key in s["slugs"] else link("home", other)),
            "canonical": self.absolute(slug),
            "alternates": ({l: self.absolute(alt_slugs[l]) for l in LANGS} if alt_slugs else
                           {l: self.absolute(self.strings[l]["slugs"][page_key])
                            for l in LANGS if page_key in self.strings[l]["slugs"]}),
            "updated": UPDATED_FREE if self.free else UPDATED, "year": dt.date.today().year,
            "has_digest": self.free and bool(self.issues),
            "credits": self.credits(),
            "fragment": self.fragment_root and self.page_file(slug) == "index.html",
            "has_quiz": self.issue is not None,
            "has_search": True,
            "case_total": sum(len(m["cases"]) for m in self.case_table(lang)),
            "case_ids": " ".join(c["id"] for c in self.app_data["cases"]["cases"]),
            **extra,
        }
        html = self.env.get_template(template).render(**ctx)
        out = DIST / self.page_file(slug)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(html, encoding="utf-8")
        return out

    def legal(self, lang, key):
        name = f"{key}_free" if self.free and not self.signup else key
        src = (ROOT / "content" / "pages" / f"{name}.{lang}.html").read_text(encoding="utf-8")
        body = self.env.from_string(src).render(
            c=self.config, updated=UPDATED_FREE if self.free else UPDATED)
        return Markup(body)

    def quiz(self, lang):
        if not self.issue:
            return None
        data = self.issue["data"]
        ecg = data["ecg"]
        folder = self.issue["folder"]
        dest = DIST / "static" / "img" / "weekly" / folder.name
        dest.mkdir(parents=True, exist_ok=True)
        images = {}
        for key in ("image", "full_image"):
            name = ecg.get(key)
            if name and (folder / name).exists():
                shutil.copy2(folder / name, dest / name)
                images[key] = f"static/img/weekly/{folder.name}/{name}"
        meta = self.issue["meta"]
        return {
            "number": data.get("issue_number", 1),
            "sample": not self.issue["checked"],
            "q": ecg[lang], "images": images,
            "ecg_id": meta.get("ecg_id", "?"),
        }

    # Free site -------------------------------------------------------------
    def trainer_data(self):
        """The trainer's data as it will be published.

        With approved_only (the free launch default), only the cases Alex approved on the
        review screen go live (trainer/content/approved.json), without the layers Alex has
        not reviewed yet: profiles, profile questions and options, follow-ups, deeper
        notes, the plain labels and action cards. Lessons and the teaching marks on a case
        go live only when listed in approved.json ("lessons", "annotations").
        """
        cases = load_json(ROOT / "app" / "data" / "cases.json")
        lessons = load_json(ROOT / "app" / "data" / "lessons.json")
        nums = load_case_numbers([c["id"] for c in cases["cases"]])
        cases["cases"] = [{**c, "num": nums[c["id"]]} for c in cases["cases"]]
        if self.free:  # everything is free, so no "free" badge on one module
            cases["modules"] = [{k: v for k, v in m.items() if k != "free"} for m in cases["modules"]]
        if not self.config.get("approved_only"):
            return {"cases": cases, "lessons": lessons}
        ok = load_json(ROOT / "trainer" / "content" / "approved.json")
        ok_cases, ok_dx = set(ok["cases"]), set(ok["diagnoses"])
        ok_marks, ok_lessons = set(ok.get("annotations", [])), set(ok.get("lessons", []))
        kept = []
        for c in cases["cases"]:
            if c["id"] not in ok_cases:
                continue
            c = {k: v for k, v in c.items() if k not in ("tiers", "tier_options", "followups", "deep")}
            if c["id"] not in ok_marks:
                c.pop("annotations", None)
            missing = [o for o in c["options"] if o not in ok_dx]
            if missing:
                raise SystemExit(f"approved case {c['id']} uses unapproved diagnoses {missing}")
            kept.append(c)
        used = {o for c in kept for o in c["options"]}
        diagnoses = {k: {f: v for f, v in d.items() if f not in ("plain", "action")}
                     for k, d in cases["diagnoses"].items() if k in used}
        modules = [m for m in cases["modules"] if any(c["module"] == m["id"] for c in kept)]
        out = {**cases, "cases": kept, "diagnoses": diagnoses, "modules": modules, "tiers": []}
        live = []
        for l in lessons["lessons"]:
            if l["id"] not in ok_lessons:
                continue
            steps = []
            for st in l["steps"]:
                if st.get("type") == "cases":  # links only to cases that are live
                    st = {**st, "cases": [x for x in st["cases"] if x in ok_cases]}
                    if not st["cases"]:
                        continue
                steps.append(st)
            live.append({**l, "steps": steps})
        return {"cases": out, "lessons": {**lessons, "lessons": live}}

    def basics(self, lang):
        """The beginner course (read an ECG step by step), for the home page."""
        return [{"id": l["id"], "step": l.get("step"), "title": l["title"][lang]}
                for l in self.app_data["lessons"]["lessons"] if l.get("course") == "basics"]

    def credits(self):
        """Sources of every ECG on the site (hero strip and quiz are PTB-XL)."""
        data = self.app_data["cases"]
        used = {"ptbxl"} | {c.get("source", {}).get("dataset", "ptbxl") for c in data["cases"]}
        names = {"ptbxl": "ecg", "mimic": "mimic", "vfdb": "vfdb", "cudb": "cudb"}
        out = [data["credit"][names[k]] for k in ("ptbxl", "mimic", "vfdb", "cudb")
               if k in used and names[k] in data["credit"]]
        if any(c.get("measure") for c in data["cases"]) and "measurements" in data["credit"]:
            out.insert(1, data["credit"]["measurements"])
        return out

    def modules(self, lang):
        data = self.app_data["cases"]
        return [{"id": m["id"], "title": m["title"][lang], "blurb": m["blurb"][lang],
                 "count": sum(c["module"] == m["id"] for c in data["cases"])}
                for m in data["modules"]]

    def case_table(self, lang):
        """Published cases by module (module order), each module's cases sorted by number."""
        data = self.app_data["cases"]
        return [{"id": m["id"], "title": m["title"][lang], "blurb": m["blurb"][lang],
                 "cases": sorted(({"id": c["id"], "num": c["num"]}
                                  for c in data["cases"] if c["module"] == m["id"]),
                                 key=lambda c: c["num"])}
                for m in data["modules"]]

    def totals(self):
        data = self.app_data["cases"]
        return {"cases": len(data["cases"]),
                "dx": sum(1 for d in data["diagnoses"].values() if d.get("criteria"))}

    def az_entries(self, lang):
        """The diagnoses with an approved teaching text, A to Z in this language."""
        data = self.app_data["cases"]
        titles = {m["id"]: m["title"][lang] for m in data["modules"]}
        credit_key = {"ptbxl": "ecg", "mimic": "mimic", "vfdb": "vfdb", "cudb": "cudb"}
        first_case = {}
        for c in sorted(data["cases"], key=lambda c: (c["level"], c["id"])):
            first_case.setdefault(c["answer"], c)
        out = []
        for key, d in data["diagnoses"].items():
            if not d.get("criteria"):
                continue
            name = d["name"][lang]
            case = first_case.get(key)
            figure = None
            if case and case.get("layout") != "monitor":
                dataset = case.get("source", {}).get("dataset", "ptbxl")
                figure = {"ecg_id": case["ecg_id"], "id": case["id"], "num": case["num"],
                          "patient": patient_line(case, lang),
                          "credit": data["credit"][credit_key.get(dataset, "ecg")]}
            out.append({
                "key": key, "name": name, "tell": d.get("tell", {}).get(lang, ""),
                "criteria": d["criteria"][lang], "pitfalls": d.get("pitfalls", {}).get(lang, []),
                "slug": az_slug(name), "case": case["id"] if case else None, "figure": figure,
                "module_id": case["module"] if case else None,
                "module": titles.get(case["module"]) if case else None,
                "search": " ".join([name, key, d.get("tell", {}).get(lang, "")]),
            })
        out.sort(key=lambda e: strip_accents(e["name"]).lower())
        return out

    def index_url(self, target):
        """A site path as the search page links to it: relative to the site root, and with
        index.html on folders in the preview (which opens from plain files)."""
        path, hash_ = (target.split("#", 1) + [""])[:2]
        path, _, query = path.partition("?")
        if self.preview and (path == "" or path.endswith("/")):
            path += "index.html"
        return path + ("?" + query if query else "") + ("#" + hash_ if hash_ else "")

    def search_index(self, lang):
        """What the search page can find: diagnoses (A to Z), live lessons and live weekly ECGs.

        Never cases: no case id, finding or answer goes in here.
        """
        out = []
        if self.free:
            for e in self.az[lang]:
                out.append({"t": e["name"], "x": e["tell"],
                            "u": self.index_url(self.az_path(lang, e)), "k": "dx"})
        for l in self.app_data["lessons"]["lessons"]:
            out.append({"t": l["title"][lang], "x": l.get("summary", {}).get(lang, ""),
                        "u": self.index_url("app/" + ("?lang=en" if lang == "en" else "") + "#lesson-" + l["id"]),
                        "k": "lesson"})
        if self.free:
            for issue in self.issues:
                data = issue["data"]
                out.append({"t": data.get("subject", {}).get(lang, ""),
                            "x": data.get("preheader", {}).get(lang, ""),
                            "u": self.index_url(DIGEST_SLUGS[lang] + issue["folder"].name + "/"), "k": "digest"})
        return [e for e in out if e["t"]]

    def build_search(self, lang):
        data_dir = DIST / "static" / "data"
        data_dir.mkdir(parents=True, exist_ok=True)
        (data_dir / f"search.{lang}.json").write_text(
            json.dumps(self.search_index(lang), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        self.render("search.html", lang, "search")

    def az_confused_with(self, entry, by_key):
        """Other diagnoses that appear beside this one among the answer options of a case."""
        count = {}
        for c in self.app_data["cases"]["cases"]:
            if entry["key"] in c["options"]:
                for o in c["options"]:
                    if o != entry["key"] and o in by_key:
                        count[o] = count.get(o, 0) + 1
        ranked = sorted(count, key=lambda k: (-count[k], strip_accents(by_key[k]["name"]).lower()))
        return [by_key[k] for k in ranked[:4]]

    def az_path(self, lang, entry=None):
        return AZ_SLUGS[lang] + (entry["slug"] + "/" if entry else "")

    def build_az(self, lang):
        entries = self.az[lang]
        by_key = {e["key"]: e for e in entries}
        groups = {}
        for e in entries:
            groups.setdefault(strip_accents(e["name"][0]).upper(), []).append(e)
        letters = list(groups)
        self.render("az.html", lang, "az", groups=list(groups.items()), letters=letters)
        img_dir = DIST / "static" / "img" / "az"
        img_dir.mkdir(parents=True, exist_ok=True)
        for e in entries:
            fig = e["figure"]
            if fig:
                fig["file"] = f"static/img/az/{fig['ecg_id']}{'' if lang == 'ro' else '-en'}.svg"
                svg = ecg_svg.twelve(fig["ecg_id"], lang=lang)
                (DIST / fig["file"]).write_text(svg, encoding="utf-8")
                fig["width"], fig["height"] = re.search(r'width="(\d+)" height="(\d+)"', svg).groups()
            same_theme = [o for o in entries if o is not e and e["module_id"] and o["module_id"] == e["module_id"]]
            self.render("az_entry.html", lang, "az", out_slug=self.az_path(lang, e),
                        alt_slugs={l: self.az_path(l, self.az_by_key[l][e["key"]]) for l in LANGS},
                        e=e, letters=letters, letter=strip_accents(e["name"][0]).upper(),
                        confused=self.az_confused_with(e, by_key), same_theme=same_theme)
        return entries

    def issue_view(self, issue, lang):
        data, folder = issue["data"], issue["folder"]
        ecg = data["ecg"]
        dest = DIST / "static" / "img" / "weekly" / folder.name
        dest.mkdir(parents=True, exist_ok=True)
        images = {}
        for key in ("image", "full_image"):
            name = ecg.get(key)
            if name and (folder / name).exists():
                shutil.copy2(folder / name, dest / name)
                images[key] = f"static/img/weekly/{folder.name}/{name}"
        tip = data.get("nurse_tip", {}).get(lang)
        return {
            "number": data.get("issue_number", 1), "week": data.get("week"),
            "sample": not issue["checked"],
            "subject": data.get("subject", {}).get(lang, ""),
            "preheader": data.get("preheader", {}).get(lang, ""),
            "q": ecg[lang], "images": images, "ecg_id": issue["meta"].get("ecg_id", "?"),
            "papers_intro": data.get("papers_intro", {}).get(lang),
            "papers": [{**p[lang], "type": p.get("type", {}).get(lang, ""),
                        "citation": p.get("citation", ""), "url": p.get("url")}
                       for p in data.get("papers", []) if lang in p],
            "tip": tip,
        }

    def build_digest(self, lang):
        items = []
        for issue in self.issues:
            slugs = {l: DIGEST_SLUGS[l] + issue["folder"].name + "/" for l in LANGS}
            view = self.issue_view(issue, lang)
            self.render("digest_issue.html", lang, "digest", out_slug=slugs[lang],
                        alt_slugs=slugs, issue=view)
            items.append({**view, "slug": slugs[lang]})
        self.render("digest_index.html", lang, "digest", issues=items)

    def build(self):
        if DIST.exists():
            shutil.rmtree(DIST)
        shutil.copytree(ROOT / "static", DIST / "static",
                        ignore=shutil.ignore_patterns("data"))
        trace_json = Markup(json.dumps(self.trace, separators=(",", ":")))
        for lang in LANGS:
            if self.free:
                az = self.build_az(lang)
                basics = self.basics(lang)
                by_key = {e["key"]: e for e in az}
                # Same rule as the A to Z page's "Exersează pe acest ECG: Cazul N": the entry's
                # figure carries the number (no figure, no practice link, so no example).
                examples = sorted(({"name": by_key[k]["name"], "slug": by_key[k]["slug"],
                                    "num": by_key[k]["figure"]["num"]}
                                   for k in AZ_EXAMPLES if k in by_key and by_key[k]["figure"]),
                                  key=lambda e: strip_accents(e["name"]).lower())
                table = self.case_table(lang)
                published = sorted(self.app_data["cases"]["cases"], key=lambda c: c["num"])
                first_case = published[0] if published else None
                hero_case = next((c["num"] for c in published if c.get("ecg_id") == HERO_ECG_ID), None)
                counts = {"total": len(published), "topics": sum(1 for m in table if m["cases"]),
                          "lessons": len(basics)}
                self.render("home_free.html", lang, "home", quiz=self.quiz(lang),
                            trace_json=trace_json, case_table=table,
                            first_case=first_case, hero_case=hero_case, counts=counts,
                            de={k: ro_de(v, lang) for k, v in counts.items()},
                            az_total=len(az), az_de=ro_de(len(az), lang),
                            intro_lesson=next((b for b in basics if not b["step"]), None),
                            lesson_steps=sorted(({**b, "title": step_name(b["title"])}
                                                for b in basics if b["step"]), key=lambda b: b["step"]),
                            az_letters=sorted({strip_accents(e["name"][0]).upper() for e in az}),
                            az_examples=examples,
                            weekly_slug=(DIGEST_SLUGS[lang] + self.issues[0]["folder"].name + "/") if self.issues else "")
                self.build_digest(lang)
            else:
                self.render("home.html", lang, "home", quiz=self.quiz(lang), trace_json=trace_json)
                self.render("founding.html", lang, "founding")
            if self.signup:
                self.render("simple.html", lang, "thanks", which="thanks")
                self.render("simple.html", lang, "confirmed", which="confirmed")
            self.build_search(lang)
            self.render("about.html", lang, "about")
            self.render("sources.html", lang, "sources")
            for key in ("privacy", "terms"):
                self.render("legal.html", lang, key, which=key, body=self.legal(lang, key))
        # Cloudflare serves 404.html at whatever path was missing (/a/b/c): on the live site its
        # links and assets are rendered root-absolute (no <base>, so "#main" stays in the page). The file-based preview has no root to point at.
        self.render("simple.html", "ro", "notfound", out_slug="404.html", which="notfound",
                    root_base=not self.preview)
        if not self.free or self.config.get("pocket_guide_approved"):
            self.copy_downloads()
        self.copy_app()
        (DIST / "_headers").write_text(HEADERS)
        (DIST / "robots.txt").write_text(
            "User-agent: *\nAllow: /\nSitemap: " + self.absolute("sitemap.xml") + "\n")
        self.sitemap()

    def copy_app(self):
        """The trainer lives at /app/ (not linked from the site until the beta)."""
        shutil.copytree(ROOT / "app", DIST / "app")
        page = DIST / "app" / "index.html"
        data_dir = DIST / "app" / "data"
        html = page.read_text(encoding="utf-8").replace("ECG Compass", self.config["brand"])
        if self.preview:
            html = html.replace('data-mode="live"', 'data-mode="preview"')
        if self.free:
            html = html.replace('data-mode=', f'data-contact="{self.config["contact_email"]}" data-mode=', 1)
            html = html.replace('<meta name="robots" content="noindex">\n', "")
            if self.config.get("approved_only"):
                # Publish only the tracings of the cases and lessons that go live.
                kept = {f"{c['ecg_id']}.json" for c in self.app_data["cases"]["cases"]}
                for l in self.app_data["lessons"]["lessons"]:
                    for st in l["steps"]:
                        for f in (st, st.get("figure") or {}):
                            if f.get("ecg") is not None:
                                kept.add(f"{f['ecg']}.json")
                for f in (data_dir / "signals").glob("*.json"):
                    if f.name not in kept:
                        f.unlink()
        def rel(slug):  # a site page as the trainer (in /app/) links to it
            return "../" + self.index_url(slug)
        site_links = {l: {"home": rel(self.strings[l]["slugs"]["home"]),
                          **{k: rel(self.strings[l]["slugs"][k])
                             for k in ("privacy", "terms", "about", "sources", "az", "search") if k in self.strings[l]["slugs"]},
                          **({"digest": rel(self.strings[l]["slugs"]["digest"])} if self.free and self.issues else {})}
                      for l in LANGS}
        html = html.replace("@@SITE@@", html_lib.escape(json.dumps(site_links), quote=True))
        html = html.replace("@@TOTAL@@", str(len(self.app_data["cases"]["cases"])))
        html = html.replace("@@CREDITS@@", html_lib.escape("; ".join(self.credits()) + "."))
        # Each diagnosis with an A to Z page gets its link, as seen from /app/ (published copy only).
        cases = self.app_data["cases"]
        cases["diagnoses"] = {
            k: ({**d, "az": {l: rel(self.az_path(l, self.az_by_key[l][k])) for l in LANGS}}
                if all(k in self.az_by_key[l] for l in LANGS) else d)
            for k, d in cases["diagnoses"].items()}
        for name in ("cases", "lessons"):  # the published data, with case numbers and A to Z links
            (data_dir / f"{name}.json").write_text(
                json.dumps(self.app_data[name], ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8")
        page.write_text(html, encoding="utf-8")

    def copy_downloads(self):
        built = ROOT / "pocket-guide" / "build"
        for lang in LANGS:
            for key in ("guide_pdf", "guide_sheet_pdf"):
                target = DIST / self.strings[lang]["slugs"][key]
                src = built / Path(target).name
                if src.exists():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(src, target)

    def sitemap(self):
        keys = (["home", "az", "digest", "search", "about", "sources", "privacy", "terms"] if self.free
                else ["home", "founding", "search", "about", "sources", "privacy", "terms"])
        urls = []
        for key in keys:
            alts = "".join(
                f'<xhtml:link rel="alternate" hreflang="{l}" href="{self.absolute(self.strings[l]["slugs"][key])}"/>'
                for l in LANGS)
            for lang in LANGS:
                urls.append(f"<url><loc>{self.absolute(self.strings[lang]['slugs'][key])}</loc>{alts}</url>")
        if self.free:
            for key in self.az_by_key["ro"]:
                slugs = {l: self.az_path(l, self.az_by_key[l][key]) for l in LANGS}
                alts = "".join(f'<xhtml:link rel="alternate" hreflang="{l}" href="{self.absolute(slugs[l])}"/>'
                               for l in LANGS)
                urls += [f"<url><loc>{self.absolute(slugs[l])}</loc>{alts}</url>" for l in LANGS]
        (DIST / "sitemap.xml").write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
            'xmlns:xhtml="http://www.w3.org/1999/xhtml">' + "".join(urls) + "</urlset>\n")


HEADERS = """/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/static/*
  Cache-Control: public, max-age=604800
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--preview", action="store_true",
                    help="preview build: forms send nothing, unchecked issues allowed")
    ap.add_argument("--out", help="output folder (default: dist/)")
    ap.add_argument("--fragment-root", action="store_true",
                    help="write the root page without <html>/<head>/<body> (claude.ai preview)")
    args = ap.parse_args()
    global DIST
    if args.out:
        DIST = Path(args.out).resolve()
    site = Site(args.preview, args.fragment_root)
    site.build()
    pages = sorted(p.relative_to(DIST).as_posix() for p in DIST.rglob("*.html"))
    print(f"Built {len(pages)} pages into {DIST}")
    if site.issue is None:
        print("Note: no checked weekly issue yet, so the home page has no ECG quiz.")
    elif not site.issue["checked"]:
        print(f"Note: home page quiz uses unchecked issue {site.issue['folder'].name} (preview only).")


if __name__ == "__main__":
    main()
