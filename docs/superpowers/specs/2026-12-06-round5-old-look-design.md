# Round 5: the old look, without the AI tells (design)

Date: 2026-12-06. Supersedes the visual part of `2026-12-06-frontend-redesign-design.md` (round 4). The non-visual work of PR #10 stays (case numbers, one nav for site and trainer, search, A to Z pages, criteria on the case page, wording, solved counts, the "fix all" word changes).

## Intent

After seeing round 4 built, the site owner said: "Honestly i like the before more it seems more user friendly. Can you make it look less ai generated". They picked "Old look, keep new features", approved the round-5 mock ("Ok that good") and added: "Remove all the about me info".

So: the earlier "calm clinical" look (Figtree, navy ink, teal buttons, white and pale-grey panels, a real ECG on the home page, big answer tiles) is back, minus the decoration that read as generated, with every new feature kept and no line describing who writes the site.

## Source of truth

`docs/superpowers/specs/2026-12-06-round5-mock/`: `r5.css` (tokens and components, binding values), `index.html` (home), `case.html` (case page; open with `#raspuns` for the answered state), `hero-strip.svg`, and screenshots at 1440 and 390 px. Where this doc and the mock differ, this doc wins only where it says so (the "Cine scrie cazurile" section is dropped).

## Goals

- Look and feel of the mock on every page of the site and every trainer view, desktop and phone.
- Keep every feature and behaviour PR #10 has (tests prove it).
- Remove every shipped sentence that describes the author (their profession, training, or that they write/check the content).

## Non-goals

- No change to medical content, case data, lessons text or legal meaning.
- No dark mode. No new features. No change to `worker.js`, `functions/**`, `wrangler.jsonc`.

## Anti-goals (would make this a failure even if it works)

Eyebrow labels above headings; icons in circles or icon cards; pills or chips; check-mark lists or trust bars; arrows appended to buttons or links ("→"); "beta" tags; soft shadows; gradient washes; a dark navy panel; tiny all-caps labels (in toolbars, tables, anywhere); identical card grids. A test guards the mechanical ones.

## Look (values from r5.css)

- Font: Figtree, self-hosted (`figtree-normal-latin(-ext).woff2`, weights 400–800), for everything. Literata leaves the site (pocket guide keeps IBM Plex).
- Colours: ink `#0f1d2e`, text `#3d4c60`, muted `#5b6878`, page `#fff`, panel/band `#f5f7fa`, line `#e2e7ee`, line-2 `#cbd3de`, teal `#0e7490` (hover `#0b5f77`, soft `#e6f3f6`, text `#0b6681`), ECG red `#d1352b` only in the logo, ECG paper `#fff8f6` with pink grid, finding marks blue `#1d4ed8`, ok `#137a47`/`#e7f5ed`, bad `#b42318`/`#fdeceb`. Radius 8px (6px small squares). 1px borders, no shadows.
- Buttons: filled teal primary; white "quiet" button with grey border and teal text; small size 38px. No arrows.
- Header (site and trainer, same markup): pulse logo + "ECG Compass"; nav Lecții / Cazuri / ECG de la A la Z (+ ECG-ul săptămânii when the digest is live), current item on teal-soft; right: "N din M rezolvate" (when > 0), a search field that looks like an input ("Caută un diagnostic", opens search), EN/RO button; phones: search icon + "Meniu" button.
- Footer: pale grey band; logo, one education-only line, links (Despre, Sursele ECG-urilor, Confidențialitate, Termeni și condiții, Contact), the ECG credits line on every page.
- Layout: plain stacked sections with h2 headings (the round-4 200px margin-label column goes). Wrap 1120px; reading text max ~760px; ECG figures may span the wrap.

## Pages

