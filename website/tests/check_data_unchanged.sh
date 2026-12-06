#!/usr/bin/env bash
# Medical and legal text must be identical to origin/main. Run from anywhere.
#
# One exception, approved by the site owner on 2026-12-06 ("fix all"): the lesson figure's
# „Voltaj” button became „Amplitudine”, and the free legal pages stopped calling the cases
# and lessons „antrenorul ECG”. Those six files may differ from origin/main only by these
# exact replacements: undoing them must give back the origin/main text byte for byte.
cd "$(git rev-parse --show-toplevel)" || exit 1

APPROVED=(
  website/app/data/lessons.json
  website/trainer/content/lessons.json
  website/content/pages/terms_free.ro.html
  website/content/pages/terms_free.en.html
  website/content/pages/privacy_free.ro.html
  website/content/pages/privacy_free.en.html
)

excludes=()
for f in "${APPROVED[@]}"; do excludes+=(":(exclude)$f"); done
git diff --exit-code origin/main -- website/app/data website/trainer/content website/content/pages ecg-digest "${excludes[@]}" || exit 1

python3 - "${APPROVED[@]}" <<'EOF' || exit 1
import subprocess, sys

# (new text, old text) pairs; each new text must appear exactly as often as listed.
EDITS = {
    "lessons.json": [
        ('"Amplitudine"', '"Voltaj"', 1),
        ('"Amplitude"', '"Voltage"', 1),
        ("Alege timpul sau amplitudinea.", "Alege timpul sau voltajul.", 1),
        ("Choose time or amplitude.", "Choose time or voltage.", 1),
    ],
    "terms_free.ro.html": [
        ("Cazurile, lecțiile și restul site-ului sunt gratuite și nu necesită cont.",
         "Site-ul și antrenorul ECG sunt gratuite și nu necesită cont.", 1),
    ],
    "terms_free.en.html": [
        ("The cases, the lessons and the rest of the site are free and need no account.",
         "The site and the ECG trainer are free and need no account.", 1),
    ],
    "privacy_free.ro.html": [
        ("Progresul tău la cazuri și lecții rămâne în browserul tău.",
         "Progresul din antrenorul ECG rămâne în browserul tău.", 1),
        ("ca să folosești site-ul, cazurile sau lecțiile.",
         "ca să folosești site-ul și antrenorul ECG.", 1),
        ("<h2>Progresul tău la cazuri și lecții</h2>", "<h2>Progresul din antrenor</h2>", 1),
    ],
    "privacy_free.en.html": [
        ("Your progress on cases and lessons stays in your browser.",
         "Your progress in the ECG trainer stays in your browser.", 1),
        ("to use the site, its cases or its lessons.", "to use the site and the ECG trainer.", 1),
        ("<h2>Your progress on cases and lessons</h2>", "<h2>Your progress in the trainer</h2>", 1),
    ],
}

bad = []
for path in sys.argv[1:]:
    text = open(path, encoding="utf-8").read()
    base = subprocess.run(["git", "show", f"origin/main:{path}"], capture_output=True, text=True, check=True).stdout
    if text == base:
        continue  # not changed yet, or already merged
    for new, old, count in EDITS[path.rsplit("/", 1)[1]]:
        if text.count(new) != count:
            bad.append(f"{path}: expected {count}× {new!r}, found {text.count(new)}")
        text = text.replace(new, old)
    if text != base:
        bad.append(f"{path}: differs from origin/main beyond the approved edits")
for line in bad:
    print(line, file=sys.stderr)
sys.exit(1 if bad else 0)
EOF
