# Aequm — Pipeline dati reali

Questi script scaricano i fondamentali reali, li trasformano nello schema del
modello di valutazione e scrivono `../data/companies.json`, che il sito carica
all'avvio. Se il file non esiste, il sito continua a funzionare con i 6 titoli
dimostrativi.

## Due fonti possibili (`--source`)

| | `--source yahoo` (predefinita nello script giornaliero) | `--source fmp` |
|---|---|---|
| Chiave API | **no** | sì (`FMP_API_KEY`) |
| Costo | gratis | gratis ma limitato / a pagamento |
| Copertura | **114 USA + blue chip europee**, tutto ogni giorno | 44 titoli USA sul piano free (gli altri 402) |
| Affidabilità | endpoint **non ufficiali**: possono cambiare | API ufficiale e stabile |

**Perché Yahoo è la fonte principale**: il piano gratuito FMP sblocca solo 44
dei 245 titoli dell'universo e nessuna società europea. Yahoo copre anche
Milano, Parigi, Francoforte, Amsterdam, Madrid, Zurigo, Londra e i mercati
nordici, senza chiave e senza limite giornaliero.

**Il rischio da conoscere**: `yfinance` interroga endpoint interni di Yahoo, non
un'API pubblica con garanzie. Se Yahoo cambia qualcosa, l'aggiornamento fallisce.
Per questo `build.py` **non cancella mai i dati vecchi** quando un titolo non si
scarica: nel peggiore dei casi il sito resta fermo all'ultimo dato buono.

`build/yahoo.py` rimette i dati di Yahoo nella **stessa forma** prodotta da FMP,
così `transform.py` (tutta la logica del modello) resta uno solo per entrambe le
fonti. Si occupa anche di un problema insidioso: molte società europee quotano
in una valuta e pubblicano i bilanci in un'altra (AstraZeneca quota in **penny**
inglesi con conti in **dollari**, Equinor in corone con conti in dollari). I
prezzi vengono quindi convertiti nella valuta di bilancio al **cambio storico**
di ciascun esercizio; senza questa conversione il confronto prezzo/target price
sarebbe sbagliato anche di 100 volte.

```bash
python3 build.py --source yahoo              # tutto l'universo (USA + Europa)
python3 build.py --source yahoo --tickers "MC.PA,SAP.DE"
python3 logos.py                             # loghi mancanti + js/logos-data.js
```

---

## Fonte FMP (storica)

Lo script usa la nuova **API "stable"** di FMP (le vecchie `/api/v3` sono
dismesse per le chiavi create dopo agosto 2025).

## 1. Ottieni una chiave FMP

1. Registrati su <https://site.financialmodelingprep.com/developer/docs>
2. Copia la tua **API key** dalla dashboard.

Ogni società richiede **7 richieste** (income, balance, cashflow, enterprise
values, estimates, profile, quote).

### Limiti del piano GRATUITO (importante)
- **Solo alcuni simboli USA**: il free non è limitato dal *volume* ma da un
  *whitelist per simbolo*. Sondando i 114 `US_TICKERS` (7/7/2026) solo **44**
  restituiscono i bilanci; gli altri **70 rispondono HTTP 402** su ogni endpoint
  tranne `profile`. Anche tutte le europee sono 402. **Non si aggira** con
  pause/retry: serve il piano a pagamento.
- **`premium_locked.json`** (auto-generato): lo script prova prima il conto
  economico e, se è premium, **salta le altre 6 chiamate** e memorizza il simbolo
  come bloccato; nelle run successive lo **salta del tutto** (0 quota sprecata).
  Ogni **30 giorni** lo ricontrolla → se attivi un piano a pagamento i simboli
  rientrano da soli. `--tickers` espliciti ignorano la lista (li prova comunque).
- **250 richieste/giorno**; con i premium saltati, `--rotate 22` copre i 44 free
  in ~2 giorni entro il budget. Massimo **5 anni** di storico per bilancio.

Grazie all'accumulo (vedi `--fresh`), puoi lanciare lo script in **giorni
diversi** per sommare via via nuove società senza perdere quelle già salvate.

### Dati macro (vista "Macro")
`macro.py` scarica le serie FRED via CSV pubblico (`fredgraph.csv`, nessuna chiave
richiesta) e classifica la fase del ciclo con regole trasparenti; gira ogni giorno
da `refresh_daily.sh`.

### Track record (vista "Track record")
`track.js` gira in **Node**, non in Python: carica `js/data.js` + `js/engine.js`
— cioè lo stesso motore del sito — e registra in `data/track.json` che cosa il
modello dice OGGI per ogni società (prezzo, rating, target price). Riusare il
motore invece di riscriverlo garantisce che il rating storicizzato sia
esattamente quello mostrato dal sito.

    node build/track.js              # aggiunge l'istantanea di oggi
    node build/track.js --dry-run    # calcola e stampa, non scrive
    node build/test_track.js         # verifica le statistiche su dati sintetici

Gira ogni giorno da `refresh_daily.sh`, **dopo** `build.py`. È idempotente:
rilanciarlo nello stesso giorno sostituisce l'istantanea invece di duplicarla.

