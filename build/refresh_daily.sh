#!/bin/bash
# TINAZ QUANT — aggiornamento dati giornaliero (lanciato da launchd)
# Ogni giorno scarica una finestra rotante di ~30 titoli USA: aggiorna i
# prezzi/fondamentali di quelli già presenti e aggiunge i nuovi. In ~4 giorni
# copre tutto l'universo, poi ricomincia il ciclo tenendo tutto aggiornato.
# sleep 0.8 spazia le richieste per ridurre gli scarti da rate limit.
# La chiave API sta in secrets.env (non versionato in git).

cd "$(dirname "$0")" || exit 1
source ./secrets.env || { echo "secrets.env mancante"; exit 1; }
export FMP_API_KEY
export PATH="/Library/Frameworks/Python.framework/Versions/3.13/bin:/usr/local/bin:/usr/bin:/bin"

echo "===================== $(date '+%Y-%m-%d %H:%M') ====================="
python3 build.py --us-only --rotate 30 --sleep 0.8
