#!/bin/bash
# Aequm — aggiornamento dati giornaliero (lanciato da launchd)
#
# FONTE: Yahoo Finance (build/yahoo.py). È gratuita, senza chiave e senza
# limite giornaliero, e copre anche l'Europa: quindi si aggiorna TUTTO
# l'universo ogni giorno (114 USA + blue chip europee), senza la finestra
# rotante che serviva col piano gratuito FMP (44 titoli su 245, resto 402).
#
# ATTENZIONE: yfinance non è un'API ufficiale e può rompersi se Yahoo cambia
# gli endpoint. build.py NON cancella i dati vecchi quando un titolo fallisce:
# nel peggiore dei casi il sito resta fermo all'ultimo aggiornamento riuscito.

cd "$(dirname "$0")" || exit 1
source ./secrets.env || { echo "secrets.env mancante"; exit 1; }
export FMP_API_KEY
export PATH="/Library/Frameworks/Python.framework/Versions/3.13/bin:/usr/local/bin:/usr/bin:/bin"

echo "===================== $(date '+%Y-%m-%d %H:%M') ====================="
python3 build.py --source yahoo --sleep 0.2

# Track record: registra che cosa il modello dice OGGI (prezzo, rating, target)
# per ogni società. È la base della vista "Track record": senza un'istantanea
# al giorno non si può misurare a posteriori quanto l'analisi ci prende.
# Va DOPO build.py, così fotografa i dati appena aggiornati.
node track.js || true

# Indicatori macro e fase del ciclo (FRED, nessuna chiave) → vista Macro.
python3 macro.py || true

# Loghi societari (CDN pubblico, nessuna chiave): scarica solo quelli mancanti,
# quindi a regime non fa nulla. Serve quando entrano società nuove.
python3 logos.py || true
