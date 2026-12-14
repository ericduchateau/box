#!/usr/bin/env bash
# Assemble prompts/seqN.txt = EN-TÊTE COMMUN + [CUBE FONDA] + plan N.
# Sources : ../KIT-plans.md (blocs ```text, le 1er = en-tête, puis S1..S6) et ../MASCOTTE-cube.md.
set -euo pipefail
cd "$(dirname "$0")"
bloc() { awk -v n="$2" '/^```text$/{i++; if(i==n){on=1; next}} /^```$/{if(on){exit}} on' "$1"; }
entete=$(bloc ../KIT-plans.md 1)
cube=$(bloc ../MASCOTTE-cube.md 1)
for s in 1 2 3 4 5 6; do
  printf '%s\n\n%s\n\n%s\n' "$entete" "$cube" "$(bloc ../KIT-plans.md $((s+1)))" > "seq$s.txt"
done
echo "OK : seq1.txt … seq6.txt"
