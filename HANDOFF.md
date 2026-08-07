# Aequm (ex TINAZ QUANT) — Handoff

Documento per riprendere il progetto in una nuova sessione. Ultimo aggiornamento: 7 luglio 2026.

> **AGGIORNAMENTO 16 luglio 2026 — ribranding "Aequm".** Il sito si chiama ora **Aequm**
> (titolo, brand in sidebar, footer); la cartella e i nomi dei file NON sono cambiati.
> **Inglese unica lingua**: i18n.js forza `LANG="en"` (selettore lingua e chiave
> `tq_lang` rimossi; il dizionario IT→EN resta perché le stringhe sorgente nel codice
> sono ancora in italiano e vengono tradotte a runtime). **Rimossi**: la voce
> Impostazioni della sidebar, l'intera funzione Portafoglio simulato (vista, badge,
> bottone ＋ nell'header società, codice PORT/renderPortfolio, CSS) e il pannello
> interattivo "E se…" del DCF (le heatmap di sensitivity statiche restano).
> Le sezioni sottostanti che descrivono lingua IT/EN, impostazioni e portafoglio
> sono quindi superate su quei punti.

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
index.html                 struttura: sidebar + 6 view (landing, allstocks, plan, track, macro, dashboard)
styles.css                 tutto lo stile (dark, variabili CSS, responsive)
js/data.js                 6 società demo (fallback) + QUALITATIVE_QUESTIONS + BUSINESS_CRITERIA
js/companies-data.js       DATI REALI incorporati (window.TQ_DATA) — generato da build.py, per file://
js/engine.js               MOTORE: tutte le formule del metodo (computeAll)
js/app.js                  UI: rendering sezioni, grafici SVG, watchlist, override, navigazione
js/boot.js                 carica i dati reali (TQ_DATA o fetch data/companies.json) sui demo
js/plan.js                 PIANO OPERATIVO: zona d'ingresso, tranche, stop, target, sizing (motore puro)
js/prices-data.js          storico settimanale incorporato (window.TQ_PRICES) — generato da build/prices.py
data/prices.json           storico settimanale per hosting http
build/prices.py            scarica 3 anni di barre settimanali da Yahoo (+ indici) e riscala in valuta di bilancio
build/test_plan.js         invarianti del piano su tutte le società (node build/test_plan.js) — deve PASSARE
build/portfolio.js         PORTAFOGLIO AUTOMATICO: applica le regole da solo, ogni giorno (nessun bottone)
build/test_portfolio.js    test end-to-end del portafoglio su dati reali con prezzi mossi a mano — deve PASSARE
build/portfolio.config.json  (facoltativo, ESISTE) parametri del portafoglio automatico: l'UNICO posto da cui si cambiano
js/portfolio-data.js       stato del portafoglio incorporato (window.TQ_PORTFOLIO)
data/portfolio.json        stato del portafoglio: posizioni, operazioni, curva di equity
js/i18n.js                 SELETTORE LINGUA IT/EN: traduce a runtime tutto il DOM (dizionario IT→EN +
                           regole per le frasi interpolate) + formattatori numerici per-locale. Caricato
                           PRIMA di app.js. Stringa non nel dizionario → resta in IT (fallback). tq_lang in
                           localStorage; il cambio lingua fa un reload. Le stringhe restano scritte in IT nel
                           codice (l'italiano è la lingua "sorgente"); per aggiungere lingue si estende DICT/RULES.
data/companies.json        DATI REALI (per hosting http) + news
build/build.py             pipeline: scarica da FMP, chiama transform, scrive json + companies-data.js
build/transform.py         FMP -> schema del modello + euristiche input soggettivi (funzione pura)
build/config.py            US_TICKERS (114) + EUROPE_TICKERS (131, richiedono piano a pagamento)
build/premium_locked.json  {ticker: data} dei simboli bloccati dal piano free (402) — auto-gestito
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
- **Piano attuale = GRATUITO.** Limite CHIAVE (verificato 7/7/2026 sondando tutti i 114 US): il free
  sblocca i bilanci solo per **44 simboli su 114** — gli altri 70 danno **HTTP 402** su income/balance/
  cashflow/ev/estimates/quote (solo `profile` passa). Non è rate-limit: è un whitelist per simbolo, e
  NON si aggira con pause/retry. Gli altri limiti: `limit` max 5 per i bilanci, ~250 richieste/giorno.
  I **44 free**: AAPL MSFT NVDA GOOGL AMZN META ADBE AMD CSCO INTC TSLA NKE SBUX KO PEP COST WMT DIS UNH
  JNJ ABBV PFE JPM BAC V GS XOM CVX BA GE NFLX T VZ PLTR UBER SHOP SQ TGT F GM WFC C PYPL LMT.
- **`premium_locked.json`** (auto-gestito da build.py): memorizza i simboli 402 con la data, così le run
  successive li **saltano** (0 quota sprecata) invece di ritentarli ogni giorno. Ogni **30 giorni** li
  ri-controlla: se passi a un piano a pagamento, si **sbloccano da soli** e rientrano nell'universo.
  Con `--tickers` espliciti vengono provati comunque. Se un simbolo bloccato inizia a caricare, esce
  dalla lista automaticamente. Log run: `N OK · M premium (piano free) · K scartate`.
- **Comando manuale:**
  ```bash
  cd "/Users/tommasotinazzi/TINAZ QUANT/build"
  source ./secrets.env; export FMP_API_KEY
  python3 build.py --us-only --rotate 22 --sleep 0.8
  ```
  Flag utili: `--tickers AAPL,MSFT` (ignora la lista premium) · `--limit N` · `--add-new` (solo nuove) ·
  `--fresh` (azzera) · `--rotate N` (finestra rotante giornaliera). Lo script **accumula** (non perde le
  società già scaricate) e **salta i simboli premium** noti (`premium_locked.json`) per non sprecare quota.
- **Automazione:** launchd agent `com.tinazquant.refresh`
  (`~/Library/LaunchAgents/com.tinazquant.refresh.plist`) esegue `refresh_daily.sh` ogni giorno alle
  **08:30** con `--us-only --rotate 22 --sleep 0.8`. Poiché i 70 premium vengono saltati, la finestra
  di 22 lavora solo sui **44 free** → copre tutto l'universo accessibile in **2 giorni**, entro il budget
  (~154 chiamate/giorno). Log in `build/refresh.log`. Il Mac deve essere acceso (launchd recupera al
  risveglio). Nota: il risk-free (Treasury 10Y) ora si aggiorna da solo — l'endpoint risponde sul free.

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
- **Posizioni del Piano operativo** (`tq_positions`): {ticker: {tranches:[{d,sh,px}], trimmed}} — i FATTI
  (cosa hai comprato e quando), non i totali, che restano ricalcolabili. Non entrano MAI nel modello
  né nel track record.
- **Parametri del Piano** (`tq_planprefs`): capitale, rischio per posizione, soglie (rating, upside,
  rendimento/rischio), margine di sicurezza base, alleggerimento al primo target. Partono da
  `Plan.DEFAULTS`; "Back to defaults" li azzera.

## 7. Cosa è stato fatto di recente (ultime sessioni)
0u. **(7/8/2026) build.py resiste ai rifiuti di Yahoo (era il buco più grosso).**
   Il problema: yfinance non è un'API ufficiale e Yahoo rifiuta i bilanci **a
   ondate**, non per titolo — il 7/8 sono fallite le **prime 148 società di
   fila** e poi hanno funzionato tutte le altre. build.py, per una scelta
   giusta, tiene il dato vecchio invece di cancellarlo: risultato, tre quarti
   dell'universo fermo a bilanci di giorni prima **senza che nulla lo dicesse**.
   Tre rimedi, tutti in `build/build.py`:
   · **Backoff progressivo**: 5 fallimenti di fila → pausa 30s, oltre i 15 →
     90s. Serve a lasciar passare l'ondata invece di sprecarci sopra tutta la
     run. Il job gira di notte, nessuno lo aspetta.
   · **Passate di recupero**: `--retries` (default 2) ripete la lista dei
     falliti con `--retry-sleep` (default 3s) fra un titolo e l'altro e una
     pausa di 60s×tentativo prima di ognuna. Chi fallisce anche lì ha un
     problema suo (delisting, bilanci mancanti) e tiene l'ultimo dato buono.
   · **Campo `dataAt`** su ogni società = data dello scarico riuscito, e in
     coda alla run la riga «bilanci: N/M aggiornati oggi · il più vecchio
     risale a X giorni fa». Prima una società ferma da tre settimane era
     indistinguibile da una scaricata la mattina stessa.
   NB: i **prezzi** sono un problema separato e già risolto — li rinfresca
   `build/prices.py` a ogni run (campo `priceAt`), anche per le società i cui
   bilanci non si sono aggiornati.
   **Cosa ha tirato fuori il primo giro completo** (191/193, contro 45/193 la
   mattina): due ticker MORTI e due ORFANI, tutti fermi da chissà quando.
   · `SQ` → **`XYZ`**: Block ha rinominato il ticker, Yahoo risponde 404 e non
     reindirizza. · `ROG.SW` → **`RO.SW`**: idem per Roche.
   · `SPG` e `GME` erano in companies.json ma NON negli elenchi di config.py, e
     build.py itera solo su quelli: prezzi freschi (li fa prices.py) e bilanci
     fermi per sempre. Aggiunti a `US_TICKERS`.
   · build.py ora segnala gli **orfani** in coda alla run («N società nei dati
     ma fuori da config.py»), così il caso non si ripete in silenzio.
   Universo: **195** società. ⚠️ Le pause di backoff NON sono ancora state
   verificate sul campo: in quel giro Yahoo non stava rifiutando (0 pause).
0t. **(7/8/2026) Piano in stile terminale + DUE BUG SUI PREZZI, seri.**
   · **BUG 1 — lo storico era traslato su TUTTE e 193 le società.** prices.py
     riscalava la serie con `prezzo_di_companies.json / ultima_chiusura`, che
     non è un cambio valuta ma contiene anche lo sfasamento temporale fra le
     due fonti: Nvidia usciva il 5,6% sotto i prezzi veri, Apple il 2,9%. Ora
     il fattore è **puramente valutario** (sotto-unità × cambio borsa→bilancio,
     gli stessi helper di yahoo.py): vale 1 sui titoli americani e le candele
     coincidono con Yahoo. Solo 20 società su 193 hanno un fattore ≠ 1.
   · **BUG 2 — il modello lavorava su prezzi di tre giorni prima.** Il job
     dell'8:46 aveva fallito su 148 società su 193 (Yahoo rifiuta i bilanci a
     ondate) e build.py, per progetto, TIENE il dato vecchio — trascinandosi
     dietro anche il prezzo. prices.py ora **riporta l'ultima chiusura in
     companies.json** (+ campo `priceAt`, e rigenera js/companies-data.js):
     i bilanci restano quelli dell'ultimo scarico riuscito, il prezzo no.
     Si disattiva con `--no-price-update`. NB: prices.py ora SCRIVE in
     companies.json, quindi va sempre DOPO build.py nel job.
   · **BUG 3 — un titolo uscito per stop veniva ricomprato lo stesso giorno**
     dal giro dei candidati (le condizioni che lo rendevano "da comprare"
     erano le stesse di un istante prima). Aggiunta la **quarantena di 30
     giorni** dopo ogni uscita (`SETUP.coolOffDays`, stato in `S.coolOff`).
     Trovato dal test, non in produzione.
   · **Stile terminale** sulla vista Piano (`#plan.term`, CSS in fondo a
     styles.css): barra di stato, striscia dei numeri chiave, pannelli con
     intestazione al posto delle card, tabelle a righe basse con numeri a
     spaziatura fissa incolonnati, sigle (BUY/CONF/HOLD/TRIM/EXIT) al posto
     delle frasi. Limitato a quella vista: il resto del sito non cambia.
   · **Grafico**: candele giornaliere + volumi + assi + crosshair, 6M/1A/3A.
     Su una posizione APERTA disegna e tabella i livelli **congelati**, non
     quelli ricalcolati oggi — altrimenti la stessa schermata mostrava due
     "tranche 2" diverse (22,32 nella tabella, 19,69 nell'azione).
   ⚠️ `build/portfolio.config.json` esiste ed è dell'utente
   (maxPositions 20, riskPct 2%, tranche 60/40): il portafoglio automatico gira
   con QUELLO, la vista con i parametri dello screen. Sono due cose diverse
   apposta, ma quando si legge una posizione aperta vanno mostrati i congelati.
0s. **(7/8/2026) Il Piano diventa AUTOMATICO e autonomo, con grafico a candele.**
   Tre richieste dell'utente, tutte fatte: (1) non deve premere niente lui,
   (2) grafico di prezzo vero, (3) il Piano fuori dall'analisi fondamentale.
   · **`build/portfolio.js`** — portafoglio SIMULATO che opera da solo una volta
     al giorno (lanciato da refresh_daily.sh dopo prices.py e macro.py): apre le
     tranche quando il prezzo entra in zona, alleggerisce al fair value, chiude
     su stop e invalidazioni. Capitale 50.000 €, commissioni 0,1% (min 2 €),
     max 15 posizioni, benchmark = equipesato dello stesso universo. **Nessun
     backfill** (parte vuoto il primo giorno), **livelli congelati all'ingresso**
     (stop e target non inseguono il fair value; restano vive solo le
     invalidazioni fondamentali), **idempotente** (rilanciarlo nello stesso
     giorno non fa nulla), impronta delle regole registrata. NON manda ordini a
     nessun broker e non muove denaro: è carta.
   · **`Plan.positionAction()`** in js/plan.js decide cosa fare di una posizione
     aperta; la chiamano SIA il job SIA la vista, così il sito non può mostrare
     una cosa diversa da quella che il job eseguirà.
   · **Grafico a candele** (`candleChart` in app.js): candele giornaliere +
     volumi + assi con mesi e prezzi + crosshair con OHLC al passaggio del
     mouse + selettore 6M/1A/3A (sopra l'anno passa alle settimanali, che non
     hanno apertura né volume → diventa una linea, ed è dichiarato). Sopra sono
     disegnati zona, stop, target e le operazioni eseguite dal portafoglio.
     `build/prices.py` ora scarica ANCHE 252 sedute giornaliere OHLCV
     (data/prices.json 2,5 MB; a 370 sedute erano 3,4 MB — troppo).
   · **Sezione separata**: tolto il tab "Plan" dalla scheda società; il
     dettaglio per titolo è ora una schermata interna alla vista Plan
     (drill-down con "← All the plan"). Rimosso il registro manuale delle
     posizioni in localStorage: le posizioni le tiene il portafoglio automatico.
     I parametri nel sito valgono solo per la lista dei candidati che guardi tu;
     quelli del job stanno in `build/portfolio.config.json`.
   ⚠️ **Trappola trovata**: la classe CSS `info` esiste già (è il badge tondo
   "?" della Macro, `width:16px`) e schiacciava le pillole di stato. I toni del
   Piano sono ora prefissati `ps-`. Prima di aggiungere una classe generica,
   `grep` in styles.css.
   **Test**: `node build/test_portfolio.js` (30 verifiche: stop, alleggerimento,
   chiusura, aggiunta, invalidazione fondamentale, quadratura contabile,
   idempotenza, reset) gira su una COPIA dei dati reali in cartella temporanea
   (`AEQ_DATA_DIR`) con i prezzi mossi a mano.
0r. **(7/8/2026) PIANO OPERATIVO: da "è caro o a sconto?" a "cosa faccio".**
   Nuova sezione per lo swing lungo / quasi investimento (orizzonte 6-18 mesi)
   basata su fondamentali + macro, con punti di ingresso e uscita. Quattro pezzi:
   (1) **`build/prices.py`** — 3 anni di barre SETTIMANALI (chiusura/max/min) da
   Yahoo per tutte le società di companies.json + due indici (^GSPC, ^STOXX50E)
   → `data/prices.json` + `js/prices-data.js` (window.TQ_PRICES), 720 KB, 193/193
   società. I calendari settimanali identici sono memorizzati UNA volta in `cals`
   e referenziati per indice (`ci`). Ogni serie è **riscalata nella valuta di
   bilancio** con lo stesso fattore che allinea l'ultima barra al prezzo di
   companies.json (Londra quota in penny: senza, i livelli sbagliavano di 100
   volte). Lanciato da refresh_daily.sh DOPO build.py.
   (2) **`js/plan.js`** — motore puro (come engine.js/track.js): zona di acquisto
   = fair value − margine di sicurezza variabile (volatilità ATR settimanale +
   rating + macro), divisa in 3 tranche 40/30/30; stop sotto il minimo a 20
   settimane e 1,5 ATR sotto l'ultima tranche, con tetto al 35%; target T1 = fair
   value (alleggerimento 50%), T2 = fair value dello scenario bull del DCF;
   sizing dal RISCHIO (capitale × 1% ÷ distanza dallo stop) con tetti per peso,
   convinzione e macro; `allocate()` impone il budget di portafoglio complessivo
   (l'esposizione target la detta la macro). `stance(M)` = la postura macro,
   spostata qui da app.js perché la usano sia il Piano sia la vista Macro.
   (3) **UI**: vista `#plan` in sidebar (esposizione, posizioni aperte, "Ready
   now", "Closest to the zone", parametri modificabili, metodologia) + sezione
   **Plan** nella scheda società (cosa fare adesso, grafico settimanale con zona/
   stop/target disegnati, livelli, scomposizione del margine di sicurezza,
   invalidazioni, registro delle tranche).
   (4) **Registro posizioni** in localStorage `tq_positions` (tranche con data/
   quantità/prezzo) e parametri in `tq_planprefs`. Il piano diventa dinamico:
   Compra tranche N → Tieni → Aggiungi tranche → Alleggerisci → Esci.
   **Test**: `node build/test_plan.js` gira su tutte le 193 società e verifica le
   invarianti (zona sotto il fair value, stop sotto la zona, target sopra il
   carico, rischio entro il budget, peso entro il tetto, rr coerente coi livelli).
   Stato al 7/8: 28 "compra", 7 "manca la conferma", 146 fuori dai criteri.
   ⚠️ **Quattro trappole trovate e chiuse** (rileggerle prima di toccare il
   modulo): (a) la zona calcolata solo sul fair value proponeva di comprare SOPRA
   il prezzo di mercato per i titoli molto a sconto — ora si riancora al prezzo;
   (b) il rating registrato usa `_key` e non `ticker` (NOVO-B.CO ≠ NOVO-B), e
   `_key` esiste solo dopo selectCompany: il piano se lo fa passare esplicitamente;
   (c) capitale in euro e prezzi in valuta di bilancio: ogni conversione passa da
   `eurRate`, sia nel sizing sia nel valore delle posizioni aperte;
   (d) la scala del grafico ESCLUDE il target, altrimenti un titolo a +110% di
   upside schiacciava tre anni di prezzo in una riga piatta (il livello fuori
   scala viene ancorato al bordo con una freccia).
   NON è consulenza finanziaria: è un motore di regole deterministico, ogni
   livello è aritmetica sui parametri dichiarati in `Plan.DEFAULTS`.
0q. **(13/7/2026) 4 nuove feature: sensitività DCF, deep-link, badge macro, portafoglio.**
   (1) SENSITIVITÀ LIVE: `Engine.dcfWhatIf(D,{wacc,g,exitM})` (riusa fcff/nopat/ebitda/
   terminalROE/bridge già calcolati) + pannello "E se…" nel DCF con 3 slider che
   ricalcolano fair/upside in tempo reale (listener delegati su #sections, reset ai
   valori base). (2) DEEP-LINK: `#TICKER`/`#vista` nell'URL (setHash/applyHash/
   hashchange); selectCompany e showView aggiornano l'hash; TQ_init fa applyHash all'avvio
   → condivisibile e persiste al cambio lingua (semplificato il vecchio tq_restore, ora
   solo la sezione). (3) BADGE MACRO: `macroProfile(c)` (settore+beta → Ciclica/Difensiva/
   Rate-sensitive/Growth/Alto-basso beta) come chip in #coTags + `macroLink(c)` riga di
   contesto che collega al regime corrente (TQ_MACRO.regime.quad) con link alla Macro.
   (4) PORTAFOGLIO: nuova vista + `PORT` in localStorage `tq_portfolio` {ticker:peso};
   bottone ＋ in header (#coPortfolio), badge sidebar; renderPortfolio con KPI pesati
   (rating/upside medi, somma pesi con warning), tabella pesi editabili (change→setPortWeight),
   Equipesa/Normalizza a 100, esposizione settoriale e profilo macro (barre ciclico/
   difensivo/tassi). Tutto tradotto (statiche in DICT, dinamiche inline T()). Verificato
   IT+EN, 0 errori. NB dcfWhatIf reset ≠ base per ~0,1% (arrotondamento slider exitM).
0p. **(13/7/2026) Allineamento colonne Riclassifiche + buchi Macro.**
   (1) Le 5 tabelle Riclassifiche (ce/sp/rf/cred/mkt) erano `<table>` separate con
   larghezze auto → colonne non allineate tra loro. tbl(head,rows,fixed=true) ora
   genera un colgroup (c-lab/c-num×N/c-cagr×2) + `table-layout:fixed` → colonne
   identiche in tutte le tabelle (verificato: stessi left px). NB: la proj DCF resta
   auto (colonne diverse). (2) Macro: `.sig-grid` da grid a flex (`.sig-card{flex:1 1
   240px}`) → l'ultima riga si allarga, niente più celle vuote nere (i 6 segnali ora
   3+3). (3) La card Curva dei rendimenti aveva il grafico stretto a sx e nero a dx →
   ora `.curve-layout` affianca al grafico una tabella Scadenza/oggi/6 mesi fa/Δ
   (riempie e aggiunge valore). i18n: +Scadenza→Maturity. Verificato IT+EN, 0 errori.
0o. **(13/7/2026) Macro: fix sparkline + recap "La lettura di oggi".**
   (1) Sparkline allineati in fondo alle sig-card (display:flex column + .spark-wrap
   margin-top:auto): via i "buchi" di spazio sotto le card con testo corto. (2) Nuovo
   blocco RECAP dinamico `macroPlaybook(M)` (dopo gli indicatori): combina fase, regime,
   credito HY, recessione, curva (livello + appiattimento), Sahm, VIX, momentum S&P in
   uno score → postura verso le azioni su 4 livelli (Favorevole/Costruttivo/Cauto/
   Difensivo, colore verde/blu/arancio/rosso) con: risposta secca "comprare azioni ora?",
   liste "spinge a favore / frena", "Per le tue analisi su TINAZ QUANT" (come regolare
   multipli/DCF/liquidità), "Cosa può cambiare il quadro" (trigger dinamici su 2s10s/HY/
   Sahm/CPI). Bilingue INLINE (IT/EN via TQ_LANG, non dizionario), si aggiorna coi dati.
   Segnali in macro.py ora hanno "key" stabile (curve/sahm/cpi/fed/hy/recession) per il
   lookup lingua-agnostico. Stato 13/7: "Favorevole" (score alto) con headwinds inflazione
   + appiattimento curva.
0n. **(13/7/2026) Macro estesa col framework di "Global Macro Trading" (G. Gliner).**
   Letto l'epub dalla libreria Apple Books (~/Library/Mobile Documents/…iBooks; NON DRM,
   testo estraibile) e integrati i CONCETTI (non il testo, copyright) come blocchi FRED
   in macro.py + renderMacro: (1) CURVA DEI RENDIMENTI 3M/2Y/5Y/10Y/30Y oggi vs 6 mesi
   fa (DGS3MO/2/5/10/30), con 2s10s e verdetto irripidimento/appiattimento (grafico SVG
   2 linee); (2) REGIME crescita×inflazione = quadrante 2×2 Goldilocks/Surriscaldamento/
   Stagflazione/Raffreddamento (crescita=INDPRO a/a, inflaz=CPI a/a, direzione vs 6m) +
   playbook storico per regime (REGIME_NOTES); (3) 4 CLASSI DI ATTIVO azioni/tassi/
   valute/commodity (SP500/DGS10/DTWEXBGS/DCOILWTICO) con var 6m e sparkline; (4)
   INDICATORI riorganizzati per tipo con badge A/C/R/M (anticipatore/coincidente/
   ritardatario/mercato: PERMIT, ICSA, UMCSENT, INDPRO, PCOPPUSDM, T10YIE…). Tutti i "?"
   e i testi tradotti EN. Nota di attribuzione in fondo (.macro-credit). Il libro resta
   nella libreria, nessun testo copiato. Verificato: regime Surriscaldamento, curva in
   appiattimento (2s10s 0,38 vs 0,68), 4 asset, 14 indicatori con badge, 0 errori.
0m. **(13/7/2026) Watchlist assorbita in "Tutte le aziende"; News senza filtro.**
   Rimossa la vista Watchlist (sidebar, sezione #watchlist, renderWatchlist, wlSort/
   wlGrid/wlCount/watchCount) — al suo posto un selettore **Tutte / ★ Watchlist**
   (`#allScope`, stato `allScope`) nella barra di "Tutte le aziende", combinabile con
   ricerca/filtri/ordinamento; watchlist vuota → messaggio con la stella. Le stelle ☆
   sulle card e nell'header società restano invariate (localStorage tq_watchlist).
   Rimosso anche il filtro Tutte/Watchlist dalla sezione News (era rimasto dai tempi
   delle news per-ticker; i recap sono di mercato). Guard nel restore lingua:
   VIEWS.includes(st.view). Sidebar ora: Home / Tutte le aziende / News / Macro.
0l. **(13/7/2026) Macro potenziata: sparkline + 2 nuovi segnali + "?" esplicativi.**
   macro.py: nuove serie BAMLH0A0HYM2 (spread High Yield: ok<4pp, warn<5,5, bad oltre)
   e RECPROUSM156N (probabilità recessione: ok<15%, warn<40) → 6 segnali; ogni segnale
   ha `spark` (storico ~3 anni ricampionato a ≤60 punti; helper spark()). UI: sparkline
   SVG in ogni card (con linea tratteggiata dello ZERO se la serie la attraversa — utile
   per la curva), didascalia "ultimi 3 anni"; icona **"?"** con popover esplicativo
   (hover/tocco, CSS-only .info/.info-pop) su fase del ciclo, ogni segnale e ogni
   indicatore — testi in MACRO_INFO (app.js), tutti tradotti in EN. NB cache preview
   ostinata sui .js: forzare con fetch(url,{cache:'reload'}) + reload. Punto 6
   (Europa/Italia) escluso su richiesta; restano possibili: curva completa oggi vs 6m,
   breakeven T10YIE, NFCI.
0k. **(13/7/2026) Il recap Bloomberg si traduce in ITALIANO (offline).**
   Installato `argostranslate` (pip, modello en→it locale ~300MB — traduzione OFFLINE,
   niente servizi esterni/chiavi). news_email.py: `translate_digest()` aggiunge a ogni
   digest il campo `tr` con tutti i testi in italiano (+GLOSSARY di correzioni per i
   termini finanziari: "curva di resa"→"curva dei rendimenti" ecc.); tradotto in
   automatico a ogni import; `--retranslate` per l'archivio esistente (fatto sui 4).
   digestHTML e il contesto Macro usano `d.tr` quando la lingua è IT (intestazioni
   sezioni: "Le cinque cose da sapere", "Titoli in movimento"…); in EN resta
   l'originale. NB: il download del modello ha richiesto SSL_CERT_FILE=$(python3 -m
   certifi) (Python senza CA); la traduzione quotidiana è offline e non ne ha bisogno.
   Verificato: IT = contenuto italiano (141 parole-funzione it vs 2 en), EN = originale.
