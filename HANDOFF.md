# TINAZ QUANT — Handoff

Documento per riprendere il progetto in una nuova sessione. Ultimo aggiornamento: 6 luglio 2026.

---

## 1. Cos'è
Sito statico di **analisi fondamentale e valutazione azionaria** che replica fedelmente il metodo
del corso "Analisi Fondamentale" (slide in `~/Desktop/Investimenti/Slides analisi fondamentale.pdf`)
e del modello Excel `~/Downloads/Analysis_Financial_Figures.xlsx`. Per ogni titolo calcola:
riclassifiche, profilo di business, profilo finanziario, matrice del rating, liquidità, valutazione
qualitativa, multipli storici, peer analysis, WACC, DCF e giudizio finale. Design stile Apple dark,
lingua italiana. I dati sono **reali** (Financial Modeling Prep) e si aggiornano da soli.

## 2. Dove si trova e come si apre
- **Cartella (canonica):** `/Users/tommasotinazzi/TINAZ QUANT/` (home, con spazio nel nome).
- **Scorciatoia sul Desktop:** `~/Desktop/TINAZ QUANT` è un **symlink** alla cartella qui sopra.
- **Per usarlo:** doppio click su `index.html` (dalla scorciatoia Desktop va bene). Funziona via
  `file://` perché i dati sono incorporati in `js/companies-data.js`. Dopo un aggiornamento fare
  **`Cmd+Shift+R`** per bypassare la cache di Safari.
- **IMPORTANTE — perché NON sta sul Desktop:** macOS (protezione TCC) impedisce alle attività
  pianificate (launchd) di scrivere in `~/Desktop`. Per questo la cartella vera è in home e sul
  Desktop c'è solo il symlink. **Non spostare la cartella dentro Desktop/Documents/Downloads.**

## 3. Struttura dei file
```
index.html                 struttura: sidebar + 5 view (landing, allstocks, watchlist, news, dashboard)
styles.css                 tutto lo stile (dark, variabili CSS, responsive)
js/data.js                 6 società demo (fallback) + QUALITATIVE_QUESTIONS + BUSINESS_CRITERIA
js/companies-data.js       DATI REALI incorporati (window.TQ_DATA) — generato da build.py, per file://
js/engine.js               MOTORE: tutte le formule del metodo (computeAll)
js/app.js                  UI: rendering sezioni, grafici SVG, watchlist, override, navigazione
js/boot.js                 carica i dati reali (TQ_DATA o fetch data/companies.json) sui demo
data/companies.json        DATI REALI (per hosting http) + news
build/build.py             pipeline: scarica da FMP, chiama transform, scrive json + companies-data.js
build/transform.py         FMP -> schema del modello + euristiche input soggettivi (funzione pura)
build/config.py            US_TICKERS (~114) + EUROPE_TICKERS (~130, richiedono piano a pagamento)
build/market_params.json   parametri Damodaran: rf, ERP, CRP per Paese, ~45 settori (beta/DE/tax/EV-Ebitda/WC)
build/test_transform.py    test con dati mock (python3 test_transform.py) — deve PASSARE
build/refresh_daily.sh     script lanciato ogni giorno da launchd (legge secrets.env)
build/secrets.env          CHIAVE FMP (chmod 600, NON versionato in git)
build/README.md            istruzioni pipeline + limiti + tabella approssimazioni
.github/workflows/refresh.yml  refresh settimanale su GitHub Actions (se pubblicato; secret FMP_API_KEY)
market_params è caricato da transform.py; le news finiscono in companies.json['news'] -> TQ_NEWS
```

## 4. Pipeline dati (FMP)
- **API:** Financial Modeling Prep, endpoint **"stable"** (`https://financialmodelingprep.com/stable/`,
  parametro `?symbol=`). Le vecchie `/api/v3` sono DISMESSE per le chiavi nuove.
- **Piano attuale = GRATUITO.** Limiti: solo società **USA** (i bilanci EU danno HTTP 402), `limit`
  max 5 per i bilanci, niente endpoint news/treasury, ~250 richieste/giorno, ~15-25 società per run.
- **Comando manuale:**
  ```bash
  cd "/Users/tommasotinazzi/TINAZ QUANT/build"
  source ./secrets.env; export FMP_API_KEY
  python3 build.py --us-only --rotate 30 --sleep 0.8
  ```
  Flag utili: `--tickers AAPL,MSFT` · `--limit N` · `--add-new` (solo nuove) · `--fresh` (azzera) ·
  `--rotate N` (finestra rotante giornaliera). Lo script **accumula** (non perde le società già scaricate).
- **Automazione:** launchd agent `com.tinazquant.refresh`
  (`~/Library/LaunchAgents/com.tinazquant.refresh.plist`) esegue `refresh_daily.sh` ogni giorno alle
  **08:30**; scarica una finestra rotante di 30 titoli → copre tutte le società in ~4 giorni, poi
  ricomincia. Log in `build/refresh.log`. Il Mac deve essere acceso (launchd recupera al risveglio).

