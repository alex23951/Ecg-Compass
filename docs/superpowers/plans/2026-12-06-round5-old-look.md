# Round 5 (old look without AI tells) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the whole site and trainer (branch of PR #10) to the approved round-5 mock and remove every sentence about the author.

**Architecture:** Keep PR #10's build (website/build.py, Jinja templates), data and trainer behaviour (website/app/js/main.js). Replace the round-4 CSS (static/css/base.css shared by site and trainer, static/css/site.css, app/css/app.css) with the mock's tokens and components, and rewrite page markup from round-4 margin-label rows to the mock's stacked sections, panels, tiles and number squares.

**Tech Stack:** Python 3 + Jinja2 static build, vanilla JS SPA, CSS. Tests: pytest (website/tests), node unit tests (`npm test`), Playwright e2e scripts (tests/e2e_chrome.mjs, e2e_home.mjs, e2e_trainer.mjs; ESM, `createRequire(import.meta.url)` then `require("playwright")`; never `npm install`/`playwright install`), `python3 tests/check_links.py dist`, `bash tests/check_data_unchanged.sh`.

**Spec:** docs/superpowers/specs/2026-12-06-round5-old-look-design.md (read it first). Mock: docs/superpowers/specs/2026-12-06-round5-mock/ (r5.css, index.html, case.html, screenshots).

## Global Constraints

