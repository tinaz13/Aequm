#!/bin/bash
# Doppio click per configurare l'import delle news Bloomberg da Gmail.
cd "$(dirname "$0")/build" || exit 1
bash setup_gmail.sh
echo ""
read -n 1 -s -r -p "Premi un tasto qualsiasi per chiudere questa finestra…"
echo ""