0j. **(12/7/2026) Cambio lingua "in place" + menu impostazioni testuale + i18n completato.**
   (1) Il cambio lingua NON torna più alla home: i18n.js setLang salva in sessionStorage
   `tq_restore` {view, ticker (window.TQ_TICKER), sezione attiva}; TQ_init (app.js) lo
   ripristina dopo il reload (dashboard → selectCompany + activateSection; altre viste
   → showView). Verificato: NVDA/DCF in EN → clic Italiano → NVDA/DCF in IT.
   (2) Menu Impostazioni ristilizzato in SOLO TESTO (niente riquadri, per restare
   omogeneo con future impostazioni): sottovoce "Lingua ▸" (#langRow) che espande
   Italiano/English come testo semplice (attiva = blu grassetto); #langSwitch e wiring
   i18n invariati. In sidebar collassata il menu è nascosto.
   (3) Traduzioni EN completate (segnalazione utente): Cash Flow Operativo (CFO),
   PFN/CIN senza spazi, Target price medio (+peer), Fair value medio + REGOLE per le
   stringhe dinamiche: fasce matrice "(da X,0 a X,9 / in su / in giù)", "Media
   ribilanciata: N — Giudizio", "Media: N — Giudizio", "Totale +N → +M notch",
   "Giudizio — upgrade sullo score: +N notch". Sweep EN con rilevatore largo (accenti
   + parole miste tipo "operativo") su 3 società × tutte le sezioni: 0 residui.
0i. **(12/7/2026) Vista MACRO: ciclo economico + indicatori FRED + contesto.**
   Nuovo `build/macro.py`: scarica le serie FRED via CSV pubblico (fredgraph.csv,
   NESSUNA chiave: T10Y3M, DGS10/2, UNRATE, CPIAUCSL, FEDFUNDS, VIXCLS, DCOILWTICO),
   calcola spread, regola di Sahm, CPI a/a, direzione Fed e classifica la FASE DEL
   CICLO con regole trasparenti (Sahm≥0,50→Contrazione; curva<0→Picco; curva tornata
   positiva+Fed in taglio→Ripresa; altrimenti Espansione). Scrive data/macro.json +
   js/macro-data.js (window.TQ_MACRO). Lanciato ogni giorno da refresh_daily.sh
   (fail-soft). UI: voce "Macro" in sidebar → binario delle 4 fasi con pillola attiva,
   card segnali con semaforo (ok/warn/bad) e note, griglia 8 indicatori, "Cosa
   significa per il modello" (nota per fase) e "Il contesto di oggi" (estratto
   dell'articolo dal Markets Daily importato, con bottone verso News). i18n completo.
   Stato 12/7: fase Espansione, curva +0,71 (minimo 18m −0,27), Sahm +0,07,
   CPI 4,3% (rosso), Fed ferma 3,63%.
0h. **(12/7/2026) News = recap COMPLETO leggibile in pagina (niente click verso Bloomberg).**
   Richiesta utente: leggere tutto il Markets Daily sul sito. news_email.py ora estrae il
   digest STRUTTURATO (title/subtitle, snapshot mercati nome+valore+variazione, "Five
   things" testo integrale, articolo principale con heading euristico + paragrafi, "On
   the move", citazione "Word from …", "One number", "What we're reading") — un oggetto
   per giorno in news['_market']. renderNews li mostra come articoli `<details class=
   "digest">`: l'ultimo aperto, i precedenti ripiegati; snapshot a chip verdi/rossi,
   sezioni con heading blu, citazione, numero grande; unico link = "Apri l'originale ↗"
   nel footer. Verificato su 4 mail reali (6-9/7, 6-7/7 sezioni). ⚠️ COPYRIGHT: il
   contenuto integrale Bloomberg va bene per uso PERSONALE/LOCALE; se il sito verrà
   pubblicato (GitHub Pages, roadmap #2) la sezione News va esclusa o svuotata.
0g. **(12/7/2026) News = archivio 1 MESE di soli "Markets Daily" — FUNZIONANTE.**
   Intenzione utente chiarita: importare SOLO la newsletter Markets Daily (nessun'altra
   mail — il filtro IMAP è mittente noreply@news.bloomberg.com + oggetto) e tenerla in
   archivio ~1 mese (KEEP_DAYS=31), NON sostituita ogni giorno. save() accumula (nuovo
   in testa, >31gg escono, re-import idempotente, cap 600 item). Finestra IMAP default
   7 giorni (recupera i giorni saltati). renderNews: divisori per giorno (.news-day,
   data localizzata "giovedì 9 luglio 2026"), cap 400. Import live verificato: 4 recap
   (6-9/7, 59 punti), doppio run identico, 0 errori console. Agent 14:30
   com.tinazquant.news attivo (la mail arriva alle 13-14; weekend senza newsletter).
   Setup Gmail completato dall'utente con password NUOVA (verificata ≠ da quella
   incollata in chat, che resta ESPOSTA: revocarla su myaccount.google.com/apppasswords
   se ancora presente).
0f. **(11/7/2026) News Bloomberg dalla mail + settings sotto + filtri numerici.**
   (1) Nuovo `build/news_email.py`: parsa la newsletter "Markets Daily" di Bloomberg
   (da file `--eml` o via `--imap` da Gmail) → estrae Cover story, "Five things",
   "On the move", "What we're reading" (16 item/giorno) → li salva in
   `companies.json['news']['_market']` (tiene 10 giorni, re-import idempotente,
   rigenera anche companies-data.js). `refresh_daily.sh` lo lancia ogni giorno dopo
   build.py; SENZA `GMAIL_APP_PASSWORD` in secrets.env salta senza errori (exit 0).
   **Per attivare l'automazione**: creare una password per le app su
   https://myaccount.google.com/apppasswords e poi eseguire `bash build/setup_gmail.sh`
   (chiede la password a input nascosto, la salva in secrets.env — dove GMAIL_USER e il
   segnaposto GMAIL_APP_PASSWORD=CAMBIAMI sono GIÀ pronti — verifica il login e fa il
   primo import). refresh_daily.sh esporta già GMAIL_USER/GMAIL_APP_PASSWORD.
   NB: la creazione della app password è un'operazione sull'account Google dell'utente
   e la fa LUI (l'assistente non accede ad account/credenziali).
   renderNews mostra gli item `_market` con logo "B" (`.ni-bbg`) nel filtro "Tutte"
   (non in Watchlist). Il 9/7 è già importato dal file di esempio.
   (2) Il blocco Impostazioni è spostato SOTTO la nav (menu si apre verso il basso,
   come chiesto). (3) Filtri numerici in "Tutte le aziende" (`#allFilt`): Rating ≥/≤ n
   e Upside ≥/≤ n%, combinabili in AND, input vuoto = inattivo; verificati (44→10
   con rating≥8 e upside≥50, 0 violazioni).
0e. **(10/7/2026) Regola "de-rating strutturale" + fix target negativi + home con card uguali.**
   In `engine.js autoRelevance`: (a) se NTM P/E o NTM EV/Ebitda correnti sono < **50%** della media
   storica (mult5/mult3) → multipli storici ESCLUSI ("de-rating strutturale: … mean reversion
   fuorviante"); (b) se l'EV/Ebitda corrente è < 50% del multiplo implicito dalla retta dei peer →
   peer ESCLUSA ("de-rating specifico"); (c) target ≤ 0 (PFN > EV implicito, es. PFE peer = −29$) →
   metodo escluso come "non calcolabile" invece di essere mediato. Effetti verificati su 44 società:
   ADBE +249%→+112% (resta il DCF), PFE −135%→−48%, 0 target negativi; 12 società hanno almeno
   un'esclusione da de-rating (AMZN, NKE, TGT, GM, WFC, PYPL, DIS, ABBV, PFE, JPM, T, ADBE).
   Motivazioni tradotte in EN (regole regex in i18n.js). HOME: tolta la card Sintesi larga (non
   piaceva); ora `.home-grid` è flex centrato con card TUTTE UGUALI → righe 4/4/3 con l'ultima
   centrata.
0d. **(10/7/2026) Rifiniture UI + indagine ADBE.** (1) Home simmetrica: step-card centrate (numero sopra
   l'icona), griglia analisi a 4 colonne fisse con Sintesi `grid-column: span 2` → 12 celle = 3 righe
   piene (2 colonne ≤1000px, 1 ≤560px). (2) Tasto **← Indietro** (`#coBack`) sopra l'header della scheda
   società: torna alla vista di provenienza (`lastListView` catturata in selectCompany). (3) **Tendina
   Impostazioni** in fondo alla sidebar (`#settingsToggle` + `#settingsMenu`, chevron animato): contiene
   la voce Lingua col selettore IT/EN (stesso `#langSwitch`, il wiring di i18n.js è invariato). Tradotte
   le nuove stringhe. (4) Indagine ADBE +249%: NON è un bug delle formule — multipli storici 5y NTM P/E
   ~43x vs P/E corrente ~12x → mean reversion estrema; stime FMP netIncome +44% anno+1 (probabile mix
   GAAP/non-GAAP); tutti e 3 i metodi alti insieme → l'esclusione outlier (mediana) non scatta. Rimedio:
   toggle rilevanza manuale su NO, o (da valutare) regola auto "de-rating strutturale". NB: universo
   free COMPLETO, 44/44 società caricate (l'automazione ha finito il 10/7).
0c. **(7/7/2026) Home riprogettata** (`#landing`). Tolta la board "Migliori/Peggiori" (ridondante con
   "Tutte le aziende"); al suo posto una spiegazione premium di come funziona il sito: hero invariato +
   "Come funziona" (intro + 3 step) + griglia bento delle **11 analisi** (icona+titolo+descrizione) +
   scala colori del giudizio 10→0 + card "Dati reali" (nota live da boot) + CTA "Esplora tutte le
   aziende" (→ allstocks) e "Apri un esempio" (apre la società top per rating). CSS `.home-*` sui token
   esistenti. app.js reso null-safe sull'assenza della board (renderBoard early-return, listener board
   opzionali) + wiring `[data-view]`/`[data-example]` in `#landing`. Tutte le stringhe nuove tradotte in
   i18n.js. NB: restano inutilizzati (innocui) `renderBoard` e il CSS `.board*`.
0b. **(7/7/2026) Selettore lingua IT/EN** (`js/i18n.js`). Barra sezioni compattata per stare in una riga
   (etichette corte + flex). Grafico DCF sistemato: asse Y a tacche arrotondate (`niceScale`), split
   pieno/trasparente corretto (3 anni analitici + 7 ipotesi). Il cambio lingua traduce a runtime tutto il
   DOM (testo + attributi + tooltip grafici) e passa i numeri a en-US; verificato 0 stringhe IT residue su
   tutte le 11 sezioni. Il selettore è in fondo alla sidebar (in collassato si impila).
0. **(7/7/2026) Ottimizzazione copertura free-tier.** Sondati tutti i 114 US: il piano free sblocca
   solo **44 simboli** (gli altri 70 → HTTP 402, non è rate-limit). build.py ora: prova prima il conto
   economico e se è premium **salta le altre 6 chiamate** (short-circuit); tiene i 402 in
   `premium_locked.json` e li **salta** nelle run successive (ricontrollo ogni 30 gg → si sbloccano da
   soli col piano a pagamento); log distingue `premium` da `scartate`. Rotazione portata a **22** (copre
   i 44 free in 2 giorni). Risultato: da ~20 scarti/run a **0 sprechi**; società salvate 26 → **36**
   (le 8 free residue arrivano al prossimo run automatico). Test offline+live tutti verdi.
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
  la riaggiorna (~entro 2 giorni sui 44 free). Il motore ha comunque i fallback.
- **Simboli "mancanti":** se una USA nota non compare, quasi sempre è **premium (402)** sul piano free —
  vedi `premium_locked.json`. NON è un bug e NON si recupera con retry: serve il piano a pagamento.

## 10. Comandi rapidi
```bash
# aggiornare i dati adesso (aggiunge nuove USA free; salta in automatico i premium)
cd "/Users/tommasotinazzi/TINAZ QUANT/build"; source ./secrets.env; export FMP_API_KEY
python3 build.py --us-only --add-new --limit 20
# forzare il ricontrollo dei simboli bloccati (es. dopo aver attivato il piano a pagamento)
python3 build.py --us-only --tickers AVGO,ORCL,CRM   # --tickers ignora premium_locked.json

# test del motore (devono passare tutti)
python3 build/test_transform.py
node build/test_track.js
node build/test_plan.js            # invarianti del piano operativo su tutte le società
node build/test_portfolio.js       # regole del portafoglio automatico (stop, target, aggiunte, contabilità)
node build/validate.js             # invarianti strutturali dei dati

# aggiornare lo storico prezzi del Piano operativo (Yahoo, nessuna chiave)
python3 build/prices.py            # ~5 minuti per 193 società, scrive data/prices.json + js/prices-data.js

# rifare i BILANCI quando Yahoo ha rifiutato mezzo universo (guarda la riga
# "bilanci: N/M aggiornati oggi" in coda alla run per sapere se serve)
cd "/Users/tommasotinazzi/TINAZ QUANT/build"; python3 build.py --source yahoo --sleep 0.2
python3 build.py --source yahoo --retries 4 --retry-sleep 6   # insistendo di più

# far girare a mano il portafoglio automatico (di norma lo fa il job alle 08:30)
node build/portfolio.js            # esegue la giornata di oggi (rilanciarlo non la ripete)
node build/portfolio.js --dry-run  # mostra cosa farebbe senza scrivere
node build/portfolio.js --reset    # riparte da zero archiviando il vecchio stato

# stato git / commit
cd "/Users/tommasotinazzi/TINAZ QUANT"; git status; git log --oneline

# vedere se l'automazione è attiva
launchctl list | grep tinazquant
```
