# TINAZ QUANT — Pipeline dati reali

Questo script scarica i fondamentali reali e aggiornati da **Financial Modeling
Prep (FMP)** per l'S&P 500 + le principali società europee, li trasforma nello
schema del modello di valutazione e scrive `../data/companies.json`, che il sito
carica automaticamente all'avvio. Se il file non esiste, il sito continua a
funzionare con i 6 titoli dimostrativi.

Lo script usa la nuova **API "stable"** di FMP (le vecchie `/api/v3` sono
dismesse per le chiavi create dopo agosto 2025).

## 1. Ottieni una chiave FMP

1. Registrati su <https://site.financialmodelingprep.com/developer/docs>
2. Copia la tua **API key** dalla dashboard.

Ogni società richiede **7 richieste** (income, balance, cashflow, enterprise
values, estimates, profile, quote).

### Limiti del piano GRATUITO (importante)
- **Solo società USA**: i bilanci dei titoli europei rispondono HTTP 402
  (servono un piano a pagamento). Con la chiave free lo script scarica solo la
  lista `US_TICKERS` (le europee vengono saltate automaticamente).
- **250 richieste/giorno** + limiti di frequenza a raffica: in un singolo run
  si riescono a scaricare realisticamente **~15-25 società USA**.
- Massimo **5 anni** di storico per bilancio (già impostato).

Grazie all'accumulo (vedi `--fresh`), puoi lanciare lo script in **giorni
diversi** per sommare via via nuove società senza perdere quelle già salvate.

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

### News (piano a pagamento)
Ad ogni run lo script prova a scaricare le ultime news per ogni titolo
(endpoint `news/stock`). Sul piano gratuito risponde 402 e viene ignorato;
con il piano a pagamento le news finiscono in `data/companies.json` (chiave
`news`) e appaiono nella sezione News del sito.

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