## 5. Fedeltà al metodo (verificato)
Il motore riproduce **7/7 gli esempi numerici delle slide** (Diageo, AstraZeneca, L'Oréal, Walmart,
Pirelli, Unilever, Hera). Dettagli in `build/README.md` §5. Punti implementati fedelmente: profilo
finanziario a score interi 0-6 con interpolazione tra soglie; DCF con imposte sull'EBT, capex ≥ D&A,
CCN% reale, TV Gordon (reinvest = g/ROE) + exit multiple; multipli 5y/3y separati; WACC con beta di
settore Damodaran + Blume; **test di rilevanza automatico** (esclude i metodi non applicabili con
motivazione, es. multipli su growth stock).

## 6. Funzioni interattive (stato salvato nel browser, localStorage)
- **Watchlist** (`tq_watchlist`): stella ☆ su ogni card / nell'header società.
- **Giudizi manuali + rilevanza** (`tq_overrides`): menu a tendina nel Profilo di business e Mkt
  qualitativo per correggere le stime automatiche; toggle Auto/SI/NO per la rilevanza dei 3 metodi.
- **Sidebar comprimibile** (`tq_sidebar`): pulsante in alto accanto al logo.

## 7. Cosa è stato fatto di recente (ultime sessioni)
1. Dashboard "Migliori/Peggiori" con toggle direzione, seconda schermata "Tutte le aziende" con ricerca/ordinamento.
2. Sidebar sinistra con Home / Tutte le aziende / Watchlist / News (rimossa la ricerca globale in alto).
3. Watchlist con preferiti persistenti; sezione News (pronta, si popola col piano a pagamento).
4. Audit completo contro le slide + correzioni al motore (profilo finanziario, DCF, multipli 5y/3y).
5. Grafico regressione peer rifatto (niente più punti tagliati / asse a zero).
6. **Test di rilevanza automatico** + **pannello editing giudizi** + **CCN% reale** + **parametri
   Damodaran** (`market_params.json`) + **git** (repo locale, chiave in secrets.env).

## 8. Roadmap — cosa manca (in ordine di priorità)
1. **Piano FMP Starter (~22-30 $/mese)** — SCELTA UTENTE, la prenderà più avanti. Quando attivo:
   - togliere `--us-only` per abilitare le **~130 europee** già pronte in `config.py`;
   - le **news** compariranno da sole (endpoint `news/stock` già gestito in build.py);
   - il **risk-free** si aggiornerà da solo (build.py `update_risk_free()` prova `treasury-rates`);
   - storico completo (multipli 5y più affidabili) e aggiornamento di **tutte** le società ogni giorno
     (alzare `--rotate` o togliere la rotazione).
2. **Push del repo su GitHub** (serve account utente): backup + hosting su GitHub Pages + il workflow
   `refresh.yml` gira nel cloud. Oggi il repo è **solo locale** (2 commit, nessun remote).
3. **Affinare i valori settoriali** di `market_params.json` dai dataset ufficiali Damodaran (i link
   sono nella nota dentro il file); sono stime ragionevoli di partenza.
4. **Peer per industry** (ora per macro-settore) e universo più ampio → comparabili migliori.
5. **Badge qualità del dato** (stime consensus vs estrapolazione), **grafico prezzo storico** (endpoint
   a pagamento), **confronto tra 2-3 società**, **deep-link** `#TICKER` nell'URL.

## 9. Gotchas per chi continua
- **Preview locale:** si usa `python3 -m http.server` (config in `.claude/launch.json` del progetto
  Poker). La cache del preview è ostinata: cambiare porta o hard-reload. Dopo un `preview_resize` il
  layout flex della sidebar si rompe (main-area a 0) finché non si fa **reload dopo il resize** — è un
  artefatto del browser di anteprima, NON del sito.
- **SSL:** il Python di python.org su questo Mac non ha i certificati CA → `build.py` usa un contesto
  SSL non verificato (va bene per questo uso).
- **Chiave API:** è in `build/secrets.env` (non nel git). È stata condivisa in chat durante lo
  sviluppo: se vuoi, rigenerala dalla dashboard FMP.
- **Dati "vecchi":** ccnPct / sectorEvEbitda nuovi si applicano a una società solo quando la rotazione
  la riaggiorna (~entro 4 giorni). Il motore ha comunque i fallback.

## 10. Comandi rapidi
```bash
# aggiornare i dati adesso (aggiunge nuove USA)
cd "/Users/tommasotinazzi/TINAZ QUANT/build"; source ./secrets.env; export FMP_API_KEY
python3 build.py --us-only --add-new --limit 20

# test del motore (deve passare)
python3 build/test_transform.py

# stato git / commit
cd "/Users/tommasotinazzi/TINAZ QUANT"; git status; git log --oneline

# vedere se l'automazione è attiva
launchctl list | grep tinazquant
```
