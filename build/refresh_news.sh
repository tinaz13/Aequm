#!/bin/bash
# TINAZ QUANT — import del recap Bloomberg dalla mail (lanciato da launchd
# ogni giorno alle 14:30, quando la newsletter delle 13-14 è già arrivata).
# Legge SOLO le mail da noreply@news.bloomberg.com con oggetto "Markets Daily";
# senza GMAIL_APP_PASSWORD in secrets.env esce senza fare nulla.
cd "$(dirname "$0")" || exit 1
source ./secrets.env || { echo "secrets.env mancante"; exit 1; }
export GMAIL_USER GMAIL_APP_PASSWORD
export PATH="/Library/Frameworks/Python.framework/Versions/3.13/bin:/usr/local/bin:/usr/bin:/bin"

echo "————— news $(date '+%Y-%m-%d %H:%M') —————"
python3 news_email.py --imap
