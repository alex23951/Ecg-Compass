#!/usr/bin/env bash
# Medical and legal text must be identical to origin/main. Run from anywhere.
cd "$(git rev-parse --show-toplevel)" || exit 1
git diff --exit-code origin/main -- website/app/data website/trainer/content website/content/pages ecg-digest
