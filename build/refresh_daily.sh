#!/bin/bash
# TINAZ QUANT — aggiornamento dati giornaliero (lanciato da launchd)
# Il piano FMP gratuito sblocca solo ~44 dei 114 ticker USA (gli altri danno
# HTTP 402); build.py li tiene in premium_locked.json e li salta, così ogni
# giorno la finestra rotante di 22 titoli lavora solo sui simboli accessibili
# e copre tutto l'universo free in 2 giorni (dentro il budget ~250 chiamate).
# I simboli bloccati vengono ricontrollati ogni 30 giorni (utile se passi a un
# piano a pagamento: rientrano da soli). La chiave API sta in secrets.env.

cd "$(dirname "$0")" || exit 1
source ./secrets.env || { echo "secrets.env mancante"; exit 1; }
export FMP_API_KEY GMAIL_USER GMAIL_APP_PASSWORD
export PATH="/Library/Frameworks/Python.framework/Versions/3.13/bin:/usr/local/bin:/usr/bin:/bin"

echo "===================== $(date '+%Y-%m-%d %H:%M') ====================="
python3 build.py --us-only --rotate 22 --sleep 0.8

# Recap Bloomberg "Markets Daily" dalla mail → sezione News del sito.
# Funziona solo se GMAIL_APP_PASSWORD è in secrets.env; altrimenti salta senza errori.
python3 news_email.py --imap || true

# Indicatori macro e fase del ciclo (FRED, nessuna chiave) → vista Macro.
python3 macro.py || true