⚠️ `data/track.json` e `js/track-data.js` **vanno committati**: sono lo storico.
Cancellarli azzera il track record, e non è ricostruibile — rifare i rating del
passato sui bilanci di oggi sarebbe look-ahead bias. Le statistiche
(extra-rendimento sul benchmark equipesato, IC di Spearman con correzione per
finestre sovrapposte, hit rate con intervallo di Wilson) stanno in `js/track.js`.

### Piano a pagamento (Starter/Premium)
Sblocca le **società europee**, l'universo completo e limiti molto più alti:
in quel caso decommenta l'uso di `EUROPE_TICKERS` togliendo `--us-only`.

## 2. Esegui il build

```bash
cd tinaz-quant

# imposta la chiave (solo per questa sessione di terminale)
export FMP_API_KEY="LA_TUA_CHIAVE"

# PROVA gratuita: 30 titoli
python3 build/build.py --limit 30

# solo alcune società
python3 build/build.py --tickers AAPL,MSFT,NVDA,RACE.MI,ENEL.MI

# solo USA (consigliato col piano gratuito)
python3 build/build.py --us-only --limit 22

# universo completo incl. Europa (richiede piano a pagamento)
python3 build/build.py

# riparte da zero invece di accumulare
python3 build/build.py --us-only --fresh
```

**Accumulo:** per default lo script mantiene le società già presenti in
`data/companies.json` e vi aggiunge/aggiorna quelle del run corrente. Così, col
piano gratuito, puoi eseguirlo in più giorni per arrivare a molte società.
Usa `--fresh` per ricominciare da capo.

Al termine viene creato/aggiornato `data/companies.json`. Ricarica il sito: la
dashboard si popola con le società reali, ordinate per rating, e la nota mostra
il numero di società e la data di aggiornamento.

## 3. Cosa viene stimato automaticamente

Il modello Excel usa anche **input di giudizio** che nessuna API fornisce. Lo
script li stima con euristiche sui dati reali (puoi modificarli a mano nel JSON):

| Input | Come viene stimato |
|-------|--------------------|
| Profilo di business (10 criteri) | rischio paese, volatilità storica dei ricavi, margini, R&S/ricavi, dimensione |
| 12 domande qualitative | CAGR atteso, margine lordo, beta, cash conversion, ROE medio, TSR storico |
| Ipotesi DCF | crescita da stime analisti in dissolvenza verso g, D&A% e capex% storici, payout, multiplo di uscita = EV/EBITDA storico |
| Parametri WACC | beta FMP, D/E corrente, tax rate effettivo, country risk premium per paese |
| Multipli storici | calcolati da enterprise value e fondamentali reali (media 3-5 anni) |

Voci non desumibili dai dati (management, azionariato, ESG, short interest,
quota del fondatore…) restano su valori neutri.

## 4. Aggiornamento automatico (opzionale)

Il workflow `.github/workflows/refresh.yml` rigenera `data/companies.json` ogni
settimana. Per attivarlo, nel repo GitHub:

1. **Settings → Secrets and variables → Actions → New repository secret**
2. Nome: `FMP_API_KEY`, valore: la tua chiave.

Il workflow committa il JSON aggiornato; con GitHub Pages il sito si aggiorna da
solo.

## 5. Fedeltà al metodo (slide "Corso di Analisi Fondamentale")

Il motore di calcolo (js/engine.js) segue le formule delle slide:

- **Profilo finanziario**: 7 driver con score INTERO 0-6, scelto interpolando
  tra le soglie di fascia e arrotondando alla soglia più vicina. Estremi:
  fatturato >20mld→6/<100mln→0; Ebitda margin >60%→6/negativo→0; ROA >30%→6;
  ICR >20x→6 (oneri nulli→6); Leverage <0,5x o cassa netta→6/>6,5x→0;
  FCF Leverage >25%→6/<-10%→0; PFN/CIN <10%→6/>95% o CIN negativo→0.
- **DCF**: imposte calcolate sull'EBT (gap Ebitda-EBT margin mantenuto dal
  3° anno di stima in poi); capex mai inferiori ai D&A; multiplo di uscita =
  media tra EV/Ebitda LTM 5y della società e multiplo medio dei peer.
- **Multipli storici**: medie separate a 5 e 3 anni; target NTM su metriche
  anno+3 e LTM su anno+2; media dei due target.

### Dati non calcolabili esattamente da FMP (approssimazioni dichiarate)
| Input del metodo | Fonte prevista dalle slide | Approssimazione usata |
|---|---|---|
| Multipli NTM storici | Tikr (medie dei multipli forward) | EV(t)/grandezza(t+1) realizzata |
| Beta, D/E e tax di settore | Damodaran "Betas by Industry" | beta della società (FMP) + suo D/E |
| ERP e CRP | Damodaran (mensile) | costanti: ERP 4,6%, CRP per Paese |
| EV/Ebitda di settore (exit) | Damodaran | media dei peer nel dataset |
| Driver qualitativi discrezionali | giudizio dell'analista | euristiche sui dati o valore neutro |
| Peso divisione principale, stagionalità | Segment reporting/bilancio | valore neutro (4-5) |
| Linee committed, annunci M&A/dividendi | press release | 30% cassa; dividendi attesi anno 1 |