- Values (colours, radius, sizes, fonts) come verbatim from `docs/superpowers/specs/2026-12-06-round5-mock/r5.css`.
- Figtree only, self-hosted: restore `website/static/fonts/figtree-normal-latin.woff2` and `figtree-normal-latin-ext.woff2` from `origin/main` (`git show origin/main:website/static/fonts/<f> > website/static/fonts/<f>`); update `static/css/fonts.css` and `tools/fetch_fonts.py`; delete the Literata files and rules once nothing uses them. Keep the IBM Plex files (pocket guide).
- No eyebrow labels, icon badges, pills/chips, check-mark lists, "→" on buttons or links, "beta" tags, `box-shadow`, gradient washes, dark panels, `text-transform: uppercase`. (ECG grid patterns are not washes.)
- Romanian per website/trainer/STYLE-RO.md, always „tu”. English uses "practice/practiced/practicing". No owner name in anything shipped, including code comments.
- Locked paths unchanged beyond what tests/check_data_unchanged.sh allows: website/app/data/**, website/trainer/content/**, website/content/pages/**, ecg-digest/**. Never touch website/worker.js, website/functions/**, wrangler.jsonc.
- Credits under every ECG; the footer credits line on every page.
- Light theme only. Must work at 390px and 1440px; visible keyboard focus; `prefers-reduced-motion` respected.
- Live build `python3 build.py` (approved content only) is what the e2e suites assert; preview build `python3 build.py --preview --out DIR` must also build and pass check_links.
- Commits end with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01UT8m3R8BxX3k5ZauJ1Rz6k`
- No feature or behaviour may be lost: every existing e2e/pytest behaviour check keeps passing (selectors and expected labels may change to the new markup; the behaviour each check proves must stay checked).

## Review Focus

- Phone width (390px): header menu, toolbar wrapping, answer tiles one column, number squares wrapping, no horizontal scroll on any page.
- Returning visitor: header count, filled number squares, next-case outline and the hero "Continuă" box all agree; broken or blocked localStorage shows the first-visit state with no script error.
- Trainer case screen before answering: no tile, verdict, mark or explanation leaks the answer; "Evidențiază derivațiile" and "Marcaje" stay disabled until answered.
- A case whose diagnosis has no A to Z text: no empty Criterii/Capcane panels, no dead link.
- English pages: every new string exists in both languages (key parity test) and reads naturally.

---

### Task 1: Shared look, header, footer, about-me removal

**Files:** website/static/css/base.css (rewrite), website/static/css/fonts.css, website/static/fonts/*, website/tools/fetch_fonts.py, website/templates/base.html, website/templates/chrome.html, website/app/index.html (same header markup), website/app/js/main.js (renderChrome only, if header markup changes), website/content/free.ro.json, free.en.json, ro.json, en.json, website/tests/test_copy.py (new checks), website/tests/e2e_chrome.mjs.

**Interfaces — Produces:** base.css classes later tasks use: `.wrap`, `.btn`, `.btn.quiet`, `.btn.sm`, `.panel`, `.pair` / `.pair.even`, `.section`, `.section.tint`, `.section-head`, `.nums a` (+ `.done`, `.next`, `.cur`), `.letters`, `.steps` (circled numbers), `.faq` (details), `.small`, `.credit`, `.answers`/`.answer` (+ `.k`, `.tag`, `.right`, `.wrong`), `.seg` (segmented buttons with `aria-pressed`), `.meas`, `.concl`, `ul.dots`, `.rows` (bordered list rows, for A–Z lists and "De ce nu celelalte"). Exact look from r5.css.

- [ ] Fonts: restore Figtree from origin/main, rewrite fonts.css to Figtree (400–800, latin + latin-ext ranges as in r5.css), update fetch_fonts.py, remove Literata files/rules.
- [ ] Rewrite base.css with r5.css tokens and the components above; delete round-4 rules (margin-label `.row`/`.label`, `ul.sq`, serif rules). Site-only page rules go in site.css (Tasks 2–3), trainer-only in app.css (Tasks 4–5); keep both files loading so pages don't break mid-plan.
- [ ] Header and footer markup per spec (site templates and app/index.html stay identical). Search field look: a link styled as an input with the magnifier icon and „Caută un diagnostic” / "Search diagnoses" (icon-only below 960px). Language button bordered. Phones: menu panel keeps working (progress.js `setupMenu`).
- [ ] About-me removal: apply the exact replacements in the spec's "About-me removal" section (RO + EN, free and parked strings). Add `test_no_author_lines` in tests/test_copy.py: no "electrofiziolog", "electrophysiolog", "cardiolog" in content/*.json, templates/*.html, app/js/i18n.js except keys starting `review_`; and `test_no_ai_tells`: no `text-transform:\s*uppercase`, `box-shadow`, `linear-gradient` in static/css/*.css and app/css/app.css; no "→" in templates, content/*.json or i18n.js.
- [ ] Update e2e_chrome.mjs for the new header/footer markup; every behaviour it checks stays checked.
- [ ] Run: `python3 build.py && python3 -m pytest -q tests && npm test && node tests/e2e_chrome.mjs && python3 tests/check_links.py dist && bash tests/check_data_unchanged.sh` — all pass (e2e_home/e2e_trainer may fail on layout selectors until Tasks 2–5; note which).
- [ ] Commit: "Round 5: Figtree, shared look, header and footer; remove author lines".

### Task 2: Home page

**Files:** website/templates/home_free.html, website/build.py (home context only), website/static/css/site.css, website/static/js/progress.js, website/static/img/hero-ecg.svg (copy of docs/superpowers/specs/2026-12-06-round5-mock/hero-strip.svg), website/content/free.ro.json + free.en.json (new home keys), website/tests/e2e_home.mjs, website/tests (pytest home checks if any).

**Interfaces — Consumes:** Task 1 classes. `case_table(lang)` already returns `{id, title, blurb, cases:[{id,num}]}`. `az_examples` exists; extend to 6 entries each with `name`, `slug`, `num` (first case number, same rule as the A–Z page's "Exersează pe acest ECG").

- [ ] Template per spec "Home" and mock index.html (minus "Cine scrie cazurile"). New strings (RO from the mock, EN natural equivalents): hero title, lead, „Începe cu primul caz”, „Lecții pentru începători”, privacy line (existing), continue text + „Continuă cu cazul {num}” + „Toate cazurile”, cases heading/intro „{total} de cazuri în {n} teme. Alegi un număr, citești ECG-ul, răspunzi, apoi vezi interpretarea completă.” (Romanian number agreement: use „de” only from 20 up, as STYLE-RO says), cases note, beginners heading/intro, „Începe cu prima lecție”, „Toate lecțiile”, beat caption, A–Z intro, „Toate cele {n} diagnostice”, „Cazul {n}”, measurements line + button, „Pentru cine” text, education-only line, FAQ (existing `about.faq`).
- [ ] Hero ECG: `<figure>` with static/img/hero-ecg.svg, caption „Cazul 1: DI, DII și V1, 25 mm/s, 10 mm/mV” and credit „PTB-XL, înregistrarea 33, CC BY 4.0” (EN equivalents); the first case link uses the first published case.
- [ ] Beat diagram: inline SVG from origin/main `website/templates/home_free.html` (the `start-beat` svg), labels with rx 5, styled per r5.css `.beat`.
- [ ] progress.js: number squares get `.done` when solved; when n > 0 the lowest unsolved gets `.next`; the hero shows the continue box (with the next case) instead of the first-visit buttons. Blocked/broken storage: first-visit state, no error.
- [ ] Update e2e_home.mjs: hero, topic rows with blurbs, squares/ticks/next outline, continue box, letters, examples with case numbers, FAQ toggles, phone layout no horizontal scroll.
- [ ] Run the Task 1 command plus `node tests/e2e_home.mjs` — pass.
- [ ] Commit: "Round 5: home page".

### Task 3: Other site pages

**Files:** website/templates/az.html, az_entry.html, about.html, search.html, sources.html, simple.html, legal.html, digest_index.html, digest_issue.html, macros.html (if used), website/static/css/site.css, website/content/free.*.json (new keys only if needed), website/tests (pytest page checks), e2e files touching these pages.

- [ ] Restyle each page to stacked sections with Task 1 components, per spec "Pages". A–Z index: letters as squares, search input, entries as `.rows` with name and "Cazul N". A–Z entry: name h1, tell line, figure + credit, Criterii ECG | Capcane as `.pair.even` panels, look-alikes and same-theme as `.rows`, primary button "Exersează pe acest ECG: Cazul N". About: lead, Pentru cine paragraph, FAQ. 404 included.
- [ ] Run: build (live and `--preview --out /tmp/pv`), pytest, check_links on both, e2e_chrome, e2e_home — pass.
- [ ] Commit: "Round 5: A to Z, about and other pages".

### Task 4: Trainer case screen and case list

**Files:** website/app/js/main.js (cases view, case screen, practice session screen), website/app/js/ecg.js (overlay colours only), website/app/js/i18n.js (new/changed UI strings, RO+EN), website/app/css/app.css, website/tests/e2e_trainer.mjs.

**Interfaces — Consumes:** Task 1 classes; existing data (`DATA.cases`, `DATA.diagnoses[*].criteria/pitfalls/az`, `solvedSet()`), existing viewer controls and their handlers.

- [ ] Cases view: topic rows like the home page (title, blurb, squares with solved/next state) + measurements row.
- [ ] Case screen per spec and mock case.html: crumbs, h1 + meta, viewer with the segmented toolbar (map every existing control: zoom in/out/fit, gain, calipers off/time/amplitude, highlight leads, marks; none lost), credit, question + answer tiles with letter discs and state tags, verdict line, then the after-answer blocks in the spec's order, keeping profile gating and SRS rating behaviour unchanged.
- [ ] Overlay colours: finding badges and lead highlight boxes blue `#1d4ed8`, calipers `#6d28d9`.
- [ ] Practice session screen uses the same case layout (session count + „Ieșire” instead of crumbs; no topic shown in mixed sessions).
- [ ] Update e2e_trainer.mjs: all current behaviour checks pass with the new markup (labels list, A–Z link, criteria/pitfalls present, marks toggle, calipers, gain, zoom, rating, next case, report link, phone width).
- [ ] Run: build, pytest, npm test, e2e_trainer, e2e_chrome — pass.
- [ ] Commit: "Round 5: trainer case screen and case list".

### Task 5: Trainer lessons, drills, progress, profile, review

**Files:** website/app/js/main.js (those views), website/app/js/diagrams.js (colours only if needed), website/app/css/app.css, website/app/js/i18n.js, website/tests/e2e_trainer.mjs.

- [ ] Restyle learn list, lesson view (figures, check questions as answer tiles, calipers exercise with the segmented toolbar), drills, progress (topic rows with squares; lessons done), profile picker (answer-tile style options), review tool (preview only) with Task 1 components; no margin labels.
- [ ] Run the full suite: build live + preview, pytest, npm test, all three e2e, check_links on both builds, check_data_unchanged — pass.
- [ ] Commit: "Round 5: lessons, drills, progress and profile".
