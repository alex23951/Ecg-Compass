# ECG Compass frontend redesign: design

Date: 2026-12-06. Owner: Alex (approves). Thread: "Redesign the ECG Compass frontend".
Approved look: round 4 mock, https://claude.ai/artifact/4aJUeZe9VdfszRnXihQgzW
(sources: /mnt/project-files/redesign/round4-mock/).

## Why

Alex wants the site to look made by a person, not by AI: sleek, plain, easy to use, with Romanian
that sounds natural. Two rounds were rejected: round 1 (hero + sections + cards) as "AI slop", round 2
(tape, handwriting, stamps, desk objects) as "ads, overdesigned". Alex pointed at LITFL as the closest
feel, then said the LITFL-like mock was "too identical to LITFL". Round 4 (own type, colour and layout,
LITFL's plainness) was approved: "Ok i like it".

## Goals

- One look across the public site (`templates/`, `static/css/site.css`) and the trainer (`app/`).
- One navigation everywhere: Lecții, Cazuri, ECG de la A la Z, ECG-ul săptămânii; right side: progress
  count (links to Progres), Caută, EN/RO. Phone: logo + Caută + Meniu.
- Simple flows: a case shows the ECG and the question first; answering reveals the rest.
- Romanian interface text rewritten to sound natural (STYLE-RO.md, "tu"); English kept in step.

## Non-goals

- No change to medical content: cases, diagnoses, lessons, profiles' texts, digest issues, A–Z texts
  stay word for word. Data files under `app/data/` and `trainer/content/` are not edited.
- No comments on cases (Wave-Maven style) yet; noted as a later feature.
- No changes to the password lock, worker, domain, legal texts' content, pocket guide PDF, or the
  parked paid/sign-up code (keep it working, restyle only if it shares templates).

## Anti-goals (would be a failure even if it works)

- Anything that reads as a template or an ad: hero banners, slogans, icon cards, eyebrow labels,
  gradients, shadows, badges, decorative props, stock-like illustration.
- Looking like a copy of LITFL (system-font-only, grey header band, blue links, grey accordion bars,
  right sidebar).
- Changing what an approved medical sentence says.

## Approaches considered

1. **Restyle in place (chosen).** Keep `build.py` + Jinja templates for the site and the hash-routed SPA
   for the trainer. Replace the design tokens, fonts and CSS; rework template and view markup to the
   new layout; merge the navigation; rewrite UI strings. Keeps every feature, the data, saved progress
   (`localStorage` key `ecggym.trainer.v1`) and URLs.
2. Static page per case from `build.py` (`/cazuri/12/`), SPA only for sessions. Better for sharing and
   search, but duplicates case logic and the site is password-locked for now. Later, if wanted.
3. Rewrite in a framework. More risk, no gain for Alex.

## The design system

- Type: Literata (serif, self-hosted woff2, latin + latin-ext, 400, 600, italic 400) for reading text
  and headings; the system UI font for navigation, buttons, labels, tables, captions and numbers.
  Body 18px/1.65 (17px on phones). H1 40px/600 (32px phones). Remove Figtree/Plex from the site and
  trainer; keep the files the pocket guide PDF needs.
- Colour: page #ffffff; ink #1d1d1d; text #333; muted #6d6d6d; rules #e7e2e0; ECG red #c4302b used only
  for the logo, square bullets, step numbers, current nav item and link-underline hover; link underline
  #e2a39c 1px; ECG-paper pink #fbeeeb for the "Concluzie" block; ECG grid #efc9c3/#e9aba3; correct
  #1b7a3a on #edf6ef; wrong #b3261e on #fcefee. Check every text pair for WCAG AA.
- Dark mode: dropped for now (the old one followed the system). Light only, unless trivial to keep.
- Layout: max width 1120px. "Textbook margin": each section is a row with a 200px label column (sans,
  600) and a text column up to 700px; rows separated by 1px rules. ECG figures span the full width.
  On phones the label sits above its text.
- Logo: the 1 mV calibration pulse in ECG red + "ECG Compass" in Literata 600.
- No icons in navigation or cards. Motion only where the user acts (answer reveal); respect
  `prefers-reduced-motion`. Visible focus (2px red outline).

## Pages

- **Home (`/`, `/en/`)**: one-sentence intro as H1; rows: Continuă (only when there is progress),
  Citește un ECG pas cu pas (the 9 basics lessons, steps numbered 1–8), Cazuri (table: theme | case
  numbers, ticks for solved), ECG de la A la Z (letters + examples), ECG-ul săptămânii (strip + one line),
  Măsurători. Progress on the site home is read from the trainer's `localStorage` by a small script.
- **Case (trainer `#case-<id>` and practice sessions)**: margin shows the module and its case numbers;
  H1 "Cazul N", meta "Femeie, 67 de ani. ECG în 12 derivații, 25 mm/s, 10 mm/mV."; ECG full width
  (3×4 + DII on desktop, 6×2 on phones), tools under it (compas, mărește), source caption; question
  with answer rows; after answering: Interpretare (findings + Concluzie block), De ce nu celelalte,
  follow-up questions for the profile, Măsurători, Mai în detaliu, "Cum ți-a mers?" (Nu știam / Greu /
  Bine / Ușor), previous / all cases / next.
- **Case numbers** (Claude's call): a committed map `website/content/case-numbers.json` (id → number).
  The 28 cases approved today get 1–28 in catalogue order (module order, then order in `cases.json`);
  the other current cases get 29 onward in the same order. A case never changes number; a new case gets
  the next free number. `build.py` fails if a case has no number or two cases share one. Gaps on the live
  site are fine.
- **Cazuri (trainer list, replaces Bibliotecă and Antrenament on the menu)**: the same theme table, plus
  "Recapitulare" (due cases, the spaced-repetition session) and "Caz nou" (new cases session).
- **Lecții**: list as on home; lesson pages use the margin layout, figures full width, checks as
  answer rows.
- **ECG de la A la Z**: index with letters; each diagnosis as in the mock (Pe scurt, Criterii ECG,
  Capcane, Pe un ECG real, Se confundă cu, În aceeași temă). Diagnoses without a figure skip that row.
- **Caută** (Claude's call): a small search page fed by an index that `build.py` writes: diagnoses
  (A–Z names and short descriptions), lessons and digest issues, in the page's language. Cases are never
  searchable by diagnosis, so a search can't give away an answer; a case is found by its number.
- **Live vs preview** (unchanged rule): the live site shows only approved content, so profile questions,
  follow-up questions and "Mai în detaliu" appear only where Alex has approved them. Rows with nothing to
  show are left out.
- **Măsurători (drills), Progres, profile choice, ECG-ul săptămânii, legal pages, 404**: same system.
  The profile question ("Cine ești?") stays on first visit; changing it lives on Progres.

## Romanian copy

Rewrite every interface string in `app/js/i18n.js`, `content/ro.json`, `content/free.ro.json` to sound
like a Romanian hospital, not a translation (known calques: "Antrenor" badge, "Specialitatea casei",
"stăpânite", "Din nou/Greu/Bine/Ușor", "Nou la ECG?", "Voltaj", "Mergi la cadrul"). English strings
follow the same structure. Medical text is untouched; if a UI string sits inside approved text, list it
in `website/trainer/TU-CHANGES.md`-style file for Alex instead of changing it silently.

## Checks before the PR

- `python build.py` passes; `tests/check_links.py`; node tests in `tests/`.
- A script proves no medical data changed (data files byte-identical to main).
- Playwright screenshots at 390px and 1440px of home, case (before/after answer), lesson, A–Z, drills,
  progress, digest; keyboard walk through a case; contrast check of all colour pairs.
- One PR from `claude/project-thread-yppk6e`, with before/after screenshots and a private preview
  artifact; password lock untouched. Alex approves; merging to main deploys.

## Left to the builder (Claude's calls)

Already decided by Claude: case numbers and search (above); "rezolvat" means answered correctly at least
once; one page per diagnosis on A–Z; the about/FAQ text moves unchanged to a "Despre" page and ECG
credits to "Sursele ECG-urilor"; the trainer's own home becomes the Cazuri page.


Exact spacing, phone menu behaviour, how the trainer's existing components (calipers, zoom, lead
highlights, finding marks, follow-ups, drills) map onto the new markup, file layout of the new CSS,
and the wording of new interface strings within the rules above.
