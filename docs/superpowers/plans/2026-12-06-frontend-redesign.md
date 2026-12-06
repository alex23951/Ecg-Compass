# ECG Compass Frontend Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the public site and the trainer one plain, textbook-like look (approved round 4 mock), one menu, fixed case numbers, a search page and natural Romanian interface text, without changing any medical text.

**Architecture:** Restyle in place. `website/build.py` (Python + Jinja2) keeps building the static site into `dist/`; the trainer stays a hash-routed SPA in `website/app/`. A new shared stylesheet `static/css/base.css` holds tokens, type, header, footer, the margin-label row layout, links, buttons and answer rows; `site.css` and `app.css` shrink to page-specific rules. Both the site templates and `app/index.html` use the same header markup.

**Tech Stack:** Python 3 + Jinja2, plain ES modules, CSS, pytest, node:test, Playwright (preinstalled; `require('playwright')`, no install).

**Spec:** `docs/superpowers/specs/2026-12-06-frontend-redesign-design.md`. Visual reference: `/mnt/project-files/redesign/round4-mock/` (`r4.css`, `index.html`, `case.html`, `az.html`; network mount, use trailing slashes, don't search the whole folder). Published mock: https://claude.ai/artifact/4aJUeZe9VdfszRnXihQgzW

## Global Constraints

- Work in `/home/user/ecg-compass` on branch `claude/project-thread-yppk6e`. Commit after each task; messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01UT8m3R8BxX3k5ZauJ1Rz6k`.
- Never edit `website/app/data/**`, `website/trainer/content/**`, `ecg-digest/**` or `website/content/pages/**` (medical and legal text). Approved medical sentences are shown word for word.
- Do not touch `website/worker.js`, `website/functions/**`, `wrangler.jsonc` (password lock, domain).
- Colours (exact): page `#ffffff`, ink `#1d1d1d`, text `#333333`, muted `#6d6d6d`, rule `#e7e2e0`, ECG red `#c4302b`, link underline `#e2a39c`, paper pink `#fbeeeb`, ECG grid minor `#f6d8d3` / major `#e9aba3` / figure border `#efc9c3`, correct `#1b7a3a` on `#edf6ef`, wrong `#b3261e` on `#fcefee`.
- ECG red only for: logo pulse, square bullets, lesson step numbers, current nav underline, link-underline hover, focus outline.
- Type: Literata (self-hosted woff2, latin + latin-ext; roman 400 and 600, italic 400) for reading text and headings; UI font stack `-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif` for nav, buttons, labels, tables, captions, numbers (`font-variant-numeric: tabular-nums`). Body 18px/1.65 (17px under 820px); H1 40px/600 (32px under 820px).
- Layout: `.wrap` max 1120px, padding 32px (18px under 820px). Section row = 200px label column + 48px gap + text column ≤700px, 1px rule between rows; under 820px the label stacks above. ECG figures span the full `.wrap`.
- No icons in navigation, no cards, shadows, gradients, eyebrow/all-caps labels, badges. Motion only on user action; honour `prefers-reduced-motion`. Focus: `2px solid #c4302b`, offset 2px. Light theme only (remove dark theme and any theme toggle; a `monitor`-layout case keeps its monitor look inside the viewer).
- Romanian follows `website/trainer/STYLE-RO.md`, always "tu". English strings mirror Romanian structure.
- Live build (`python3 build.py`) shows only approved content; preview (`python3 build.py --preview`) shows everything. Both must build.

## Review Focus

- A first-time visitor with empty or blocked `localStorage`: home, header count and case table must render with no progress (no "Continuă" row, no ticks, count hidden), no JS error.
- A phone at 390px: header collapses to logo + Caută + Meniu, the menu opens/closes by keyboard and tap, the case ECG uses the 6×2 layout, no horizontal page scroll.
- English pages: every new string exists in `en`; header language link lands on the same page in the other language (site) or toggles language (trainer).
- A diagnosis on A–Z with no approved case: its page has no "Pe un ECG real" row and no broken image.
- Search for a diagnosis name with or without diacritics ("stemi", "fibrilatie") finds A–Z entries but never returns a case.

---

### Task 1: Shared base stylesheet, Literata fonts, contrast test

**Files:**
- Modify: `website/tools/fetch_fonts.py` (add Literata; keep Archivo, Source Sans 3 and IBM Plex Mono files the pocket guide uses)
- Create: `website/static/fonts/literata-*.woff2`, regenerate `website/static/css/fonts.css`
- Create: `website/static/css/base.css`
- Create: `website/tests/test_contrast.py`

**Interfaces:**
- Produces CSS custom properties on `:root`: `--ink --text --muted --rule --red --link-line --paper --grid --grid-major --fig-line --ok --ok-bg --bad --bad-bg --serif --sans`.
- Produces classes (used by every later task): `.wrap`, `.top` header (`.logo`, `.nav` with `a[aria-current]` underlined red, `.tools` with `[data-progress]`, `.search-link`, `.lang`, `.menu-btn` + `.menu-panel` for phones), `footer.foot`, `.row` / `.row.first` / `.label` / `.label .sub`, `.meta`, `.cap`, `ul.sq` (red square bullets), `.btn`, `.opts` + `.opt` + `.opt.right` / `.opt.wrong` + `.opt .dot` + `.opt .tag`, `.concl`, `dl.why`, `table.meas`, `.casenav` (with `a.cur`, `a.done`), `.pager`, `.figure` + `.figbar`, `.hide-m`. Take exact values from `round4-mock/r4.css`.

- [ ] **Step 1: Write `tests/test_contrast.py`**: parse `static/css/base.css` `:root` and assert WCAG contrast ≥ 4.5 for pairs (`--text`,`#fff`), (`--muted`,`#fff`), (`--ink`,`--paper`), (`--ok`,`--ok-bg`), (`--bad`,`--bad-bg`), (`--red`,`#fff`). Helper `contrast(hex1, hex2) -> float` in the test file.
- [ ] **Step 2: Run** `cd website && python3 -m pytest tests/test_contrast.py -q` → FAIL (file missing).
- [ ] **Step 3:** Add Literata (`ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400`) to `fetch_fonts.py`, run it, check the latin-ext file has ș ț Ș Ț ă â î (fontTools). Write `base.css` from the mock's rules and the Interfaces list; `@font-face` stays in `fonts.css`.
- [ ] **Step 4: Run** the test → PASS. If `--muted` fails, darken it minimally and note it.
- [ ] **Step 5: Commit** `Add shared base stylesheet and Literata`.

### Task 2: Fixed case numbers

**Files:**
- Create: `website/content/case-numbers.json` — `{"isch-01": 12, ...}` for all 64 cases
- Modify: `website/build.py` (new `load_case_numbers()`; `trainer_data()` adds `"num"` to every published case)
- Create: `website/tests/test_case_numbers.py`

**Interfaces:**
- Produces: `load_case_numbers(case_ids: list[str]) -> dict[str, int]` in `build.py` (raises `SystemExit` on a missing id, a duplicate number, or a number < 1). Every case in `dist/app/data/cases.json` has an int `num`. `Site.case_table(lang) -> list[dict]` → `[{"id": module_id, "title": str, "cases": [{"id": str, "num": int}]}]` in module order, cases sorted by `num`.

- [ ] **Step 1: Write tests**: `test_numbers_cover_all_cases` (every id in `app/data/cases.json` has a number, numbers unique); `test_approved_are_1_to_28` (the 28 ids in `trainer/content/approved.json` map to exactly 1..28, in module order of `cases.json["modules"]` then `cases.json` order: `rhythm-01`→1, `blocks-01`→6, `isch-01`→12, `tachy-01`→17, `patt-01`→23, `pace-01`→26); `test_missing_id_fails` (calling `load_case_numbers` with an unknown id raises `SystemExit`).
- [ ] **Step 2: Run** `python3 -m pytest tests/test_case_numbers.py -q` → FAIL.
- [ ] **Step 3:** Generate `case-numbers.json` once with a throwaway script: approved cases 1–28 in catalogue order, the remaining 36 cases 29–64 in catalogue order. Implement `load_case_numbers` and `case_table`; `trainer_data()` sets `num` on cases in both live and preview builds.
- [ ] **Step 4: Run** tests → PASS; `python3 build.py && python3 build.py --preview --out /tmp/prev` both succeed.
- [ ] **Step 5: Commit** `Give every case a fixed number`.

### Task 3: One header and footer for site and trainer, progress script

**Files:**
- Modify: `website/templates/base.html` (header, footer, load `base.css` before `site.css`), `website/templates/icons.html`/`macros.html` (drop unused icon use in chrome)
- Modify: `website/app/index.html` (same header markup; load `../static/css/base.css` before `css/app.css`)
- Create: `website/static/js/progress.js`
- Modify: `website/content/ro.json`, `en.json` (`nav` strings), `website/app/js/i18n.js` (nav strings), `website/app/js/main.js` (`NAV`, `renderChrome`: mark current item, update count, language button; remove nav icons, `brand_suffix`)
- Create: `website/tests/e2e_chrome.mjs`

**Interfaces:**
- Header links (RO / EN): Lecții / Lessons → `app/#learn`; Cazuri / Cases → `app/#cases`; ECG de la A la Z / ECG A to Z → A–Z index; ECG-ul săptămânii / ECG of the week → digest index (only when issues exist); count "N din M rezolvate" / "N of M solved" → `app/#progress`; Caută / Search → search page (Task 6); language: site = link to the same page in the other language, trainer = existing language button.
- `progress.js` exports nothing; on load it reads `localStorage["ecggym.trainer.v1"]` (shape in `app/js/store.js`), computes solved ids = ids with at least one answer `correct: true`, fills every `[data-progress]` with the count text from `data-tpl-one`/`data-tpl` attributes (hidden when 0), adds class `done` to every `a[data-case="<id>"]` that is solved, and unhides `[data-continue]` filling `[data-next]` with the first unsolved case link (lowest `num`). Must not throw when storage is blocked or the JSON is invalid. Total M comes from a `data-total` attribute rendered by the build.
- Trainer: `#home` and `#library` render the `#cases` view (Task 8). Brand link goes to the site home (`../` or `../en/`).

- [ ] **Step 1: Write `tests/e2e_chrome.mjs`** (Playwright, serves `dist/` with `node:http` like `e2e_forms.mjs`): at 1440px, `/` and `/app/#cases` have the same five header link texts; no `svg` inside `nav`; with empty storage `[data-progress]` is hidden; after `localStorage.setItem("ecggym.trainer.v1", JSON.stringify({answers:[{id:"isch-01",correct:true}]}))` and reload, `/` shows "1 din 28 rezolvate"; at 390px the nav is hidden, `.menu-btn` opens a panel containing the five links, Escape closes it; `/en/` header shows "ECG A to Z".
- [ ] **Step 2: Run** `python3 build.py && node tests/e2e_chrome.mjs` → FAIL.
- [ ] **Step 3:** Implement. Read `store.js` for the real answer record field names before writing `progress.js`; adjust the test fixture if they differ.
- [ ] **Step 4: Run** → PASS; `python3 tests/check_links.py` passes.
- [ ] **Step 5: Commit** `One header and footer for site and trainer`.

### Task 4: Home page

**Files:**
- Modify: `website/templates/home_free.html` (rewrite), `website/static/css/site.css` (home rules only), `website/content/free.ro.json` / `free.en.json` (`home` block), `website/build.py` (pass `case_table`, `basics`, weekly issue, A–Z letters + 3 examples)
- Create: `website/tests/e2e_home.mjs`

**Interfaces:**
- Consumes: `Site.case_table(lang)` (Task 2), header + `progress.js` (Task 3), `basics(lang)` (existing).
- Rows, in order (labels RO / EN): H1 intro sentence (no label); Continuă / Continue (`data-continue`, hidden by default); Citește un ECG pas cu pas / Read an ECG step by step (lesson 0 "Înainte de a începe…" as a line, then steps 1–8 as an `ol` with red numbers, links `app/#lesson-<id>`); Cazuri / Cases (theme | numbers table, each number `a[data-case=id]` → `app/#case-<id>`); ECG de la A la Z (letters + 3 examples from `AZ_SAMPLE`); ECG-ul săptămânii (only if an issue exists: image, one line, links); Măsurători / Measurements (link `app/#drills`).
- RO copy (exact): intro "ECG-uri reale de citit, cu interpretarea scrisă de un cardiolog cu pregătire în electrofiziologie. Gratuit și fără cont."; cases sub-label "Alegi diagnosticul, apoi citești interpretarea."; table note "Bifa arată ce ai rezolvat. Progresul rămâne doar în acest browser."; continue "Ai rezolvat {n} din {total} de cazuri. Următorul este {link}." Remove the old hero, feature cards, eyebrows and hero trace from the free home.

- [ ] **Step 1: Write `tests/e2e_home.mjs`**: `/` has exactly one `h1`; row labels in order [Citește un ECG pas cu pas, Cazuri, ECG de la A la Z, Măsurători] (plus ECG-ul săptămânii when present); the cases table has 28 links whose text is 1..28; link "12" points to `app/#case-isch-01`; `[data-continue]` hidden with empty storage; no element with class `card`, `eyebrow` or `hero`; no horizontal scroll at 390px (`scrollWidth <= innerWidth`).
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement. **Step 4: Run** → PASS, plus `check_links.py`.
- [ ] **Step 5: Commit** `Rebuild the home page in the new style`.

### Task 5: ECG de la A la Z: index + one page per diagnosis

**Files:**
- Modify: `website/templates/az.html` (index), `website/build.py` (`build_az` writes index + entry pages; slugs; figure SVGs)
- Create: `website/templates/az_entry.html`, `website/tools/ecg_svg.py` (port of `/tmp/design/tools/ecgsvg.py`; if that file is gone, write it: reads `app/data/signals/<ecg_id>.json` base64 int16 µV, fs from file, -32768 = gap; draws 3×4 at 2.5 s per column + DII 10 s, calibration pulse, lead labels DI/DII/DIII/aVR/…, grid colours from Global Constraints, path step 4 samples)
- Create: `website/tests/test_az.py`

**Interfaces:**
- `az_slug(name: str) -> str`: accent-free lowercase, non-alphanumerics → `-`, trimmed (`"STEMI inferior acut"` → `stemi-inferior-acut`). Entry URL: `ecg-a-z/<slug>/` (RO), `en/ecg-a-z/<slug>/` (EN), alternates link the two languages of the same key.
- `ecg_svg.twelve(ecg_id: int, px_mm: float = 3.0) -> str` (SVG string). Written to `dist/static/img/az/<ecg_id>.svg`, used with `loading="lazy"`, `width:100%`.
- Entry rows: H1 name + lead (`tell`); Criterii ECG (`criteria`, `ul.sq`); Capcane (`pitfalls`, only if any); Pe un ECG real (only if the diagnosis has an approved case: figure + caption = patient line + source credit + "Exersează pe acest ECG: Cazul N" linking `app/#case-<id>`); Se confundă cu (other diagnoses that share a case's options with this one, name linked + `tell`, max 4, only those with A–Z pages); În aceeași temă (other A–Z entries whose first case is in the same module). Margin of the first row: link back to the index + letter list.
- Index: letters row, then per letter a `ul` of names linked to entry pages, and the existing accent-insensitive filter box kept.

- [ ] **Step 1: Write `tests/test_az.py`**: `az_slug` cases (above, plus "BAV gradul II tip Mobitz I (Luciani-Wenckebach)" → `bav-gradul-ii-tip-mobitz-i-luciani-wenckebach`); after a live build, `dist/ecg-a-z/stemi-inferior-acut/index.html` exists, contains every criteria sentence of `STEMI_INF` verbatim, contains `Cazul 12`, and its `img` file exists; every entry page in `dist/ecg-a-z/*/` has one `h1`; an entry with no approved case has no `<figure>`.
- [ ] **Step 2: Run** `python3 -m pytest tests/test_az.py -q` → FAIL. **Step 3:** implement. **Step 4:** PASS; `check_links.py` passes; sitemap includes entry pages.
- [ ] **Step 5: Commit** `A–Z: one page per diagnosis`.

### Task 6: Search page

**Files:**
- Create: `website/templates/search.html`, `website/static/js/search.js`
- Modify: `website/build.py` (`search_index(lang) -> list[dict]`, writes `dist/static/data/search.<lang>.json`; renders search page at slug `cauta/` RO and `en/search/` EN; add `search` to `slugs` in `content/ro.json`/`en.json`)
- Create: `website/tests/test_search.py`, extend `tests/e2e_chrome.mjs` with one search check

**Interfaces:**
- Index entries: `{"t": title, "x": text, "u": url_relative_to_site_root, "k": "dx"|"lesson"|"digest"}`. Sources: A–Z entries (name, tell; url = entry page), live lessons (title; url `app/#lesson-<id>`), live digest issues (subject; url = issue page). No case ids, no case findings, no `"k": "case"`.
- `search.js`: on input, accent-insensitive, case-insensitive match of all words against `t + " " + x`; shows up to 30 results as a list grouped by kind (RO headings "Diagnostice", "Lecții", "ECG-ul săptămânii"); empty state "Nimic găsit pentru „{q}”. Încearcă alt cuvânt sau caută în ECG de la A la Z." with a link. Reads `?q=` on load.

- [ ] **Step 1: Write `tests/test_search.py`**: index has ≥ 1 entry of kind dx and lesson; no entry has `k == "case"`; no entry text contains any case id from `cases.json`; the STEMI_INF entry url ends with `ecg-a-z/stemi-inferior-acut/`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement; e2e: typing "fibrilatie" lists "Fibrilație atrială".
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `Add search`.

### Task 7: Remaining site pages in the new style

**Files:**
- Modify: `website/templates/digest_index.html`, `digest_issue.html`, `legal.html`, `simple.html` (thanks, confirmed, 404), `founding.html`/`home.html` (paid-launch pages: they must still build when `free_launch` is false; restyle to rows only where they share `base.html`), `website/static/css/site.css` (delete all rules no longer used)
- Create: `templates/about.html` + `templates/sources.html` with slugs `despre/` + `surse-ecg/` (RO), `en/about/` + `en/ecg-sources/` (EN): "Despre" carries the existing home "who"/about/FAQ strings moved unchanged from `free.*.json`; "Sursele ECG-urilor" lists `credits` (existing `Site.credits()`).

- [ ] **Step 1:** Extend `tests/check_links.py` run plus a pytest `tests/test_pages.py`: every built `.html` in `dist/` (live and preview) has exactly one `h1`, links `base.css`, has no `class="eyebrow"`, `class="card"` or `<svg class="icon`, and the footer links Despre, Sursele ECG-urilor, Confidențialitate, Contact (EN equivalents).
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement (digest issue: margin rows "ECG-ul", "Studiile săptămânii", "Pentru asistenți" for the nurse tip; images full width).
- [ ] **Step 4: Run** → PASS for both builds. **Step 5: Commit** `Digest, legal and other pages in the new style`.

### Task 8: Trainer: Cazuri view and routes

**Files:**
- Modify: `website/app/js/main.js` (new `viewCases()`, route `cases`; `home`/`library` → `viewCases`; profile check moves into `viewCases` like `viewHome` today), `website/app/js/i18n.js`, `website/app/css/app.css`
- Create: `website/tests/e2e_trainer.mjs`

**Interfaces:**
- `#cases` rows: Continuă (same rule as home: due count + next new case; buttons "Recapitulează (N)" → `#practice` session of due cards, "Caz nou" → new-cases session; hide each when 0); Cazuri: theme table, numbers link `#case-<id>`, solved shown muted with ✓; in preview, a "Toate profilurile" toggle keeps the existing `showAll` behaviour. Practising one module stays reachable: the theme name links `#practice-<module>`.
- Remove `viewHome` and `viewLibrary` bodies once nothing calls them.

- [ ] **Step 1: Write `tests/e2e_trainer.mjs`** (first block): `/app/#cases` (live build) shows 28 case links 1..28; `/app/#home` and `/app/#library` render the same view; "Ischemie și infarct" links to `#practice-ischaemia`; no element with class `icon` in `main`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5: Commit** `Trainer: Cazuri view replaces home and library`.

### Task 9: Trainer: case screen in the margin layout

**Files:**
- Modify: `website/app/js/main.js` (`caseScreen`, `explainParts`, `rateRow`, `followups`, `readTable` markup), `website/app/css/app.css`, `website/app/js/i18n.js`
- Extend: `website/tests/e2e_trainer.mjs`

**Interfaces:**
- Consumes `c.num` (Task 2), base classes (Task 1).
- Layout: first row: margin = module title + `.casenav` (that module's case numbers, current `a.cur`, solved `a.done`); main = `h1` "Cazul {num}" (EN "Case {num}"), `.meta` = patient line + "ECG în 12 derivații, 25 mm/s, 10 mm/mV." (monitor-layout cases: their existing strip description). Then the viewer full width with its existing tools (compas, zoom, 12-lead button) in `.figbar`, source caption right. Rows: Întrebarea (label hidden under 820px) = `h2` question + `.opts` (4 `.opt` buttons with `.dot`, keyboard 1–4/a–d kept, no visible letters); hint line. After answering (rows not in the DOM before): Interpretare (rhythm line, numbered findings list wired to `onFinding` as today, `.concl` "Concluzie." + takeaway); De ce nu celelalte (`dl.why`: every option except the answer, name + its `tell`; the chosen wrong option first, labelled "Răspunsul tău"); follow-up questions row when the profile has any (existing behaviour: they come before the explanation rows and hide them until answered); Măsurători (`table.meas` from `readTable`); Mai în detaliu (`deep`, when present); Cum ți-a mers? (correct and not a retry: Greu / Bine / Ușor; otherwise one "Următorul" button) ; pager in study mode ("‹ Cazul {n}", "Toate cazurile", "Cazul {n} ›" within the module).
- Remove: level tag, fit tag, `cs-letter`, verdict icon.

- [ ] **Step 1: Extend e2e**: `/app/#case-isch-01` h1 is "Cazul 12"; before answering there is no "Interpretare" text; clicking "STEMI inferior acut" adds class `right` to it and shows labels [Interpretare, De ce nu celelalte, Măsurători, Cum ți-a mers?]; the takeaway sentence of isch-01 appears verbatim inside `.concl`; pressing "1" on a fresh case selects the first option; at 390px the viewer image/canvas is ≤ 390px wide and the page has no horizontal scroll; a wrong pick shows "Răspunsul tău" in `dl.why`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement. **Step 4:** PASS; existing `npm test` passes.
- [ ] **Step 5: Commit** `Trainer: case screen in the new layout`.

### Task 10: Trainer: lessons, drills, progress, profile, session end, review

**Files:**
- Modify: `website/app/js/main.js` (`viewLearn`, `viewLesson` and its step helpers, `viewDrills`, `viewDrill`, `viewProgress`, `viewProfile`, `sessionDone`; `viewReview` only so it stays usable), `website/app/css/app.css` (delete the old card/icon/dark-theme rules)
- Extend: `website/tests/e2e_trainer.mjs`

**Interfaces:**
- Lecții: rows "Citește un ECG pas cu pas" (basics, numbered) and "Cursul complet" (full course list, when live); done lessons muted with ✓. Lesson page: margin = course + step list; main = h1, paragraphs, figures full width, checks as `.opts`, "Pasul următor" button.
- Progres: rows Cazuri (solved / total, per theme), Lecții (done / total), Măsurători (drill counts), Profilul tău (current profile + "Schimbă" → `#profile`; only when profiles are live), Datele tale ("Progresul rămâne doar în acest browser." + existing reset if any).
- Profile choice ("Cine ești?") as `.opts` rows; drills and session-end use rows and `.btn`.

- [ ] **Step 1: Extend e2e**: `#learn` lists 8 numbered steps; `#lesson-basics-rhythm` has one h1 and a figure; `#progress` shows "0 din 28" with empty storage; `#drills` loads with no console error; preview build `#profile` lists six options.
- [ ] **Step 2: Run** → FAIL. **Step 3:** implement. **Step 4:** PASS; `app.css` has no `prefers-color-scheme: dark` and no `data-theme`.
- [ ] **Step 5: Commit** `Trainer: lessons, drills and progress in the new style`.

### Task 11: Natural Romanian (and English) interface text

**Files:**
- Modify: `website/app/js/i18n.js`, `website/content/ro.json`, `free.ro.json`, `en.json`, `free.en.json`
- Create: `website/trainer/UI-COPY-2026-12.md` (table: key, old RO, new RO; for Alex's information)
- Create: `website/tests/test_copy.py`

**Interfaces:**
- Fixed replacements: "Antrenor" badge removed; "stăpânite/Stăpânit" → "învățate/Învățat"; "Nou la ECG? Începe aici" → "Ești la început? Pornește de aici"; "Voltaj" → "Amplitudine"; "Mergi la cadrul {i}" → "Arată cadrul {i}"; the "Specialitatea casei" tag is removed (no badges); "Din nou" rating removed (Task 9). Every other string: rewrite where it reads like a translation, keep it where it already sounds natural; "tu" everywhere; no exclamation marks; buttons are verbs.

- [ ] **Step 1: Write `tests/test_copy.py`**: none of `["Antrenor", "stăpân", "Nou la ECG", "Voltaj", "Mergi la cadrul", "Specialitatea casei", "dumneavoastră", "Din nou"]` appears in `i18n.js` RO strings or the RO JSON files; every key in `STRINGS.ro` exists in `STRINGS.en` and vice versa (parse with a node one-liner via `subprocess`).
- [ ] **Step 2: Run** → FAIL. **Step 3:** rewrite; write `UI-COPY-2026-12.md`. **Step 4:** PASS, all e2e still pass (update expected texts only where this task changed them).
- [ ] **Step 5: Commit** `Natural Romanian interface text`.

### Task 12: Verification, preview, pull request

**Files:**
- Create: `website/tests/check_data_unchanged.sh` (`git diff --exit-code origin/main -- website/app/data website/trainer/content website/content/pages ecg-digest`)
- Create: `website/tests/screens.mjs` (Playwright: 390px and 1440px screenshots of `/`, `/en/`, A–Z index + `stemi-inferior-acut`, search, digest issue, `/app/#cases`, `#case-isch-01` before and after answering, `#learn`, a lesson, `#drills`, `#progress`; writes to `/mnt/project-files/redesign/screens/`)

- [ ] **Step 1: Run** `bash tests/check_data_unchanged.sh` → exit 0.
- [ ] **Step 2: Run** all tests: `python3 -m pytest tests -q`, `npm test`, `node tests/e2e_chrome.mjs`, `node tests/e2e_home.mjs`, `node tests/e2e_trainer.mjs`, `python3 tests/check_links.py` for live and preview builds → all pass.
- [ ] **Step 3:** Keyboard walk (Tab through header, menu, a case answer, rating) and screen review of every screenshot against the mock; fix what's off.
- [ ] **Step 4:** Build the preview (`python3 build.py --preview --out /home/user/preview-dist`) and publish it as a private artifact (multi-file upload of the built folder).
- [ ] **Step 5:** Push, open the PR (body starts with the project attribution lines, before/after screenshots, test results, list of Claude's calls), assign and request review from `alex23951`.
