#!/bin/bash
# TINAZ QUANT — configurazione one-shot dell'import news da Gmail.
# Uso:  bash setup_gmail.sh
# Chiede la "password per le app" di Google (input nascosto), la salva in
# secrets.env, verifica il login IMAP e fa subito il primo import.
# La password NON passa da nessuna chat/rete se non verso imap.gmail.com (SSL).
set -euo pipefail
cd "$(dirname "$0")"

echo "════════════════════════════════════════════════════════════════"
echo " Setup import news Bloomberg da Gmail (tinazzi.t@gmail.com)"
echo "════════════════════════════════════════════════════════════════"
echo ""
echo " Prima di continuare ti serve una 'password per le app' di Google:"
echo "   1. apri  https://myaccount.google.com/apppasswords"
echo "      (serve la verifica in due passaggi attiva sull'account)"
echo "   2. crea una password per l'app (nome es. 'TINAZ QUANT')"
echo "   3. copia il codice di 16 lettere che ti mostra"
echo ""
read -r -s -p " Incolla qui la password per le app (input nascosto): " APPPW
echo ""

# normalizza: via spazi; le app password di Google sono 16 lettere minuscole
APPPW="${APPPW// /}"
if [[ ! "$APPPW" =~ ^[a-zA-Z]{16}$ ]]; then
  echo " ⚠️  Formato inatteso (attese 16 lettere, es. 'abcd efgh ijkl mnop')."
  read -r -p " Continuo comunque? [s/N] " OKGO
  [[ "$OKGO" == "s" || "$OKGO" == "S" ]] || { echo " Annullato, non ho salvato nulla."; exit 1; }
fi

# scrive in secrets.env (sostituisce il segnaposto o la vecchia password)
if grep -q "^GMAIL_APP_PASSWORD=" secrets.env 2>/dev/null; then
  # sed -i BSD (macOS)
  sed -i '' "s|^GMAIL_APP_PASSWORD=.*|GMAIL_APP_PASSWORD=${APPPW}|" secrets.env
else
  printf 'GMAIL_USER=tinazzi.t@gmail.com\nGMAIL_APP_PASSWORD=%s\n' "$APPPW" >> secrets.env
fi
grep -q "^GMAIL_USER=" secrets.env || printf 'GMAIL_USER=tinazzi.t@gmail.com\n' >> secrets.env
chmod 600 secrets.env
echo " ✓ Password salvata in build/secrets.env (chmod 600, fuori da git)."

# test di login + primo import
echo ""
echo " Verifico il login IMAP e importo l'ultimo recap…"
source ./secrets.env
export GMAIL_USER GMAIL_APP_PASSWORD
if python3 news_email.py --imap; then
  echo ""
  echo " ✅ Fatto! Da domani l'aggiornamento delle 08:30 importerà la mail da solo."
  echo "    Apri il sito (Cmd+Shift+R per la cache) → sezione News."
else
  echo ""
  echo " ❌ Qualcosa è andato storto (password errata o IMAP disabilitato)."
  echo "    Riprova con:  bash setup_gmail.sh"
  exit 1
fi
