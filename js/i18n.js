/* ============================================================
   TINAZ QUANT — i18n (IT / EN)
   ------------------------------------------------------------
   Il sito è scritto in italiano. Questo modulo, quando la lingua
   scelta è "en", traduce a runtime TUTTO il testo renderizzato
   (HTML statico + sezioni generate da app.js) tramite un dizionario
   IT→EN e alcune regole per le frasi con valori interpolati.
   I numeri cambiano da soli perché app.js/boot.js leggono
   window.TQ_LOCALE. Le stringhe non presenti nel dizionario
   restano in italiano (fallback pulito).
   Caricato PRIMA di app.js/boot.js così le globali sono pronte.
   ============================================================ */
(function () {
  "use strict";

  var LANG = "it";
  try { LANG = localStorage.getItem("tq_lang") || "it"; } catch (e) {}
  if (LANG !== "en" && LANG !== "it") LANG = "it";
  window.TQ_LANG = LANG;
  window.TQ_LOCALE = LANG === "en" ? "en-US" : "it-IT";

  // ---------- Dizionario IT → EN (match esatto sul testo di un nodo/attributo) ----------
  var DICT = {
    // -- chrome / navigazione --
    "Tutte le aziende": "All companies",
    "Navigazione": "Navigation",
    "Comprimi o espandi la barra laterale": "Collapse or expand the sidebar",
    "Comprimi/espandi": "Collapse/expand",
    "In evidenza": "Featured",
    "Criterio": "Criterion",
    "Mostra in alto": "Show at top",
    "Migliori": "Top",
    "Peggiori": "Bottom",
    "Ordina": "Sort",
    "Cerca un'azienda…": "Search a company…",
    "Cerca tra tutte le aziende": "Search all companies",
    "Filtro news": "News filter",
    "Ambito": "Scope",
    "Tutte": "All",
    "Nessuna azienda trovata.": "No company found.",
    "Nessuna notizia per il filtro selezionato.": "No news for the selected filter.",
    "La tua watchlist è vuota.": "Your watchlist is empty.",
    "Tocca la stella": "Tap the star",
    "su un'azienda per aggiungerla o rimuoverla dai preferiti.": "on a company to add or remove it from favorites.",
    "Tocca la stella ☆ su un'azienda per salvarla qui.": "Tap the ☆ star on a company to save it here.",
    "Dati reali (Financial Modeling Prep, valori in milioni).": "Real data (Financial Modeling Prep, values in millions).",
    "TINAZ QUANT · Modello di analisi fondamentale e valutazione azionaria · Non costituisce consulenza finanziaria.":
      "TINAZ QUANT · Fundamental analysis and equity valuation model · Not investment advice.",
    "Aggiungi alla watchlist": "Add to watchlist",
    "Rimuovi dalla watchlist": "Remove from watchlist",
    "Watchlist": "Watchlist",

    // -- card società (griglia) --
    "Prezzo": "Price",
    "Prezzo attuale": "Current price",
    "attuale": "current",
    "Target medio": "Avg. target",
    "Valore target medio": "Average target value",
    "Upside/Downside": "Upside/Downside",

    // -- barra sezioni (etichette corte) --
    "Sezioni analisi": "Analysis sections",
    "Sintesi": "Summary",
    "Riclassifiche": "Restated",
    "Business": "Business",
    "Finanziario": "Financial",
    "Rating": "Rating",
    "Liquidità": "Liquidity",
    "Qualitativo": "Qualitative",
    "Multipli": "Multiples",
    "Peer": "Peer",

    // -- SINTESI --
    "Rilevante": "Relevant",
    "SI": "YES",
    "NO": "NO",
    "Forzato manualmente su SI": "Manually forced to YES",
    "Forzato manualmente su NO": "Manually forced to NO",
    "Auto: metodo applicabile": "Auto: method applicable",
    "Valutazione di mercato — prospetto di sintesi": "Market valuation — summary",
    "Media dei tre metodi di valutazione": "Average of the three valuation methods",
    "Valore target medio dell'azione": "Average target value per share",
    "Score della rating matrix": "Rating matrix score",
    "Impatto della valutazione sulla liquidità (in notch)": "Impact of the liquidity assessment (in notches)",
    "Impatto della valutazione qualitativa di mercato (in notch)": "Impact of the qualitative market assessment (in notches)",
    "Impatto della valutazione quantitativa di mercato (in notch)": "Impact of the quantitative market assessment (in notches)",
    "Composizione dello score": "Score composition",
    "Notch applicati allo score della rating matrix (1 notch = ⅓ di punto)": "Notches applied to the rating matrix score (1 notch = ⅓ point)",

    // -- giudizi / fasce (engine) --
    "Eccellente": "Excellent",
    "Ottimo": "Great",
    "Molto buono": "Very good",
    "Buono": "Good",
    "Discreto": "Fair",
    "Soddisfacente": "Satisfactory",
    "Sufficiente": "Sufficient",
    "Insufficiente": "Insufficient",
    "Gravemente insufficiente": "Severely insufficient",
    "Grav. insufficiente": "Sev. insufficient",
    "Debole": "Weak",
    "Critico": "Critical",
    "Critica": "Critical",
    "Molto solido": "Very solid",
    "Solido": "Solid",
    "Stabile": "Stable",
    "Poco stabile": "Shaky",
    "Logoro": "Worn",
    "Pericolante": "Precarious",
    "Rischioso": "Risky",
    "Eccellente (5,0-6,0)": "Excellent (5.0-6.0)",
    "Ottimo (4,0-4,9)": "Great (4.0-4.9)",
    "Buono (3,0-3,9)": "Good (3.0-3.9)",
    "Sufficiente (2,0-2,9)": "Sufficient (2.0-2.9)",
    "Insufficiente (1,0-1,9)": "Insufficient (1.0-1.9)",
    "Grav. insufficiente (0,0-0,9)": "Sev. insufficient (0.0-0.9)",
    "Soglie di valutazione": "Rating thresholds",
    "Fascia": "Band",

    // -- RICLASSIFICHE --
    "Riclassifiche di bilancio": "Reclassified financial statements",
    "Riclassifiche ITA/ING": "Reclassified IT/EN",
    "Consuntivi e stime (in milioni)": "Actuals and estimates (in millions)",
    "Conto Economico": "Income statement",
    "Stato Patrimoniale": "Balance sheet",
    "Rendiconto Finanziario": "Cash flow statement",
    "var. % a/a": "YoY %",
    "variaz. %": "chg %",
    "variaz. a/a %": "YoY chg %",
    // righe di bilancio comuni
    "Ricavi": "Revenue",
    "Ammortamenti (−)": "D&A (−)",
    "Imposte sul reddito": "Income taxes",
    "Risomma ammortamenti (+)": "Add back D&A (+)",
    "Variazione CCN": "Change in NWC",
    "Free Cash Flow": "Free Cash Flow",
    "Ricavi ed Ebitda": "Revenue and Ebitda",
    "Ricavi ed Ebitda per anno": "Revenue and Ebitda by year",
    "Margini": "Margins",
    "Ebit margin %": "Ebit margin %",
    "Patrimonio Netto di Gruppo": "Group equity",
    "Patrimonio di Terzi": "Minority interests",
    "Utile degli azionisti della Capogruppo": "Profit attributable to parent shareholders",
    "Dividendi ed acqu. azioni proprie": "Dividends and buybacks",
    "Variazione del Capitale Circolante": "Change in working capital",
    "Variazione Posizione Finanziaria Netta": "Change in net financial position",
    "Oneri finanziari lordi": "Gross financial charges",

    // -- PROFILO DI BUSINESS --
    "Profilo di business": "Business profile",
    "Profilo di business ↓ · Profilo finanziario →": "Business profile ↓ · Financial profile →",
    "Media dei punteggi × 6/7, come nel modello. Determina la riga della matrice del rating.":
      "Average of the scores × 6/7, as in the model. Sets the row of the rating matrix.",
    "Dieci criteri qualitativi: i valori proposti sono stimati automaticamente dai dati —":
      "Ten qualitative criteria: the proposed values are automatically estimated from the data —",
    "modificali con i menu": "edit them with the menus",
    "modificale con i menu": "edit them with the menus",
    "per inserire il tuo giudizio (scala 0-7, situazione competitiva e barriere 0-11)":
      "to enter your own judgement (scale 0-7, competitive situation and barriers 0-11)",
    "per inserire il tuo giudizio": "to enter your own judgement",
    "ripristina automatici": "reset to automatic",
    "ripristina automatiche": "reset to automatic",
    "Criterio": "Criterion",
    "Componente": "Component",
    "Valore": "Value",
    "Voce": "Item",
    "Metrica": "Metric",
    "Valore medio 3 anni": "3-year average",
    "Score": "Score",
    // criteri business (data.js)
    "Dimensione dei Ricavi": "Revenue size",
    "Crescita attesa del settore": "Expected sector growth",
    "Crescita del settore": "Sector growth",
    "Crescita attesa (CAGR)": "Expected growth (CAGR)",
    "Indice di volatilità di ricavi/Ebitda": "Revenue/Ebitda volatility index",
    "Volatilità del settore": "Sector volatility",
    "Indice di volatilità di ricavi/Ebitda": "Revenue/Ebitda volatility index",
    "Peso di ricavi/Ebitda del 1° o 2° semestre": "Weight of revenue/Ebitda in the 1st or 2nd half",
    "Stagionalità del settore": "Sector seasonality",
    "Concentrazione del mercato e posizionamento": "Market concentration and positioning",
    "Situazione competitiva": "Competitive situation",
    "Barriere all'entrata": "Barriers to entry",
    "Rischio tecnologico": "Technology risk",
    "Spese in R&S / Ricavi": "R&D spend / Revenue",
    "Qualità del management": "Management quality",
    "Esperienza, track record, giudizio Glassdoor": "Experience, track record, Glassdoor rating",
    "Solidità della proprietà e accesso ai capitali": "Ownership strength and access to capital",
    "Azionariato e accesso ai mercati": "Ownership and access to markets",
    "Diversificazione di business": "Business diversification",
    "Ricavi dal business principale sul totale": "Core-business revenue as a share of total",
    "Concentrazione del mercato e posizionamento": "Market concentration and positioning",
    "Ricavi della prima regione/paese sul totale": "Top region/country revenue as a share of total",
    "Vantaggio competitivo, concessioni, CIN": "Competitive advantage, concessions, NIC",
    "Total Shareholder Return negli ultimi 5 anni": "Total Shareholder Return over the last 5 years",

    // -- PROFILO FINANZIARIO --
    "Profilo finanziario": "Financial profile",
    "La griglia del foglio \"Profilo finanziario\" (* = o posizione di cassa netta)":
      "The grid of the \"Financial profile\" sheet (* = or net cash position)",
    "posizione di cassa netta": "net cash position",
    ": leverage, FCF leverage e PFN/CIN in fascia Eccellente": ": leverage, FCF leverage and net debt/NIC in the Excellent band",
    "Dimensione dei Ricavi": "Revenue size",
    "Ebitda Margin (Ebitda/Ricavi)": "Ebitda margin (Ebitda/Revenue)",
    "Return on Assets (Ebit/CIN)": "Return on assets (Ebit/NIC)",
    "Interest Coverage (Ebitda/Oneri Fin.)": "Interest coverage (Ebitda/Fin. charges)",
    "Leverage (PFN/Ebitda)": "Leverage (net debt/Ebitda)",
    "FCF Leverage (FCF/PFN)": "FCF leverage (FCF/net debt)",
    "PFN / Capitale Investito Netto": "Net debt / Net invested capital",

    // -- MATRICE DEL RATING --
    "Matrice del rating": "Rating matrix",
    "Determina la colonna della matrice del rating.": "Sets the column of the rating matrix.",

    // -- LIQUIDITÀ --
    "Analisi di liquidità": "Liquidity analysis",
    "Fonti": "Sources",
    "Impieghi": "Uses",
    "Totale": "Total",
    "Totale fonti": "Total sources",
    "Totale impieghi": "Total uses",
    "Totale fonti / Totale impieghi": "Total sources / Total uses",
    "Indice di liquidità": "Liquidity ratio",
    "L'indice misura la capacità di coprire gli impegni di breve con le fonti disponibili.":
      "The ratio measures the ability to cover short-term commitments with available sources.",
    "⚠︎ Liquidità critica: il modello raccomanda di evitare l'investimento.":
      "⚠︎ Critical liquidity: the model recommends avoiding the investment.",
    "Cassa a bilancio": "Cash on balance sheet",
    "Free Cash Flow (se positivo) atteso nei prox 12-18 mesi": "Free Cash Flow (if positive) expected in the next 12-18 months",
    "Free Cash Flow (se negativo) nei prox 12-18 mesi": "Free Cash Flow (if negative) in the next 12-18 months",
    "non tirate": "undrawn",
    "Eventuali aumenti di capitale annunciati": "Any announced capital increases",
    "Cessione di asset annunciata": "Announced asset disposal",
    "Altre fonti": "Other sources",
    "Debiti finanziari a breve termine": "Short-term financial debt",
    "Eventuali acquisti di asset annunciati": "Any announced asset purchases",
    "Eventuali dividendi annunciati": "Any announced dividends",
    "Altri impieghi": "Other uses",
    "Evitare l'investimento": "Avoid the investment",
    "Evitare l'investimento (liquidità critica)": "Avoid the investment (critical liquidity)",

    // -- QUALITATIVO --
    "Profilo di mercato — valutazione qualitativa": "Market profile — qualitative assessment",
    "Dodici domande sul titolo (Σ risposte ÷ 3 = notch sul rating): le risposte proposte sono automatiche —":
      "Twelve questions on the stock (Σ answers ÷ 3 = notch on the rating): the proposed answers are automatic —",
    "Il fondatore ha almeno il 5% della società?": "Does the founder hold at least 5% of the company?",
    "Il ROE medio degli ultimi 3 anni è superiore al 15%?": "Is the average ROE of the last 3 years above 15%?",
    "La cash conversion della società è soddisfacente?": "Is the company's cash conversion satisfactory?",

    // -- MULTIPLI --
    "Valutazione con il metodo dei multipli storici": "Valuation with the historical multiples method",
    "Multipli medi a 5 e 3 anni applicati alle metriche prospettiche (NTM → anno +3, LTM → anno +2), con passaggio da EV a equity tramite la PFN":
      "5- and 3-year average multiples applied to forward metrics (NTM → year +3, LTM → year +2), bridging from EV to equity via net debt",
    "Media 5y": "5y avg",
    "Media 3y": "3y avg",
    "Multiplo": "Multiple",
    "Multiplo target": "Target multiple",
    "Target medio (multipli 5y)": "Avg. target (5y multiples)",
    "Target medio (multipli 3y)": "Avg. target (3y multiples)",
    "Δ vs prezzo": "Δ vs price",

    // -- PEER --
    "Regressione tra multipli prospettici e crescita attesa dei peer: il multiplo target della società deriva dalla retta (pendenza × CAGR + intercetta)":
      "Regression between forward multiples and expected peer growth: the company's target multiple comes from the line (slope × CAGR + intercept)",
    "Retta di regressione — EV/Ebitda vs crescita": "Regression line — EV/Ebitda vs growth",
    "Retta di regressione — EV/Ebitda vs crescita Ebitda": "Regression line — EV/Ebitda vs Ebitda growth",
    "Dai multipli target al prezzo": "From target multiples to price",
    "Regressione EV/Ebitda vs crescita Ebitda": "EV/Ebitda regression vs Ebitda growth",
    "Regressione": "Regression",
    "Retta di regressione": "Regression line",
    "Pendenza della regressione": "Regression slope",
    "Intercetta della regressione": "Regression intercept",
    "EV implicito": "Implied EV",
    "Multiplo EV/Ebitda di uscita": "Exit EV/Ebitda multiple",
    "CAGR Ebitda atteso": "Expected Ebitda CAGR",
    "Società analizzata": "Analyzed company",

    // -- WACC --
    "Calcolo del WACC": "WACC calculation",
    "Pesi della struttura finanziaria": "Capital structure weights",
    "Struttura finanziaria": "Capital structure",
    "Costo dei mezzi propri": "Cost of equity",
    "Costo del debito e tassazione": "Cost of debt and taxation",
    "D/E di settore": "Sector D/E",
    "Tax rate di settore": "Sector tax rate",
    "Tax rate implicito nelle stime": "Tax rate implied in estimates",
    "Tax rate utilizzato": "Tax rate used",
    "Debiti finanziari lordi medi": "Average gross financial debt",
    "kd e tax": "kd and tax",
    "Altri aggiustamenti per rischi specifici": "Other adjustments for specific risks",
    "Rischio paese": "Country risk",
    "Tasso di sconto applicato ai flussi di cassa del DCF.": "Discount rate applied to the DCF cash flows.",

    // -- DCF --
    "Terminal Value — formula di Gordon": "Terminal Value — Gordon formula",
    "Terminal Value — exit a 10 anni": "Terminal Value — exit at year 10",
    "Metodo 1 — Gordon": "Method 1 — Gordon",
    "Metodo 2 — Exit multiple": "Method 2 — Exit multiple",
    "NOPAT per Terminal Value": "NOPAT for Terminal Value",
    "Ebitda atteso a fine periodo": "Expected Ebitda at end of period",
    "Valore attuale dell'EV": "Present value of EV",
    "Valore attuale del Terminal Value": "Present value of Terminal Value",
    "Valore intrinseco dell'Equity": "Intrinsic equity value",
    "Valore intrinseco dell'azione": "Intrinsic value per share",
    "+ DCF dei flussi 1-10": "+ DCF of flows 1-10",
    "− Posizione Finanziaria Netta": "− Net financial position",
    "Sensitivity — WACC × multiplo di uscita": "Sensitivity — WACC × exit multiple",
    "E se… — sensitività interattiva": "What if… — interactive sensitivity",
    "Muovi le ipotesi e osserva come cambiano fair value e upside. I valori di partenza sono quelli del modello.":
      "Move the assumptions and watch fair value and upside change. The starting values are the model's.",
    "Crescita perpetua (g)": "Perpetual growth (g)",
    "Exit multiple EV/Ebitda": "Exit EV/Ebitda multiple",
    "Fair value": "Fair value",
    "Ripristina": "Reset",
    "Portafoglio": "Portfolio",
    "Portafoglio simulato": "Simulated portfolio",
    "Aggiungi al portafoglio": "Add to portfolio",
    "Prezzo per azione al variare di WACC (righe) e crescita perpetua (colonne)":
      "Price per share as WACC (rows) and perpetual growth (columns) vary",
    "Prezzo per azione al variare di WACC (righe) e EV/Ebitda di uscita (colonne)":
      "Price per share as WACC (rows) and exit EV/Ebitda (columns) vary",
    "anni di stima (trasparenti)": "estimate years (transparent)",

    // -- reasons (engine) --
    "società in perdita: multipli non applicabili": "loss-making company: multiples not applicable",
    "target non calcolabile (valore implicito negativo)": "target not computable (negative implied value)",
    "target non calcolabile (la PFN supera l'EV implicito dai peer)": "target not computable (net debt exceeds the peer-implied EV)",
    "DCF non calcolabile con le ipotesi correnti": "DCF not computable with current assumptions",
    "target fuori scala rispetto agli altri metodi (>±75% dalla mediana)": "target out of range vs the other methods (>±75% from the median)",
    "Target price con metodo dei multipli storici": "Target price with the historical multiples method",
    "Target price con peer analysis": "Target price with peer analysis",
    "Fair value con metodo del DCF": "Fair value with the DCF method",

    // -- righe / etichette scoperte a runtime (riclassifiche, indici, WACC, DCF, qualitativo) --
    "CAGR stime": "CAGR estimates",
    "CAGR Ricavi": "Revenue CAGR",
    "CAGR EPS": "EPS CAGR",
    "% su ricavi": "% of revenue",
    "% su debito": "% of debt",
    "vs Capitalizzazione di mercato": "vs market cap",
    "Posizione Finanziaria Netta (PFN)": "Net financial position (NFP)",
    "di cui Cassa": "of which cash",
    "di cui Crediti finanziari a breve": "of which short-term financial receivables",
    "di cui Debiti Finanziari Lordi a breve": "of which short-term gross financial debt",
    "di cui Debiti Finanziari Lordi a m.l. termine": "of which medium/long-term gross financial debt",
    "Capitale Investito Netto (Totale Fonti)": "Net invested capital (Total sources)",
    "Indici di credito": "Credit ratios",
    "Indici di mercato": "Market ratios",
    "Debiti Fin. Lordi/Ebitda (Gross Leverage)": "Gross financial debt/Ebitda (Gross leverage)",
    "FFO/Debiti Fin. Lordi (Payback ratio 1)": "FFO/gross financial debt (Payback ratio 1)",
    "FCF/Debiti Fin. Lordi (Payback ratio)": "FCF/gross financial debt (Payback ratio)",
    "Utile per azione (EPS)": "Earnings per share (EPS)",
    "Cash Flow Operativo (CFO)": "Operating Cash Flow (CFO)",
    "PFN/Capitale Investito Netto": "Net debt/Net invested capital",
    "Target price medio": "Average target price",
    "Target price medio (peer)": "Average target price (peer)",
    "Fair value medio": "Average fair value",
    "FCFF (stima analitica)": "FCFF (analytical estimate)",
    "ipotesi di modello (anni 4-10)": "model assumption (years 4-10)",
    "Tasso di crescita perpetua (g)": "Perpetual growth rate (g)",
    "Tasso di reinvestimento implicito (g/ROE)": "Implied reinvestment rate (g/ROE)",
    "− PFN (cassa, investimenti, debiti)": "− Net debt (cash, investments, debt)",
    "Beta (raw) di settore": "Sector (raw) Beta",
    "D/E della società (debito lordo / mkt cap)": "Company D/E (gross debt / mkt cap)",
    "Re-levered Beta adj. (formula di Blume ⅔β + ⅓)": "Re-levered Beta adj. (Blume formula ⅔β + ⅓)",
    "kd = oneri / debiti medi": "kd = charges / average debt",
    "Debiti finanziari lordi (D)": "Gross financial debt (D)",
    "Ebitda/Oneri Fin. Lordi (Coverage)": "Ebitda/Gross fin. charges (Coverage)",
    "Oneri finanziari lordi (ultimo esercizio)": "Gross financial charges (last year)",
    "Score di mercato qualitativo (Σ risposte ÷ 3) applicato al giudizio finale.": "Qualitative market score (Σ answers ÷ 3) applied to the final rating.",
    "Su questo score si applicano i notch di liquidità, qualitativo e quantitativo per il giudizio finale. Scala 10 → 0 (1 = fallimento entro 6 mesi, 0 = società fallita).": "On this score the liquidity, qualitative and quantitative notches are applied for the final rating. Scale 10 → 0 (1 = failure within 6 months, 0 = failed company).",
    "Valutazione quantitativa: se il target price è < −10% del prezzo: −2 · tra −10% e 0: −1 · tra 0 e +20%: 0 · tra +20% e +35%: +1 · > +35%: +2.": "Quantitative assessment: if the target price is < −10% of price: −2 · between −10% and 0: −1 · between 0 and +20%: 0 · between +20% and +35%: +1 · > +35%: +2.",
    "Stati Uniti": "United States",
    "Italia": "Italy",

    // -- domande qualitative (data.js) e range risposte --
    "Il CAGR del fatturato per i prossimi 3 anni è >25%?": "Is revenue CAGR over the next 3 years >25%?",
    "La società ha un brand o una tecnologia riconosciuta dai suoi stakeholder e \"resistente\" nel tempo?": "Does the company have a brand or technology recognized by its stakeholders and \"resilient\" over time?",
    "Concentrazione su un singolo mercato, cliente, driver o fonte di approvvigionamento che può essere critico e impattare la volatilità del titolo?": "Concentration on a single market, customer, driver or supply source that could be critical and affect the stock's volatility?",
    "Il Beta della società negli ultimi 5 anni è < 1,3?": "Is the company's Beta over the last 5 years < 1.3?",
    "Lo short interest sul titolo è <15% delle azioni?": "Is the short interest on the stock <15% of shares?",
    "La società può operare in maniera autonoma senza chiedere risorse agli azionisti per i prossimi 3 anni?": "Can the company operate autonomously without asking shareholders for resources over the next 3 years?",
    "La società ha un rating ESG (MSCI o equivalente) elevato o troppo basso?": "Does the company have a high or too-low ESG rating (MSCI or equivalent)?",
    "Il bilancio e le informazioni disponibili sono chiari su business, mercato, concorrenti e grandezze finanziarie?": "Are the financials and available information clear on business, market, competitors and financial figures?",
    "(+1 o 0)": "(+1 or 0)",
    "(0 o -1)": "(0 or -1)",
    "(0 se minore, -1 se maggiore o uguale)": "(0 if lower, -1 if greater or equal)",
    "(+2 se >80%, +1 se 40-80%, 0 se 0-40%, -1 se negativa)": "(+2 if >80%, +1 if 40-80%, 0 if 0-40%, -1 if negative)",
    "(+1 se >15%, 0 se 4-15%, -1 se <4%)": "(+1 if >15%, 0 if 4-15%, -1 if <4%)",
    "(+1 se ≥AA, -1 se ≤B, 0 altrimenti)": "(+1 if ≥AA, -1 if ≤B, 0 otherwise)",
    "(+1 se >15%, 0 se 0-15%, -1 se <0%)": "(+1 if >15%, 0 if 0-15%, -1 if <0%)",

    // -- HOME "come funziona" --
    "Come funziona": "How it works",
    "TINAZ QUANT replica passo per passo il metodo di analisi fondamentale e valutazione azionaria usato da analisti ed equity research. Scegli una società: il modello calcola in automatico un'analisi completa — dai bilanci riclassificati al giudizio finale — con dati reali sempre aggiornati.":
      "TINAZ QUANT reproduces, step by step, the fundamental analysis and equity valuation method used by analysts and equity research. Pick a company: the model automatically computes a full analysis — from the reclassified financials to the final verdict — with real, always up-to-date data.",
    "Scegli una società": "Pick a company",
    "Dalla lista completa o dalla tua watchlist di preferiti.": "From the full list or your favorites watchlist.",
    "Il modello calcola tutto": "The model computes everything",
    "Undici analisi collegate, dai bilanci al DCF, sulle stesse formule del metodo.": "Eleven linked analyses, from the financials to the DCF, on the method's exact formulas.",
    "Leggi il giudizio": "Read the verdict",
    "Un rating sintetico da 10 a 0, con target price medio e upside.": "A synthetic rating from 10 to 0, with average target price and upside.",
    "Le undici analisi": "The eleven analyses",
    "Ogni scheda società è divisa in queste sezioni, nell'ordine del metodo.": "Every company page is split into these sections, in the method's order.",
    "Mkt qualitativo": "Qualitative market",
    "Multipli storici": "Historical multiples",
    "Il giudizio finale che combina tutto: rating, target price e upside.": "The final verdict combining everything: rating, target price and upside.",
    "Conto economico, stato patrimoniale e rendiconto riclassificati: consuntivi e stime.": "Reclassified income statement, balance sheet and cash flow: actuals and estimates.",
    "Dieci driver qualitativi (paese, crescita, barriere, management…) → riga della matrice.": "Ten qualitative drivers (country, growth, barriers, management…) → the matrix row.",
    "Sette metriche quantitative (margini, ROA, coverage, leva…) → colonna della matrice.": "Seven quantitative metrics (margins, ROA, coverage, leverage…) → the matrix column.",
    "Business × finanziario danno il rating di base della società.": "Business × financial give the company's base rating.",
    "Fonti e impieghi dei prossimi 12-18 mesi → capacità di coprire gli impegni.": "Sources and uses over the next 12-18 months → ability to cover commitments.",
    "Dodici domande sul titolo (Σ ÷ 3) che aggiustano il rating in notch.": "Twelve questions on the stock (Σ ÷ 3) that adjust the rating in notches.",
    "Multipli 5y/3y applicati alle metriche prospettiche → target price.": "5y/3y multiples applied to forward metrics → target price.",
    "Regressione multiplo ↔ crescita sui comparabili → target price.": "Multiple ↔ growth regression on comparables → target price.",
    "Costo del capitale con beta di settore (Damodaran) e struttura finanziaria.": "Cost of capital with sector beta (Damodaran) and capital structure.",
    "Flussi di cassa a 10 anni scontati, con Terminal Value Gordon ed exit multiple.": "10-year discounted cash flows, with Gordon Terminal Value and exit multiple.",
    "Il giudizio finale": "The final verdict",
    "Il rating combina la matrice business × finanziario con gli aggiustamenti in notch di liquidità, qualità e valutazione di mercato, su una scala da 10 a 0.":
      "The rating combines the business × financial matrix with the notch adjustments for liquidity, quality and market valuation, on a scale from 10 to 0.",
    "10 · Eccellente": "10 · Excellent",
    "6 · Solido": "6 · Solid",
    "3 · Debole": "3 · Weak",
    "0 · Critico": "0 · Critical",
    "Dati reali, sempre aggiornati": "Real data, always up to date",
    "Esplora tutte le aziende →": "Explore all companies →",
    "Apri un esempio": "Open an example",

    // -- impostazioni / tasto indietro --
    "Impostazioni": "Settings",
    "Lingua": "Language",
    "← Indietro": "← Back",
    "Torna alla lista": "Back to the list",

    // -- filtri numeriche (Tutte le aziende) --
    "Filtri": "Filters",
    "Maggiore o minore": "Greater or lower",
    "Soglia rating": "Rating threshold",
    "Soglia upside": "Upside threshold",

    // -- news --
    "Le news dei titoli su FMP richiedono il piano a pagamento.": "Per-stock news on FMP require the paid plan.",
    "Apri l'originale su Bloomberg ↗": "Open the original on Bloomberg ↗",

    // -- vista Macro --
    "Fase del ciclo economico (USA)": "Economic cycle phase (US)",
    "Espansione": "Expansion",
    "Picco / rallentamento": "Peak / slowdown",
    "Contrazione": "Contraction",
    "Ripresa": "Recovery",
    "Curva dei tassi (10Y − 3M)": "Yield curve (10Y − 3M)",
    "Regola di Sahm (disoccupazione)": "Sahm rule (unemployment)",
    "Inflazione (CPI a/a)": "Inflation (CPI YoY)",
    "Direzione della Fed": "Fed direction",
    "Indicatori": "Indicators",
    "Fonte FRED (Federal Reserve di St. Louis), aggiornati ogni giorno": "Source: FRED (St. Louis Fed), updated daily",
    "Treasury 10Y": "10Y Treasury",
    "Treasury 2Y": "2Y Treasury",
    "CPI a/a": "CPI YoY",
    "Disoccupazione": "Unemployment",
    "Petrolio WTI": "WTI crude",
    "Cosa significa per il modello": "What it means for the model",
    "Il contesto di oggi — dal Markets Daily": "Today's context — from Markets Daily",
    "Leggi il recap completo →": "Read the full recap →",
    "Dati macro non ancora scaricati: esegui build/macro.py (o attendi l'aggiornamento automatico).":
      "Macro data not downloaded yet: run build/macro.py (or wait for the automatic update).",
    "curva positiva, occupazione stabile: ciclo in corso": "positive curve, stable employment: the cycle is running",
    "curva dei tassi invertita: storicamente anticipa il rallentamento": "inverted yield curve: historically anticipates the slowdown",
    "la regola di Sahm è scattata: la disoccupazione sta accelerando": "the Sahm rule has triggered: unemployment is accelerating",
    "curva tornata positiva dopo l'inversione e Fed in taglio": "curve back to positive after the inversion and Fed cutting",
    "Spread creditizio High Yield": "High Yield credit spread",
    "Probabilità di recessione (USA)": "US recession probability",
    "modello smoothed della St. Louis Fed; mensile, arriva con ~2 mesi di ritardo": "St. Louis Fed smoothed model; monthly, arrives with a ~2-month lag",
    "ultimi 3 anni": "last 3 years",
    // spiegazioni dei "?" della vista Macro
    "L'economia si muove in cicli: espansione (crescita), picco (surriscaldamento e stretta monetaria), contrazione (recessione), ripresa (ripartenza). Nessun indicatore da solo basta: la lancetta combina i segnali qui sotto con regole semplici e dichiarate.":
      "The economy moves in cycles: expansion (growth), peak (overheating and monetary tightening), contraction (recession), recovery (restart). No single indicator is enough: the gauge combines the signals below with simple, declared rules.",
    "Differenza tra il rendimento del Treasury a 10 anni e quello a 3 mesi. Normalmente è positiva (prestare a lungo rende di più); quando diventa negativa — curva invertita — storicamente ha anticipato quasi tutte le recessioni USA di 6-18 mesi.":
      "Difference between the 10-year and 3-month Treasury yields. Normally positive (lending longer pays more); when it turns negative — inverted curve — it has historically anticipated almost every US recession by 6-18 months.",
    "Indicatore di recessione in tempo reale: confronta la media a 3 mesi del tasso di disoccupazione col suo minimo degli ultimi 12 mesi. Quando sale di +0,50 punti, storicamente una recessione è già iniziata.":
      "Real-time recession indicator: compares the 3-month average unemployment rate with its low over the past 12 months. When it rises by +0.50 points, a recession has historically already begun.",
    "Variazione dei prezzi al consumo rispetto a un anno fa. Sopra l'obiettivo Fed (2%) e in salita costringe la banca centrale a tenere i tassi alti, e tassi alti comprimono i multipli azionari.":
      "Change in consumer prices versus a year ago. Above the Fed's 2% target and rising, it forces the central bank to keep rates high — and high rates compress equity multiples.",
    "Il tasso di riferimento della banca centrale USA. In taglio = politica espansiva (sostiene economia e multipli); in rialzo = restrittiva; ferma = attesa dei dati.":
      "The US central bank's policy rate. Cutting = expansionary (supports the economy and multiples); hiking = restrictive; on hold = waiting for data.",
    "Extra-rendimento che il mercato chiede alle obbligazioni più rischiose rispetto ai Treasury. È il termometro dello stress finanziario: si allarga quando il mercato del credito vede guai, spesso prima dell'azionario.":
      "The extra yield the market demands on riskier bonds versus Treasuries. It is the thermometer of financial stress: it widens when the credit market sees trouble, often before equities do.",
    "Stima statistica della probabilità che gli USA siano già in recessione (modello ufficiale della St. Louis Fed). È mensile ed esce in ritardo: conferma il quadro più che anticiparlo.":
      "Statistical estimate of the probability that the US is already in recession (official St. Louis Fed model). Monthly and lagging: it confirms the picture more than it anticipates it.",
    "Rendimento del titolo di Stato USA a 10 anni: la base del costo del denaro a lungo termine (e il tasso risk-free usato nel WACC del modello).":
      "Yield on the 10-year US government bond: the base of long-term borrowing costs (and the risk-free rate used in the model's WACC).",
    "Rendimento a 2 anni: riflette le attese sui tassi Fed dei prossimi anni, più che l'economia di lungo periodo.":
      "2-year yield: reflects expectations for Fed rates over the next few years, more than the long-run economy.",
    "La pendenza della curva dei tassi in un numero. Positivo = curva normale; negativo = curva invertita.":
      "The slope of the yield curve in one number. Positive = normal curve; negative = inverted curve.",
    "L'inflazione realizzata: quanto sono saliti i prezzi al consumo nell'ultimo anno.":
      "Realized inflation: how much consumer prices rose over the past year.",
    "Percentuale di forza lavoro senza impiego: sale quando l'economia rallenta (con ritardo).":
      "Share of the labor force without a job: it rises when the economy slows (with a lag).",
    "Il tasso di interesse di riferimento fissato dalla Federal Reserve.":
      "The reference interest rate set by the Federal Reserve.",
    "La volatilità attesa dell'S&P 500 nei prossimi 30 giorni: sotto 15 = calma, sopra 25 = paura.":
      "Expected S&P 500 volatility over the next 30 days: below 15 = calm, above 25 = fear.",
    "Prezzo del greggio americano: pesa su inflazione, costi delle imprese e consumi.":
      "Price of US crude oil: it weighs on inflation, corporate costs and consumption.",

    // -- Macro: curva, regime, classi di attivo, badge --
    "Curva dei rendimenti (USA)": "Yield curve (US)",
    "Scadenza": "Maturity",
    "2s10s oggi:": "2s10s today:",
    "6 mesi fa:": "6 months ago:",
    "in irripidimento": "steepening",
    "in appiattimento": "flattening",
    "oggi": "today",
    "6 mesi fa": "6 months ago",
    "Regime crescita / inflazione": "Growth / inflation regime",
    "Surriscaldamento": "Overheating",
    "Stagflazione": "Stagflation",
    "Raffreddamento": "Cooling",
    "crescita ↑ · inflazione ↓": "growth ↑ · inflation ↓",
    "crescita ↑ · inflazione ↑": "growth ↑ · inflation ↑",
    "crescita ↓ · inflazione ↑": "growth ↓ · inflation ↑",
    "crescita ↓ · inflazione ↓": "growth ↓ · inflation ↓",
    "Produzione industriale a/a:": "Industrial production YoY:",
    "CPI a/a:": "CPI YoY:",
    "in salita": "rising",
    "in discesa": "falling",
    "stabile": "stable",
    "Le quattro classi di attivo": "The four asset classes",
    "Azioni, tassi, valute e commodity: la stessa storia macro vista da quattro angoli (variazione su 6 mesi)":
      "Equities, rates, FX and commodities: the same macro story from four angles (6-month change)",
    "Azioni · S&P 500": "Equities · S&P 500",
    "Tassi · Treasury 10Y": "Rates · 10Y Treasury",
    "Valute · Dollaro (broad)": "FX · US Dollar (broad)",
    "Commodity · Petrolio WTI": "Commodities · WTI crude",
    "anticipatore": "leading",
    "coincidente": "coincident",
    "ritardatario": "lagging",
    "mercato / attese": "market / expectations",
    "Permessi edilizi": "Building permits",
    "Sussidi disoccupazione": "Jobless claims",
    "Fiducia consumatori": "Consumer confidence",
    "Produzione industriale": "Industrial production",
    "Rame": "Copper",
    "Inflazione attesa 10Y": "10Y expected inflation",
    // spiegazioni "?" nuove
    "La curva mostra quanto rende un Treasury a ogni scadenza. Forma normale = sale verso destra. Se si appiattisce o si inverte, il mercato si aspetta tassi più bassi in futuro (rallentamento). Il confronto con 6 mesi fa mostra la direzione: irripidimento o appiattimento.":
      "The curve shows the yield of a Treasury at each maturity. Normal shape = rising to the right. If it flattens or inverts, the market expects lower rates ahead (slowdown). The comparison with 6 months ago shows the direction: steepening or flattening.",
    "Il quadro macro si legge su due assi: la crescita accelera o frena? l'inflazione sale o scende? Le quattro combinazioni sono regimi diversi, e storicamente premiano attivi diversi. Qui crescita = produzione industriale a/a, inflazione = CPI a/a, direzione vs 6 mesi fa.":
      "The macro picture reads on two axes: is growth accelerating or braking? is inflation rising or falling? The four combinations are different regimes, and they have historically rewarded different assets. Here growth = industrial production YoY, inflation = CPI YoY, direction vs 6 months ago.",
    "Il macro si gioca su quattro tavoli collegati: azioni, tassi, valute e commodity. Ogni storia macro (inflazione, Fed, petrolio…) si riflette in tutti e quattro: guardarli insieme dice se la narrativa è coerente.":
      "Macro plays out on four connected tables: equities, rates, FX and commodities. Every macro story (inflation, the Fed, oil…) reflects across all four: watching them together tells you whether the narrative is consistent.",
    "Quante nuove costruzioni sono state autorizzate: l'edilizia è il settore più sensibile ai tassi, quindi reagisce per prima — anticipatore classico.":
      "How many new constructions were authorized: housing is the most rate-sensitive sector, so it reacts first — a classic leading indicator.",
    "Nuove richieste settimanali di sussidio: il termometro più rapido del mercato del lavoro. Se salgono per settimane, il lavoro si sta raffreddando.":
      "Weekly new unemployment claims: the fastest thermometer of the labor market. If they rise for weeks, the job market is cooling.",
    "Sondaggio dell'Università del Michigan: consumatori pessimisti oggi tendono a consumare meno domani.":
      "University of Michigan survey: pessimistic consumers today tend to spend less tomorrow.",
    "L'output di fabbriche, miniere e utility: fotografa il ciclo mentre accade (coincidente).":
      "The output of factories, mines and utilities: it photographs the cycle as it happens (coincident).",
    "Entra ovunque — edilizia, reti, elettronica: la sua domanda riflette l'economia mondiale, per questo lo chiamano \"Dr. Copper\".":
      "It goes into everything — construction, grids, electronics: its demand mirrors the world economy, which is why it's called \"Dr. Copper\".",
    "L'inflazione media che il mercato obbligazionario si aspetta per i prossimi 10 anni (breakeven dei TIPS). Se sale, il lavoro della Fed non è finito.":
      "The average inflation the bond market expects over the next 10 years (TIPS breakeven). If it rises, the Fed's job isn't done.",
    "L'indice azionario guida del mondo: sconta crescita degli utili e livello dei tassi.":
      "The world's benchmark equity index: it prices earnings growth and the level of rates.",
    "Il prezzo del denaro a lungo termine: quando sale comprime i multipli azionari e frena l'edilizia.":
      "The price of long-term money: when it rises it compresses equity multiples and slows housing.",
    "Il dollaro pesato sugli scambi: quando è forte le condizioni si stringono per tutto il mondo (materie prime e debito emergente costano di più).":
      "The trade-weighted dollar: when it's strong, conditions tighten for the whole world (commodities and emerging-market debt get more expensive).",
    "L'energia è il collegamento più diretto tra geopolitica e inflazione.":
      "Energy is the most direct link between geopolitics and inflation.",
    // playbook per regime
    "Crescita senza pressioni sui prezzi: storicamente il regime migliore per le azioni — la banca centrale può stare ferma e i multipli respirano.":
      "Growth without price pressures: historically the best regime for equities — the central bank can stay put and multiples breathe.",
    "Crescita con inflazione in salita: la banca centrale è costretta alla stretta. Storicamente reggono meglio ciclici e commodity, mentre i multipli si comprimono.":
      "Growth with rising inflation: the central bank is forced to tighten. Cyclicals and commodities have historically held up best, while multiples compress.",
    "Crescita che frena con inflazione alta: il regime peggiore, azioni e obbligazioni soffrono insieme. Storicamente contano energia, pricing power e cassa.":
      "Braking growth with high inflation: the worst regime — equities and bonds suffer together. Historically what matters is energy, pricing power and cash.",
    "Crescita e inflazione in discesa: spazio per tagli dei tassi. Le obbligazioni ne beneficiano; per le azioni dipende da quanto l'atterraggio è morbido.":
      "Growth and inflation falling: room for rate cuts. Bonds benefit; for equities it depends on how soft the landing is.",
    "Struttura ispirata al framework di": "Structure inspired by the framework of",
    "(G. Gliner, Bloomberg Financial).": "(G. Gliner, Bloomberg Financial).",
    "Crescita e occupazione tengono: i multipli storici tendono a essere affidabili e le stime degli analisti realistiche. Il rischio principale è pagare troppo: guarda l'upside, non l'entusiasmo.":
      "Growth and employment are holding: historical multiples tend to be reliable and analyst estimates realistic. The main risk is overpaying: look at the upside, not the enthusiasm.",
    "Curva invertita o Fed restrittiva: storicamente i multipli comprimono. Dai più peso al DCF che ai multipli storici e privilegia bilanci solidi (leva bassa, liquidità ampia).":
      "Inverted curve or restrictive Fed: multiples historically compress. Weigh the DCF more than historical multiples and favor solid balance sheets (low leverage, ample liquidity).",
    "Utili e stime scendono: i target calcolati su stime vecchie sono ottimisti. L'analisi di liquidità (fonti/impieghi) diventa il criterio più importante del modello.":
      "Earnings and estimates fall: targets computed on stale estimates are optimistic. The liquidity analysis (sources/uses) becomes the model's most important criterion.",
    "La curva si re-irripidisce e la Fed taglia: storicamente i multipli si riespandono e le stime vengono riviste al rialzo. Le occasioni migliori spesso nascono qui, quando i giudizi sono ancora prudenti.":
      "The curve re-steepens and the Fed cuts: multiples historically re-expand and estimates get revised upward. The best opportunities are often born here, while judgements are still cautious.",
    "Quando attiverai il piano, verranno scaricate automaticamente a ogni aggiornamento dati e appariranno qui.":
      "Once you activate the plan, they will be downloaded automatically at every data refresh and appear here."
  };

  // ---------- Regole per frasi con valori interpolati ----------
  // La replace() lascia intatte le parti non italiane (numeri, valute, ticker).
  var RULES = [
    [/^Migliori (\d+) per (.+)$/, function (m, a, b) { return "Top " + a + " by " + tp(b); }],
    [/^Peggiori (\d+) per (.+)$/, function (m, a, b) { return "Bottom " + a + " by " + tp(b); }],
    [/^(\d[\d.,]*) aziende$/, function (m, a) { return a + " companies"; }],
    [/^(\d[\d.,]*) azienda$/, function (m, a) { return a + " company"; }],
    [/^(\d[\d.,]*) notizie$/, function (m, a) { return a + " stories"; }],
    [/^(\d[\d.,]*) recap$/, function (m, a) { return a + (a === "1" ? " recap" : " recaps"); }],
    // note dinamiche della vista Macro (contengono numeri)
    [/^positiva = normale; invertita \(<0\) = segnale classico di picco(?: · minimo 18 mesi: (.+))?$/,
      function (m, a) { return "positive = normal; inverted (<0) = classic peak signal" + (a ? " · 18-month low: " + a : ""); }],
    [/^scatta a \+0,50pp dal minimo: recessione già in corso(?: · disoccupazione (.+))?$/,
      function (m, a) { return "triggers at +0.50pp from the low: recession already underway" + (a ? " · unemployment " + a : ""); }],
    [/^(in discesa|in salita)(?: \(6 mesi fa: (.+)\))?$/,
      function (m, a, b) { return (a === "in discesa" ? "falling" : "rising") + (b ? " (6 months ago: " + b + ")" : ""); }],
    [/^fed funds 6 mesi fa: (.+)$/, function (m, a) { return "fed funds 6 months ago: " + a; }],
    [/^sotto 4pp = credito tranquillo; oltre 5,5pp = stress(?: · 6 mesi fa: (.+))?$/,
      function (m, a) { return "below 4pp = calm credit; above 5.5pp = stress" + (a ? " · 6 months ago: " + a : ""); }],
    [/ · (ferma|taglio|rialzo)$/, function (m, a) { return " · " + ({ ferma: "on hold", taglio: "cutting", rialzo: "hiking" })[a]; }],
    [/^(.+) — classificazione euristica dai segnali qui sotto, non una previsione\.$/,
      function (m, a) { return tp(a) + " — heuristic classification from the signals below, not a forecast."; }],
    // matrice del rating: fasce con intervalli, medie e totale notch (numeri dinamici)
    [/^(.+?) \(da (\d+),0 in su\)$/, function (m, a, b) { return tp(a) + " (from " + b + ".0 up)"; }],
    [/^(.+?) \(da (\d+),0 a (\d+),9\)$/, function (m, a, b, c) { return tp(a) + " (from " + b + ".0 to " + c + ".9)"; }],
    [/^(.+?) \(da 1,9 in giù\)$/, function (m, a) { return tp(a) + " (1.9 and below)"; }],
    [/^Media ribilanciata: (.+?) — (.+)$/, function (m, a, b) { return "Rebalanced average: " + a + " — " + tp(b); }],
    [/^Media: (.+?) — (.+)$/, function (m, a, b) { return "Average: " + a + " — " + tp(b); }],
    [/^Totale ([+\-−]?[\d.,]+) → ([+\-−]?[\d.,]+) notch$/, function (m, a, b) { return "Total " + a + " → " + b + " notches"; }],
    [/^(.+?) — upgrade sullo score: ([+\-−]?[\d.,]+) notch$/, function (m, a, b) { return tp(a) + " — score upgrade: " + b + (b === "+1" || b === "-1" || b === "1" ? " notch" : " notches"); }],
    [/^(.+) vs prezzo$/, function (m, a) { return a + " vs price"; }],
    [/^Giudizio finale: (.+)$/, function (m, a) { return "Final rating: " + tp(a); }],
    [/^Auto: escluso — (.+)$/, function (m, a) { return "Auto: excluded — " + tp(a); }],
    [/^Media dei tre metodi di valutazione \(dati in milioni di (.+)\)$/, function (m, a) { return "Average of the three valuation methods (data in millions of " + a + ")"; }],
    [/^Prossimi 12-18 mesi \((.+) mln\)$/, function (m, a) { return "Next 12-18 months (" + a + " mln)"; }],
    [/^Proiezione FCFF a 10 anni scontata al WACC \((.+?)\) — 3 anni di stima analitica \+ 7 anni a ipotesi di modello \((.+?)\)$/,
      function (m, a, b) { return "10-year FCFF projection discounted at WACC (" + a + ") — 3 analytical years + 7 model-assumption years (" + b + ")"; }],
    [/^Incrocio tra profilo di business \((.+?)\) e profilo finanziario \((.+?)\)$/,
      function (m, a, b) { return "Intersection of business profile (" + tpTail(a) + ") and financial profile (" + tpTail(b) + ")"; }],
    [/^Score complessivo (.+?)\/10 — combina la matrice del rating \(business × finanziario\) con gli aggiustamenti in notch di liquidità, valutazione qualitativa e quantitativa di mercato\.$/,
      function (m, a) { return "Overall score " + a + "/10 — combines the rating matrix (business × financial) with the notch adjustments for liquidity, qualitative and quantitative market assessment."; }],
    [/^Conto economico, stato patrimoniale e rendiconto riclassificati — consuntivi e stime \(colonne "E" = stime, in (.+?) mln\)$/,
      function (m, a) { return "Reclassified income statement, balance sheet and cash flow — actuals and estimates (columns \"E\" = estimates, in " + a + " mln)"; }],
    [/^growth stock \(CAGR atteso (.+?)%\): i multipli storici sono fuorvianti$/,
      function (m, a) { return "growth stock (expected CAGR " + a + "%): historical multiples are misleading"; }],
    [/^comparabili insufficienti \((\d+) peer\)$/, function (m, a) { return "insufficient comparables (" + a + " peers)"; }],
    [/^de-rating strutturale: (.+?) corrente (.+?) vs media storica (.+?) — mean reversion fuorviante$/,
      function (m, a, b, c) { return "structural de-rating: current " + a + " " + b + " vs historical average " + c + " — mean reversion misleading"; }],
    [/^de-rating specifico: EV\/Ebitda corrente (.+?) vs (.+?) implicito dalla retta dei peer — confronto fuorviante$/,
      function (m, a, b) { return "company-specific de-rating: current EV/Ebitda " + a + " vs " + b + " implied by the peer regression line — comparison misleading"; }],
    // prefisso (non ancorato in coda): traduce l'inizio, lascia l'eventuale " · <b>…</b>" successivo
    [/^Sette metriche quantitative \(media dei tre esercizi consuntivi\) valutate sulle soglie del modello · score 0-6/,
      "Seven quantitative metrics (average of the three actual years) assessed on the model thresholds · score 0-6"],
    // tooltip dei grafici a barre: "ANNO · NomeSerie: valore" (traduce solo il nome serie)
    [/^(\d{4}) · (.+?): (.+)$/, function (m, y, name, val) { return y + " · " + tp(name) + ": " + val; }],
    [/^Volatilità storica calcolata: ricavi (.+?) · Ebitda (.+?) \(deviazione standard \/ media, ultimi 3 esercizi\)\.$/,
      function (m, a, b) { return "Historical volatility computed: revenue " + a + " · Ebitda " + b + " (standard deviation / mean, last 3 years)."; }],
    [/^Score della rating matrix: (.+)$/, function (m, a) { return "Rating matrix score: " + a; }],
    [/^Ricavi \((.+)\)$/, function (m, a) { return "Revenue (" + a + ")"; }],
    [/ · Stati Uniti$/, " · United States"],
    [/ · CA$/, " · Canada"],
    // aria-label dei selettori giudizio: "Giudizio <criterio>" (dopo la regola "Giudizio finale:")
    [/^Giudizio (.+)$/, function (m, a) { return "Judgement " + tp(a); }]
  ];

  // traduce una coda tipo "3,45 — Buono" mantenendo il numero e traducendo il giudizio
  function tpTail(s) { return s.replace(/ — (.+)$/, function (m, w) { return " — " + tp(w); }); }

  // traduce una singola stringa (frase)
  function tp(s) {
    if (LANG !== "en" || s == null) return s;
    if (Object.prototype.hasOwnProperty.call(DICT, s)) return DICT[s];
    for (var i = 0; i < RULES.length; i++) {
      var out = s.replace(RULES[i][0], RULES[i][1]);
      if (out !== s) return out;
    }
    return s;
  }
  window.TQ_tp = tp;

  // ---------- traduzione del DOM ----------
  var ATTRS = ["title", "aria-label", "placeholder", "alt"];

  function translateTextNode(node) {
    var raw = node.nodeValue, core = raw.trim();
    if (!core) return;
    var t = tp(core);
    if (t !== core) node.nodeValue = raw.replace(core, t);
  }
  function translateAttrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      if (el.hasAttribute && el.hasAttribute(ATTRS[i])) {
        var v = el.getAttribute(ATTRS[i]), c = v.trim(), t = tp(c);
        if (t !== c) el.setAttribute(ATTRS[i], v.replace(c, t));
      }
    }
  }
  function translateTree(root) {
    if (LANG !== "en" || !root) return;
    if (root.nodeType === 3) { translateTextNode(root); return; }
    if (root.nodeType !== 1) return;
    translateAttrs(root);
    var all = root.querySelectorAll ? root.querySelectorAll("*") : [];
    for (var i = 0; i < all.length; i++) translateAttrs(all[i]);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var tag = n.parentNode && n.parentNode.nodeName;
        if (tag === "SCRIPT" || tag === "STYLE") return NodeFilter.FILTER_REJECT;
        return n.nodeValue && n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var nodes = [], n;
    while ((n = w.nextNode())) nodes.push(n);
    for (var j = 0; j < nodes.length; j++) translateTextNode(nodes[j]);
  }

  var observer = null;
  function observe() {
    if (LANG !== "en") return;
    observer = new MutationObserver(function (muts) {
      observer.disconnect();
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === "childList") {
          for (var k = 0; k < m.addedNodes.length; k++) translateTree(m.addedNodes[k]);
        } else if (m.type === "characterData") {
          translateTextNode(m.target);
        } else if (m.type === "attributes") {
          translateAttrs(m.target);
        }
      }
      observer.observe(document.body, OBS_OPTS);
    });
    observer.observe(document.body, OBS_OPTS);
  }
  var OBS_OPTS = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS };

  // ---------- selettore lingua ----------
  function setLang(l) {
    if (l !== "it" && l !== "en") return;
    try { localStorage.setItem("tq_lang", l); } catch (e) {}
    // memorizza dove si trova l'utente: dopo il reload app.js ripristina la
    // stessa schermata (e la stessa società/sezione se era su una scheda)
    try {
      var v = document.querySelector(".view:not(.hidden)");
      var sec = document.querySelector(".section-nav button.active");
      sessionStorage.setItem("tq_restore", JSON.stringify({
        view: v ? v.id : "landing",
        ticker: (v && v.id === "dashboard" && window.TQ_TICKER) || null,
        sec: sec ? sec.getAttribute("data-sec") : null
      }));
    } catch (e) {}
    location.reload();
  }
  window.TQ_setLang = setLang;

  function wireSelector() {
    var sw = document.getElementById("langSwitch");
    if (!sw) return;
    var btns = sw.querySelectorAll("button[data-lang]");
    for (var i = 0; i < btns.length; i++) {
      (function (b) {
        b.classList.toggle("active", b.getAttribute("data-lang") === LANG);
        b.addEventListener("click", function () { setLang(b.getAttribute("data-lang")); });
      })(btns[i]);
    }
    document.documentElement.setAttribute("lang", LANG);
  }

  // ---------- init ----------
  function init() {
    wireSelector();
    if (LANG === "en") {
      translateTree(document.body); // HTML statico già presente
      observe();                    // sezioni renderizzate da app.js/boot.js
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
