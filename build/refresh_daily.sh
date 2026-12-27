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
# -u = output non bufferizzato: con le pause di backoff una run può durare
# mezz'ora, e senza questo il log resta vuoto fino alla fine — cioè proprio
# quando servirebbe per capire se Yahoo sta rifiutando.
python3 -u build.py --source yahoo --sleep 0.2

# Validazione strutturale: gira su tutte le società e verifica le invarianti
# del modello (gerarchia del conto economico, segni delle voci di cassa, scale
# dei profili, coerenza fra le due fasi del DCF, target price positivi…).
# Esce con codice 1 se trova qualcosa di strutturalmente impossibile: in quel
# caso il dato è sbagliato e va guardato PRIMA di fidarsi delle schede.
# I "sospetti" non bloccano, ma finiscono nel log.
node validate.js
VALID=$?
if [ $VALID -ne 0 ]; then
  echo ""
  echo "⛔️  LA VALIDAZIONE HA TROVATO ERRORI STRUTTURALI (vedi sopra)."
  echo "    I dati sono stati comunque scritti, ma il sito sta mostrando"
  echo "    numeri che il modello stesso considera impossibili."
fi

# NB: le viste "Track record" e "Piano operativo" sono state rimosse dal sito.
# Qui giravano `node track.js` (uno snapshot al giorno) e `node portfolio.js`
# (il portafoglio simulato): non servono più a nulla che il sito mostri, e
# scrivevano due file che nessuna pagina carica più. Restano nel repo, non
# nella run giornaliera.

# Storico dei prezzi (Yahoo). Serviva al Piano operativo, che non c'è più, ma
# resta nella run per un motivo che vale da solo: RISCRIVE dentro
# companies.json l'ultima chiusura di ogni società, così anche quelle i cui
# bilanci build.py non è riuscito ad aggiornare lavorano almeno su un prezzo
# di oggi. Il file js/prices-data.js che produce non è più caricato dal sito.
python3 -u prices.py || true

# Indicatori macro e fase del ciclo (FRED, nessuna chiave) → vista Macro.
python3 macro.py || true

# Loghi societari (CDN pubblico, nessuna chiave): scarica solo quelli mancanti,
# quindi a regime non fa nulla. Serve quando entrano società nuove.
python3 logos.py || true

# Manda online i dati appena scaricati. Si ferma da solo se sono rotti.
bash publish.sh