- Home: as `index.html`, except no "Cine scrie cazurile" column: the pale band keeps "Pentru cine" + the education-only line. Hero: h1, lead without the author, primary "Începe cu primul caz" (first published case), quiet "Lecții pentru începători" (anchor to the beginners band), privacy line; returning visitors see the "Continuă" box instead (progress.js). Hero ECG: committed SVG of case 1 (PTB-XL 33, DI, DII, V1) with caption and credit. Cases: one bordered list, a row per topic with title (link), approved module blurb, and number squares (solved = filled teal, next unsolved = ink outline when the visitor has progress). Beginners band: 8 steps in circled numbers (two columns flowing down), "Începe cu prima lecție" (intro lesson) and "Toate lecțiile", the labelled beat drawn to scale. Weekly ECG block only when a checked issue exists. A to Z: letter squares, quiet "Toate cele N diagnostice", 6 example rows with "Cazul N". Measurements: short block with a quiet button to the drills. FAQ (details/summary).
- A to Z index and entries, About, Search, Sources, legal pages, digest pages, 404: same components, stacked. A to Z entry: Criterii ECG | Capcane as two panels (as on the case page), the ECG figure, look-alikes and same-theme lists as plain bordered rows, primary button "Exersează pe acest ECG: Cazul N". About: lead without author, Pentru cine, FAQ.
- Trainer Cazuri: the same topic rows as home, plus the measurements row.
- Trainer case screen: as `case.html`. Crumbs: quiet "Toate cazurile", topic name, that topic's number squares (current outlined). h1 "Cazul N" + "Femeie, 67 de ani." + level in words. Viewer panel with a toolbar on top: "Mărire" segmented [−][Încadrare][+], "Amplificare" [5][10][20], "Compas" [Oprit][Timp][Amplitudine], right-aligned quiet "Evidențiază derivațiile" and "Marcaje" (disabled until answered, as today). Credit under the figure. Question h2 + 2×2 answer tiles with letter discs (1 column on phones); after answering: right tile green "Corect"/"Răspunsul corect", chosen wrong tile red "Răspunsul tău", verdict line. Then: panels Interpretare (rhythm line + numbered findings with blue discs, clickable to show marks) | Măsurători (table + source note); teal-soft Concluzie box; h2 diagnosis name + Criterii ECG | Capcane panels + A to Z link; De ce nu celelalte (bordered rows); profile-dependent blocks keep their gating and use the same panel style; Cum ți-a mers? (quiet small buttons); next row: primary "Cazul N+1", quiet "Toate cazurile", report link right.
- Trainer marks: finding badges and lead highlight boxes in blue `#1d4ed8` (white badge text), calipers purple `#6d28d9`, as before round 4.
- Lessons, practice sessions, drills, progress, profile, review: same components (panels, tiles, segmented controls, buttons), no margin labels.

## About-me removal (exact)

RO `content/free.ro.json`: `meta.home_description` → „ECG-uri reale de citit, cu explicații pas cu pas, compas digital și recapitulări programate. Gratuit, fără cont, în română și engleză.”; `home.intro`/hero lead → „Fiecare caz are un ECG din practică, o întrebare și interpretarea completă. Gratuit și fără cont.”; `footer.free_line` → „Proiect educațional gratuit.”; `az.description` → „Diagnosticele ECG explicate pe scurt: criterii, capcane și un ECG real de exersat pentru fiecare.”; `about.lead` → „ECG-uri reale de citit, cu răspunsul explicat pas cu pas. Fără cont, fără plată, direct din browser.”; `digest.ai_note` → „Rezumatele studiilor sunt scrise cu ajutorul AI și verificate înainte de publicare; fiecare are link spre sursă.”; preview-only `preview_banner` and `digest.sample_note`: drop „medicului”/„de medic”. EN `free.en.json`: the same sentences in English. Parked paid-mode strings in `content/ro.json`/`en.json` that describe the author: reword the same way. Paid-only legal pages (`terms.ro/en.html`, not served in free mode) stay as they are and are listed in the PR. Trainer strings about PTB-XL's own cardiologists (review tool) are about the database, not the author, and stay. A test bans "electrofiziolog", "electrophysiolog" and "cardiolog" (except the review-tool database strings) in shipped site text.

## Constraints

Romanian per `website/trainer/STYLE-RO.md`, always „tu”. No owner name anywhere shipped. Locked paths (`website/app/data/**`, `website/trainer/content/**`, `ecg-digest/**`, `website/content/pages/**`) unchanged beyond the allowlisted edits. Credits on every ECG. Education only. American "practice". Light theme only.

## Approaches considered

1. Restyle the PR #10 markup with new CSS only: cheapest, but the margin-label rows fight the mock's stacked layout; rejected.
2. Revert to main's templates and re-add the features: brings back the icon cards and eyebrows, and loses PR #10's tested structure; rejected.
3. Chosen: keep PR #10's data, build context and behaviour; rewrite the CSS and the page markup to the mock's components.

## Left to the builder

Exact class names, how the toolbar maps onto the existing viewer controls (no control may be lost), phone breakpoints beyond the mock's 820/960 px, and the look of screens the mock doesn't show, using only the mock's components.
