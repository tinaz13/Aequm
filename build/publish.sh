#!/bin/bash
# Aequm — pubblica online i dati appena aggiornati
#
# Il sito pubblico (GitHub Pages) serve i file che stanno nel branch
# `aequm-rebrand-yahoo-data` su GitHub. refresh_daily.sh aggiorna solo i file
# in locale: senza questo passo il sito resta fermo all'ultimo push fatto a
# mano (dal 15/8 al 27/12/2026 è rimasto fermo così, col job che girava).
#
# Committa SOLO i file di dati che il sito carica, mai il resto del lavoro in
# corso, e non pubblica nulla se i dati sono rotti o se ci sono commit tuoi
# non ancora pushati: quelli decidi tu quando mandarli online.
#
# Uso:  bash build/publish.sh             pubblica
#       bash build/publish.sh --dry-run   controlla e basta

cd "$(dirname "$0")/.." || exit 1
BRANCH="aequm-rebrand-yahoo-data"
FILES=(data/companies.json data/macro.json js/companies-data.js js/macro-data.js js/logos-data.js build/market_params.json)
stop() { echo "⛔️  Sito NON pubblicato: $1"; exit 1; }

[ "$(git branch --show-current)" = "$BRANCH" ] || stop "il branch attivo non è $BRANCH"

# niente prezzi a zero, anagrafiche vuote o dati vecchi online
python3 - <<'PY' || stop "i dati non superano il controllo"
import datetime, json, sys
d = json.load(open("data/companies.json", encoding="utf-8"))
cs = d["companies"]
rotte = [t for t, c in cs.items() if not c.get("price") or not c.get("shares") or not c.get("sector")]
oggi = datetime.date.today().isoformat()
fresche = sum(c.get("dataAt") == oggi or c.get("priceAt", "") >= (datetime.date.today() - datetime.timedelta(days=5)).isoformat() for c in cs.values())
if rotte:
    sys.exit(f"   società con dati incompleti: {', '.join(rotte)}")
if len(cs) < 150 or fresche < len(cs) * 0.8:
    sys.exit(f"   solo {fresche} società aggiornate su {len(cs)}")
print(f"   dati ok: {len(cs)} società, {fresche} aggiornate")
PY

git fetch --quiet origin "$BRANCH" || stop "GitHub non raggiungibile"
MANUALI=$(git log --format='%h %s' "origin/$BRANCH..HEAD" | grep -vE '^[0-9a-f]+ data: ')
[ -z "$MANUALI" ] || stop "ci sono commit tuoi non ancora pushati:
$MANUALI"

# Il sito si aggiorna da due parti: questo Mac e GitHub Actions
# (.github/workflows/refresh-data.yml). Se nel frattempo su GitHub sono arrivati
# commit che toccano SOLO i dati, ci si riallinea: i dati appena scaricati qui
# sono più recenti. `reset --soft` sposta il branch senza toccare nessun file.
if [ "$(git rev-list --count HEAD..origin/$BRANCH)" != 0 ]; then
  ALTRO=$(git diff --name-only "$(git merge-base HEAD origin/$BRANCH)" "origin/$BRANCH" | grep -vxF "$(printf '%s\n' "${FILES[@]}")")
  [ -z "$ALTRO" ] || stop "su GitHub ci sono modifiche che qui mancano (serve git pull): $ALTRO"
  [ "$1" = "--dry-run" ] || git reset --quiet --soft "origin/$BRANCH"
fi

if [ "$1" = "--dry-run" ]; then
  echo "   (--dry-run) verrebbero pubblicati:"; git status --short -- "${FILES[@]}"; exit 0
fi

if [ -n "$(git status --porcelain -- "${FILES[@]}")" ]; then
  git commit --quiet -m "data: aggiornamento $(date +%Y-%m-%d)" --only -- "${FILES[@]}" || stop "commit non riuscito"
fi
GIT_TERMINAL_PROMPT=0 git push --quiet origin "$BRANCH" || stop "push rifiutato"
echo "✅ Sito pubblicato: https://tinaz13.github.io/Aequm/ (online entro qualche minuto)"
