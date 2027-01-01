#!/usr/bin/env bash
# Startet die CI auf main (Plan 0105, ADR 0069). Die Läufe dort stehen in einer Schlange. Bleibt einer im Status
# „waiting“ hängen, lehnt GitHub jeden Abbruch ab, und er hielte jede weitere Auslieferung auf. Dann läuft die CI
# daneben, in einer Spur mit seiner ID. Ein Fehler hier darf den Start nie verhindern: Er führt zum normalen Start.
# Geht auch von Hand. CI_WARTEN: Sekunden bis zur zweiten Abfrage (für den Test).
set -uo pipefail
api="repos/${GITHUB_REPOSITORY:-sbiastoch/zwergenplan}/actions/workflows/ci.yml"

# je Zeile „<Lauf-ID> <Sekunden im Status waiting>“; normal ist höchstens eine Sekunde
wartende() {
  timeout 30 gh api "$api/runs?branch=main&status=waiting&per_page=50" |
    jq -r '.workflow_runs[] | select(.event == "push" or .event == "workflow_dispatch")
      | "\(.id) \(now - (.updated_at | fromdateiso8601) | floor)"'
}
starten() { timeout 60 gh api -X POST "$api/dispatches" -f ref=main "$@"; }

spur=""
if erste="$(wartende)" && [[ -n "$erste" ]]; then
  spur="$(awk '$2 >= 120 { print $1 }' <<< "$erste" | sort -n | tail -n 1)"
  if [[ -z "$spur" ]]; then
    # Gerade erst angekommen? Wer nach zwei Minuten immer noch wartet, hängt
    sleep "${CI_WARTEN:-120}"
    zweite="$(wartende)" || zweite=""
    spur="$(comm -12 <(cut -d' ' -f1 <<< "$erste" | sort) <(cut -d' ' -f1 <<< "$zweite" | sort) | sort -n | tail -n 1)"
  fi
fi
if [[ -n "$spur" ]]; then
  echo "::warning::CI-Lauf $spur hängt im Status waiting, die CI läuft in einer eigenen Spur daneben (ADR 0069)"
  starten -f "inputs[spur]=$spur" && exit 0
  echo "::warning::Start in der Spur abgelehnt, die CI startet in der normalen Schlange"
fi
starten
