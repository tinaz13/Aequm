/* ============================================================
   Aequm — Motore di calcolo
   Replica tutte le formule del modello Excel
   "Analysis_Financial_Figures.xlsx":
   1. Riclassifiche (CE, SP, Rendiconto, Indici di credito, Indici di mkt)
   2. Profilo di business (media ribilanciata ×6/7)
   3. Profilo finanziario (7 metriche → score 0-6)
   4. Matrice del rating (business × finanziario)
   5. Analisi di liquidità (fonti/impieghi → notch)
   6. Profilo di mkt qualitativo (Σ/3 → notch)
   7. Multipli storici (9 multipli × 5y/3y → target price)
   8. Peer analysis (regressione multiplo↔crescita → target price)
   9. WACC (tax medio, beta unlevered/relevered + Blume, CAPM, kd)
   10. DCF (FCFF 10 anni, TV Gordon + TV exit multiple, sensitivity)
   11. Sintesi (target medio, notch, giudizio finale)
   ============================================================ */

const Engine = (() => {

  // ---------- utilities ----------
  const sum = a => a.reduce((x, y) => x + y, 0);
  const avg = a => a.length ? sum(a) / a.length : NaN;
  const isNum = v => typeof v === "number" && isFinite(v);

  // Excel NPV: flussi scontati da t=1
  function npv(rate, flows) {
    return flows.reduce((acc, f, i) => acc + f / Math.pow(1 + rate, i + 1), 0);
  }
  // Excel SLOPE / INTERCEPT
  function slopeIntercept(ys, xs) {
    const n = xs.length;
    const mx = avg(xs), my = avg(ys);
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
    const slope = num / den;
    return { slope, intercept: my - slope * mx };
  }
  function stdev(a) { // campionaria, come Excel STDEV
    const m = avg(a);
    return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1));
  }

  // ---------- frazione di esercizio trascorsa ----------
  // Serve all'analisi di liquidità, dove la slide dà la regola in modo
  // esplicito: «fino al 1° semestre dell'anno in corso, utilizzare il FCF
  // atteso dell'anno stesso; se avete già i dati del terzo trimestre, quello
  // dell'anno successivo». I multipli storici NON la usano: il foglio ragiona
  // per esercizi interi, con una data obiettivo a dodici mesi.
  function fiscalPhase(c) {
    const end = c.fiscalEnd ? new Date(c.fiscalEnd)
              : new Date(Date.UTC((c.years && c.years[2]) || new Date().getUTCFullYear() - 1, 11, 31));
    if (isNaN(end.getTime())) return 0;
    const now = c.asOf ? new Date(c.asOf) : new Date();
    const yrs = (now.getTime() - end.getTime()) / (365.25 * 24 * 3600 * 1000);
    return Math.min(Math.max(yrs, 0), 1);
  }

  // ---------- dove il ponte EV → equity non ha significato ----------
  // In banche, assicurazioni e società di intermediazione la voce "posizione
  // finanziaria netta" non è debito operativo: è raccolta, riserve tecniche e
  // portafoglio titoli. Che il segno esca positivo o negativo dipende da come
  // il fornitore dei dati ha classificato i depositi, non da come è finanziata
  // l'azienda — nello stesso settore convivono PFN di +254 mld (Morgan
  // Stanley) e −567 mld (Allianz). Tutti i metodi che passano dall'enterprise
  // value ereditano quell'arbitrarietà; quelli basati sull'equity (P/E, P/BV,
  // Mkt Cap/FCF) no, ed è infatti con quelli che le banche si valutano.
  const NO_EV_INDUSTRIES = /Banks|Insurance|Capital Markets|Asset Management/i;
  const evBridgeMeaningful = c => !(c.sector && NO_EV_INDUSTRIES.test(c.sector));

  // ============================================================
  // 1. RICLASSIFICHE — foglio "Riclassifiche ITA/ING"
  // ============================================================
  function riclassifiche(c) {
    const f = c.fin, n = 6;
    const idx = [...Array(n).keys()];
    const allYears = [...c.years, ...c.estYears];

    const pfn = idx.map(i => f.stDebt[i] + f.ltDebt[i] - f.cash[i] - f.stInv[i]);   // >0 = debito netto
    const grossDebt = idx.map(i => f.stDebt[i] + f.ltDebt[i]);
    const cin = idx.map(i => f.equity[i] + f.minorities[i] + pfn[i]);               // Totale Fonti = CIN
    const cfo = idx.map(i => f.ffo[i] + f.deltaWC[i]);                              // CFO = FFO + ΔCCN
    const fcf = idx.map(i => cfo[i] + f.capex[i]);                                  // FCF = CFO + Capex
    // Flusso di Cassa Discrezionale = FCF − dividendi e acquisto azioni proprie:
    // quel che resta dopo aver remunerato gli azionisti, per acquisizioni o per
    // ripagare debito. Il foglio (riga 71) ci somma anche la variazione delle
    // attività finanziarie e le altre variazioni di debito ed equity per
    // arrivare alla variazione della PFN; senza quelle due voci — che Yahoo non
    // espone separatamente — le due grandezze coincidono.
    const discrCf = idx.map(i => fcf[i] + f.dividends[i]);
    const deltaPfn = discrCf;
    // Attivo fisso: materiali + immateriali + finanziarie (righe 27-29)
    const fixedAssets = f.tangibles
      ? idx.map(i => (f.tangibles[i] || 0) + (f.intangibles[i] || 0) + (f.finAssets[i] || 0))
      : null;

    const mktCap = c.priceHist.map((p, i) => p * c.sharesHist[i]);                  // solo anni consuntivi
    const eps = idx.map(i => f.netIncome[i] / (i < 3 ? c.sharesHist[i] : c.shares));

    const grow = arr => idx.map(i => i === 0 ? NaN : arr[i] / arr[i - 1] - 1);

    return {
      years: allYears, pfn, grossDebt, cin, cfo, fcf, deltaPfn, discrCf, fixedAssets, mktCap, eps,
      // Capitale Circolante Core sui ricavi: la dispensa fissa al 20% la soglia
      // oltre la quale il circolante segnala «cattiva gestione dell'attività
      // operativa corrente o un potere contrattuale debole con clienti o fornitori»
      ccnPct: f.ccn ? idx.map(i => f.ccn[i] / f.revenues[i]) : null,
      revGrowth: grow(f.revenues),
      ebitdaMargin: idx.map(i => f.ebitda[i] / f.revenues[i]),
      ebitdaGrowth: grow(f.ebitda),
      ebitMargin: idx.map(i => f.ebit[i] / f.revenues[i]),
      ebitGrowth: grow(f.ebit),
      // % oneri su debito: -oneri / media debiti lordi
      costOfDebtPct: idx.map(i => i === 0 ? NaN : -f.grossFinExp[i] / ((grossDebt[i] + grossDebt[i - 1]) / 2)),
      niMargin: idx.map(i => f.netIncome[i] / f.revenues[i]),
      niGrowth: grow(f.netIncome),
      mktToBook: idx.map(i => i < 3 ? mktCap[i] / f.equity[i] : NaN),
      payout: idx.map(i => i === 0 ? NaN : -f.dividends[i] / f.netIncome[i - 1]),
      cagrRev: Math.pow(f.revenues[2] / f.revenues[0], 1 / 2) - 1,       // CAGR consuntivi (2 anni)
      cagrRevFwd: Math.pow(f.revenues[5] / f.revenues[2], 1 / 3) - 1,    // CAGR stime (3 anni)
      cagrEbitda: Math.pow(f.ebitda[2] / f.ebitda[0], 1 / 2) - 1,
      // ---- Indici di credito ----
      roa: idx.map(i => f.ebit[i] / cin[i]),
      coverage: idx.map(i => -f.ebitda[i] / f.grossFinExp[i]),
      leverage: idx.map(i => pfn[i] / f.ebitda[i]),
      grossLeverage: idx.map(i => grossDebt[i] / f.ebitda[i]),
      pfnRab: f.rab ? idx.map(i => pfn[i] / f.rab[i]) : null,
      ffoDebt: idx.map(i => f.ffo[i] / grossDebt[i]),
      fcfDebt: idx.map(i => fcf[i] / grossDebt[i]),
      pfnCin: idx.map(i => pfn[i] / cin[i]),
      fcfPfn: idx.map(i => pfn[i] !== 0 ? fcf[i] / pfn[i] : NaN),      // FCF Leverage, anno per anno
      // ---- Indici di mercato (anni consuntivi) ----
      evEbitda: idx.map(i => i < 3 ? (mktCap[i] + pfn[i]) / f.ebitda[i] : NaN),
      roe: idx.map(i => f.netIncome[i] / f.equity[i]),
      divYield: idx.map(i => i < 3 ? -f.dividends[i] / mktCap[i] : NaN),
      priceFcf: idx.map(i => i < 3 ? mktCap[i] / fcf[i] : NaN),
      pe: idx.map(i => i < 3 ? c.priceHist[i] / eps[i] : NaN),
      // volatilità per profilo di business (dev.std/media su consuntivi)
      volIndexRev: stdev(f.revenues.slice(0, 3)) / avg(f.revenues.slice(0, 3)),
      volIndexEbitda: stdev(f.ebitda.slice(0, 3)) / avg(f.ebitda.slice(0, 3)),
    };
  }

  // La grandezza misurata dietro a ogni driver: è la colonna che nel foglio
  // sta a fianco della tabella dei giudizi (indice di volatilità, stagionalità
  // del fatturato, R&S su ricavi…) e che rende verificabile lo score.
  // Restituisce null dove il driver non è calcolabile dai dati pubblici e il
  // valore resta un'approssimazione dichiarata o un giudizio da inserire.
  function businessMeasure(key, m) {
    // separatore decimale della lingua in cui il sito è reso (i18n traduce il
    // testo, non i numeri: quelli vanno formattati alla fonte)
    const loc = (typeof window !== "undefined" && window.TQ_LOCALE) || "it-IT";
    const dec = (v, n) => v.toLocaleString(loc, { minimumFractionDigits: n, maximumFractionDigits: n });
    const pct = v => isNum(v) ? dec(v * 100, 1) + "%" : null;
    switch (key) {
      case "paese":
        return { label: "quota di ricavi della prima regione", value: null,
                 note: "non esposta da alcuna fonte gratuita: al suo posto il rischio del paese di domicilio" };
      case "crescita":
        return isNum(m.cagrSettore)
          ? { label: "CAGR dei ricavi del " + (m.gruppo === "industria" ? "settore" : "macro-settore") +
                     " (" + m.societaCoperte + " società coperte)", value: pct(m.cagrSettore) }
          : { label: "CAGR dei ricavi della società, ultimo consuntivo → 3° anno di stima", value: pct(m.cagrSocieta) };
      case "volatilita":
        return m.volatilitaAffidabile === false
          ? { label: "dev. standard ÷ media dell'Ebitda margin su 4 esercizi", value: "fuori scala",
              note: "il margine medio passa per lo zero: il rapporto non è leggibile, ma un margine che cambia segno è il caso limite dell'instabilità" }
          : { label: "dev. standard ÷ media dell'Ebitda margin su 4 esercizi", value: pct(m.volatilita) };
      case "stagionalita":
        return { label: "quota di ricavi del semestre più pesante, al netto della crescita", value: pct(m.stagionalita) };
      case "concentrazione":
        return isNum(m.quotaSettore)
          ? { label: "quota di fatturato " + pct(m.quotaSettore) + " · indice di Herfindahl " +
                     fmtDec(m.hhiSettore) + " sulle " + m.societaCoperte + " società coperte",
              value: m.hhiSettore >= 0.18 ? "mercato concentrato" : m.hhiSettore < 0.10 ? "mercato frammentato" : "mercato intermedio",
              note: "quote calcolate sull'universo coperto, non sul mercato reale" }
          : null;
      case "tecnologia":
        return m.techEscluso
          ? { label: m.techMotivo === "nonRiportata"
                ? "driver escluso: la società non espone la voce Ricerca e Sviluppo"
                : "driver escluso: in questo settore il rischio di sostituzione è trascurabile",
              value: null,
              note: "casella lasciata vuota come indica il metodo, e la media si costruisce sui nove driver restanti" }
          : { label: "spese in R&S ÷ ricavi, media dei tre esercizi", value: pct(m.rndSuRicavi) };
      case "barriere": {
        if (!isNum(m.cinEur)) return null;
        if (m.cinNota === "negativo")
          return { label: "driver escluso: capitale investito netto negativo", value: null,
                   note: "cassa netta superiore al capitale impiegato: il numero non dice «nessuna barriera», non dice nulla — casella lasciata vuota" };
        const base = m.cinNota === "patrimonio"
          ? "patrimonio netto, che nelle finanziarie è il capitale che serve per entrare nel settore"
          : "Capitale Investito Netto = patrimonio netto + debiti finanziari − cassa";
        return { label: base, value: fmtMld(m.cinEur) + " di euro",
                 note: "concessioni e brevetti stanno nella relazione sulla gestione: la fascia è letta sul solo capitale investito, che può sottostimare la barriera, mai gonfiarla" };
      }
      case "management":
        return isNum(m.governanceRisk)
          ? { label: "ISS Shareholder Rights Risk (1 il migliore, 10 il peggiore)", value: fmtDec0(m.governanceRisk),
              note: "CV del CEO, track record e giudizio dei dipendenti non sono esposti da fonti gratuite: resta la sola stabilità della governance" }
          : { label: "esperienza del management e stabilità della governance", value: null,
              note: "non esposti da fonti gratuite: valore neutro, da correggere a mano" };
      case "azionariato":
        return isNum(m.insiders)
          ? { label: "quota in mano a insider e soci strategici · accesso ai mercati " +
                     (m.accessoMercati === 2 ? "ampio" : m.accessoMercati === 1 ? "limitato" : "non testato"),
              value: pct(m.insiders),
              note: "la ricchezza del proprietario e la natura dei fondi presenti nel capitale non sono desumibili dai dati" }
          : null;
      case "diversificazione":
        return { label: "ricavi della divisione principale sul totale", value: null,
                 note: "stanno nel segment reporting e non sono esposti da fonti gratuite: valore neutro, da correggere a mano" };
      default:
        return null;
    }
  }
  const fmtMld = v => {
    const loc = (typeof window !== "undefined" && window.TQ_LOCALE) || "it-IT";
    return Math.abs(v) >= 1000 ? (v / 1000).toLocaleString(loc, { maximumFractionDigits: 1 }) + " miliardi"
                               : v.toLocaleString(loc, { maximumFractionDigits: 0 }) + " milioni";
  };
  const fmtDec0 = v => String(Math.round(v));
  const fmtDec = v => isNum(v)
    ? v.toLocaleString((typeof window !== "undefined" && window.TQ_LOCALE) || "it-IT",
        { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "n/d";

  // ============================================================
  // 2. PROFILO DI BUSINESS — media ribilanciata = media × 6/7
  //    ov = eventuali giudizi manuali dell'analista { key: score }
  // ============================================================
  function businessProfile(c, ov) {
    const scores = BUSINESS_CRITERIA.map(cr => {
      const manual = ov && isNum(ov[cr.key]);
      const score = manual ? ov[cr.key] : c.business[cr.key];
      return { ...cr, score, manual, excluded: !isNum(score),
               measured: businessMeasure(cr.key, c.businessInputs || {}) };
    });
    // Il foglio calcola la media con MEDIA(H8:H44), che salta le celle vuote:
    // un driver non applicabile (tipicamente il rischio tecnologico, che la
    // slide 14 dice di lasciare in bianco in immobiliare, retail, utility e
    // infrastrutture) esce dalla media invece di entrarci come zero, e il
    // profilo si costruisce su nove voci invece di dieci — è la stessa cosa
    // che dice la slide 38, «tutte e 10 le valutazioni (o 9, qualora abbiate
    // escluso il giudizio sul Rischio Tecnologico)».
    const media = avg(scores.filter(s => !s.excluded).map(s => s.score)) * 6 / 7;
    let giudizio;
    if (media >= 6) giudizio = "Molto solido";
    else if (media >= 5) giudizio = "Solido";
    else if (media >= 4) giudizio = "Stabile";
    else if (media >= 3) giudizio = "Poco stabile";
    else if (media >= 2) giudizio = "Logoro";
    else giudizio = "Pericolante";
    return { scores, media, giudizio };
  }

  // ============================================================
  // 3. PROFILO FINANZIARIO — 7 metriche, medie 3 anni → score 0-6
  //    Metodo delle slide: score INTERO per ogni driver, scelto
  //    interpolando tra le soglie di fascia e arrotondando alla
  //    soglia più vicina (es. Ebitda margin 30% → fascia 3-4,
  //    più vicino a 33% che a 20% → 4).
  // ============================================================
  // anchors: [valore, score] con i valori in ordine crescente (gli score
  // possono crescere o decrescere: es. leverage basso = score alto)
  function scoreInterp(v, anchors) {
    if (!isNum(v)) return 0;
    const a = anchors;
    if (v <= a[0][0]) return a[0][1];
    if (v >= a[a.length - 1][0]) return a[a.length - 1][1];
    for (let i = 1; i < a.length; i++) {
      if (v <= a[i][0]) {
        const [v0, s0] = a[i - 1], [v1, s1] = a[i];
        return Math.round(s0 + (s1 - s0) * (v - v0) / (v1 - v0));
      }
    }
    return a[a.length - 1][1];
  }

  function financialProfile(c, r) {
    const H = a => a.slice(0, 3);           // anni consuntivi
    const netCash = avg(H(r.pfn)) < 0;
    const cinNeg = avg(H(r.cin)) < 0;
    const ebitdaNeg = avg(H(c.fin.ebitda.slice(0, 3))) < 0;
    const m = [];

    // Crescita attesa dei ricavi: la slide fissa al 30% annuo la soglia oltre la
    // quale i consuntivi non descrivono più la società, e chiede di leggere
    // dimensione e marginalità sull'anno di stima immediatamente successivo.
    const fastGrowth = Math.pow(c.fin.revenues[3] / c.fin.revenues[2], 1) - 1 > 0.30;
    // Fatturato volatile (la slide parla di «erraticità dei prezzi delle materie
    // prime, come il petrolio o l'energia elettrica»): lì chiede la media di tre
    // anni invece del dato puntuale.
    // La misura è lo SCARTO FRA I DUE TASSI di crescita annui, non la
    // dispersione dei ricavi attorno alla loro media: quest'ultima cresce con la
    // crescita, e segnalava come volatile Microsoft, che cresce del 18% l'anno
    // in modo regolarissimo. Due tassi che distano più di 20 punti — un +40%
    // seguito da un −25% — sono invece erraticità vera.
    const revVolatile = isNum(r.revGrowth[1]) && isNum(r.revGrowth[2]) &&
                        Math.abs(r.revGrowth[1] - r.revGrowth[2]) > 0.20;

    // 1. Dimensione dei Ricavi, riga 4 del foglio: «Dimensione dei Ricavi (EUR)».
    // Le soglie sono in EURO: senza convertire, una società americana da 12
    // miliardi di dollari veniva misurata come se ne fatturasse 12 di euro.
    // Anno di riferimento (slide 6): l'ultimo consuntivo; media di tre anni se
    // il fatturato è volatile; primo anno di stima se la crescita supera il 30%.
    const toEur = isNum(c.eurRate) && c.eurRate > 0 ? c.eurRate : 1;
    const sizeLocal = fastGrowth ? c.fin.revenues[3]
                    : revVolatile ? avg(H(c.fin.revenues))
                    : c.fin.revenues[2];
    const size = sizeLocal * toEur;
    m.push({ label: "Dimensione dei Ricavi", value: size, fmt: "mln", eur: toEur !== 1,
      base: fastGrowth ? "stima" : revVolatile ? "media3" : "ultimo",
      score: scoreInterp(size, [[100, 0], [250, 1], [500, 2], [1500, 3], [5000, 4], [10000, 5], [20000, 6]]) });

    // 2. Ebitda margin: media dei tre consuntivi, o margine atteso dell'anno
    // successivo per le società ad alta crescita (slide 14)
    const em = fastGrowth ? r.ebitdaMargin[3] : avg(H(r.ebitdaMargin));
    m.push({ label: "Ebitda Margin (Ebitda/Ricavi)", value: em, fmt: "pct",
      score: em < 0 ? 0 : scoreInterp(em, [[0, 0], [0.05, 1], [0.12, 2], [0.20, 3], [0.33, 4], [0.50, 5], [0.60, 6]]) });

    // 3. ROA = Ebit/CIN (media 3 anni): negativo o CIN negativo→0 · >30%→6
    const roa = avg(H(r.roa).filter(isNum));
    m.push({ label: "Return on Assets (Ebit/CIN)", value: roa, fmt: "pct",
      score: (cinNeg || roa < 0) ? 0 : scoreInterp(roa, [[0, 0], [0.04, 1], [0.08, 2], [0.12, 3], [0.16, 4], [0.20, 5], [0.30, 6]]) });

    // 4. Interest Coverage = Ebitda/Oneri lordi (media 3 anni): negativo→0 · >20x→6
    //    (oneri finanziari nulli → copertura infinita → 6)
    const icrVals = H(r.coverage).filter(isNum);
    const icr = icrVals.length ? avg(icrVals) : Infinity;
    const noInterest = !icrVals.length || icr === Infinity;
    m.push({ label: "Interest Coverage (Ebitda/Oneri Fin.)", value: noInterest ? NaN : icr, fmt: "x",
      score: noInterest ? (ebitdaNeg ? 0 : 6) :
        icr < 0 ? 0 : scoreInterp(icr, [[0, 0], [1.5, 1], [2.5, 2], [5, 3], [10, 4], [15, 5], [20, 6]]) });

    // 5. Leverage = PFN/Ebitda (media 3 anni): cassa netta o <0,5x→6 · >6,5x o Ebitda neg→0
    const lev = avg(H(r.leverage));
    m.push({ label: "Leverage (PFN/Ebitda)", value: lev, fmt: "x",
      score: netCash ? 6 : ebitdaNeg ? 0 :
        scoreInterp(lev, [[0.5, 6], [1.5, 5], [2.5, 4], [3.5, 3], [4.5, 2], [5.5, 1], [6.5, 0]]) });

    // 6. FCF Leverage = FCF/PFN (media 3 anni): cassa netta o >25%→6 · <-10%→0
    // Il foglio calcola il rapporto anno per anno e poi ne fa la media
    // (righe H23, H30, H37 → H16), come per tutti gli altri sei indici. Qui si
    // faceva invece il rapporto fra le due medie, che su una società con flussi
    // o debito irregolari dà un numero diverso.
    const fcfLev = avg(H(r.fcfPfn).filter(isNum));
    m.push({ label: "FCF Leverage (FCF/PFN)", value: netCash ? NaN : fcfLev, fmt: "pct",
      score: netCash ? 6 :
        scoreInterp(fcfLev, [[-0.10, 0], [-0.02, 1], [0.025, 2], [0.065, 3], [0.11, 4], [0.18, 5], [0.25, 6]]) });

    // 7. Debt-to-Asset = PFN/CIN (media 3 anni): cassa netta o <10%→6 · >95% o CIN neg→0
    const pfnCin = avg(H(r.pfnCin));
    m.push({ label: "PFN / Capitale Investito Netto", value: netCash ? NaN : pfnCin, fmt: "pct",
      score: netCash ? 6 : cinNeg ? 0 :
        scoreInterp(pfnCin, [[0.10, 6], [0.25, 5], [0.50, 4], [0.70, 3], [0.80, 2], [0.90, 1], [0.95, 0]]) });

    const media = avg(m.map(x => x.score));
    let giudizio;
    if (media >= 5) giudizio = "Eccellente";
    else if (media >= 4) giudizio = "Ottimo";
    else if (media >= 3) giudizio = "Buono";
    else if (media >= 2) giudizio = "Sufficiente";
    else if (media >= 1) giudizio = "Insufficiente";
    else giudizio = "Gravemente insufficiente";
    return { metrics: m, media, giudizio, netCash };
  }

  // ============================================================
  // 4. MATRICE DEL RATING — foglio "Matrice del rating"
  // ============================================================
  const RATING_MATRIX = [
    // colonne: Eccellente(5-6), Ottimo(4-4.9), Buono(3-3.9), Suff(2-2.9), Insuff(1-1.9), Grav(0-0.9)
    { min: 6, label: "Molto solido",  cells: ["10 / 9+", "9", "8+ / 8", "8-", "7", "7- / 6+"] },
    { min: 5, label: "Solido",        cells: ["9 / 9-", "8+ / 8", "8- / 7+", "7", "6+", "6"] },
    { min: 4, label: "Stabile",       cells: ["8 / 8-", "7+", "7 / 7-", "7- / 6+", "6", "4"] },
    { min: 3, label: "Poco stabile",  cells: ["7 / 7-", "7-", "6+", "6", "5", "3"] },
    { min: 2, label: "Logoro",        cells: ["6+", "6+", "6", "5", "4", "3 / 2"] },
    { min: -Infinity, label: "Pericolante", cells: ["5", "5", "5 / 4", "4", "3", "2"] },
  ];
  const FIN_COLS = ["Eccellente (5,0-6,0)", "Ottimo (4,0-4,9)", "Buono (3,0-3,9)", "Sufficiente (2,0-2,9)", "Insufficiente (1,0-1,9)", "Grav. insufficiente (0,0-0,9)"];

  // "8+" → 8.333, "8-" → 7.667, "8" → 8; "10 / 9+" → media dei due
  function ratingToNumber(txt) {
    const parse = t => {
      t = t.trim();
      if (t.endsWith("+")) return parseInt(t) + 1 / 3;
      if (t.endsWith("-")) return parseInt(t) - 1 / 3;
      return parseInt(t);
    };
    const parts = String(txt).split("/").map(parse);
    return avg(parts);
  }
  function numberToRating(v) {
    v = Math.max(0, Math.min(10, v));
    const thirds = Math.round(v * 3);         // arrotonda al terzo di punto
    const int = Math.round(thirds / 3);
    const rem = thirds - int * 3;             // -1, 0, +1
    if (rem === 0) return String(int);
    return rem > 0 ? `${int}+` : `${int}-`;
  }

  function ratingMatrix(bp, fp) {
    const rowIdx = RATING_MATRIX.findIndex(r => bp.media >= r.min);
    const colIdx = fp.media >= 5 ? 0 : fp.media >= 4 ? 1 : fp.media >= 3 ? 2 : fp.media >= 2 ? 3 : fp.media >= 1 ? 4 : 5;
    const cell = RATING_MATRIX[rowIdx].cells[colIdx];
    return { rowIdx, colIdx, cell, score: ratingToNumber(cell), matrix: RATING_MATRIX, cols: FIN_COLS };
  }

  // ============================================================
  // 5. ANALISI DI LIQUIDITÀ — foglio "Analisi di liquidità"
  // ============================================================
  function liquidityAnalysis(c, r) {
    const f = c.fin, L = c.liquidity;
    // FCF atteso: la slide dà la regola in modo esplicito, due volte —
    // «fino al 1° semestre dell'anno in corso, andrà bene utilizzare il FCF
    // atteso dell'anno stesso; se invece avrete già i dati relativi al terzo
    // trimestre, dovrete utilizzare il FCF atteso dell'anno successivo».
    // Prima si prendeva il primo anno di stima moltiplicato per 1,25, un
    // coefficiente che non sta né nel foglio né nelle slide e che a fine
    // esercizio guardava a un anno ormai quasi concluso.
    const ph = fiscalPhase(c);
    const primoSemestre = ph <= 0.5;
    const fcf12m = primoSemestre ? r.fcf[3] : r.fcf[4];
    const fonti = [
      { label: "Cassa a bilancio", v: f.cash[2] },
      // Riga C6 del foglio: gli investimenti finanziari a breve entrano SOLO
      // «se ragionevolmente liquidabili al loro valore». La slide lo mostra su
      // due casi in cui vanno esclusi — Amplifon e Autogrill li hanno entrambi
      // sotto forma di prestiti a terzi, non di titoli smobilizzabili — ma la
      // distinzione sta nelle note al bilancio e non è leggibile dai dati.
      // Restano quindi dentro, su una riga propria e dichiarata, invece che
      // sommati alla cassa dove non si vedevano.
      { label: "Investimenti fin. a breve (se ragionevolmente liquidabili)", v: f.stInv[2], assunzione: true },
      { label: "Free Cash Flow (se positivo) atteso nei prox 12-18 mesi", v: Math.max(fcf12m, 0) },
      { label: "Linee \"committed\" non tirate", v: L.committedLines },
      { label: "Eventuali aumenti di capitale annunciati", v: L.capitalIncrease },
      { label: "Cessione di asset annunciata", v: L.assetDisposals },
      { label: "Altre fonti", v: L.otherSources },
    ];
    const impieghi = [
      { label: "Debiti finanziari a breve termine", v: f.stDebt[2] },
      { label: "Free Cash Flow (se negativo) nei prox 12-18 mesi", v: Math.max(-fcf12m, 0) },
      { label: "Eventuali acquisti di asset annunciati", v: L.assetPurchases },
      { label: "Eventuali dividendi annunciati", v: L.announcedDividends },
      { label: "Altri impieghi", v: L.otherUses },
    ];
    const totFonti = sum(fonti.map(x => x.v));
    const totImpieghi = sum(impieghi.map(x => x.v));
    const index = totFonti / totImpieghi;
    let giudizio, notch, avoid = false;
    if (index >= 1.40) { giudizio = "Eccellente"; notch = 1; }
    else if (index >= 1.20) { giudizio = "Soddisfacente"; notch = 0; }
    else if (index >= 1.10) { giudizio = "Sufficiente"; notch = 0; }
    else if (index >= 0.80) { giudizio = "Insufficiente"; notch = -1; }
    // Sotto 0,80x il foglio (cella J9) non scrive un notch: scrive «Evitare
    // l'investimento», ed è quello che il modello fa già con `avoid`, che
    // sostituisce il giudizio finale. Il notch resta quindi a −1, come nella
    // fascia sopra: prima ne toglieva due, un peggioramento che il foglio non
    // prevede e che si sommava a un verdetto già decisivo.
    else { giudizio = "Critica"; notch = -1; avoid = true; }
    // Covenant finanziari: la slide 36 li introduce sul caso Autogrill con le
    // due soglie tipiche dei contratti di finanziamento — Debito/Ebitda sotto
    // 3,5x e Ebitda/Oneri finanziari sopra 4,5x. Il rispetto effettivo sta nel
    // contratto e non è leggibile, ma quando entrambi i parametri sono violati
    // vale la pena dirlo: è la situazione in cui le banche possono chiedere il
    // rimborso immediato e il debito non corrente diventa a tutti gli effetti
    // un impiego di breve.
    const H = a => a.slice(0, 3);
    const levMedio = avg(H(r.leverage).filter(isNum));
    const covMedio = avg(H(r.coverage).filter(isNum));
    const covenant = isNum(levMedio) && isNum(covMedio) && levMedio > 3.5 && covMedio < 4.5
      ? { lev: levMedio, cov: covMedio } : null;
    return { fonti, impieghi, totFonti, totImpieghi, index, giudizio, notch, avoid, covenant, primoSemestre };
  }

  // ============================================================
  // 6. PROFILO DI MKT QUALITATIVO — score = Σ risposte / 3
  // ============================================================
  // La grandezza misurata dietro a ciascuna delle dodici domande, o la ragione
  // per cui non c'è. Stessa logica di businessMeasure().
  function qualitativeMeasure(i, m, cur) {
    const loc = (typeof window !== "undefined" && window.TQ_LOCALE) || "it-IT";
    const pct = v => isNum(v) ? (v * 100).toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%" : null;
    const nd = { label: "non desumibile dai dati pubblici: valore neutro, da correggere a mano", value: null };
    switch (i) {
      case 0: return { label: "CAGR atteso dei ricavi sui tre anni di stima", value: pct(m.cagrAtteso) };
      case 1: return { label: "Ebitda margin come indizio di potere di marca", value: pct(m.ebitdaMargin),
                       note: "la riconoscibilità del marchio non si misura: qui resta un'approssimazione dichiarata" };
      case 2: return nd;
      case 3: return { label: "beta a 5 anni", value: isNum(m.beta) ? m.beta.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null };
      case 4: return isNum(m.shortPctFloat)
                ? { label: "posizioni corte sul flottante", value: pct(m.shortPctFloat) }
                : { label: "short interest non pubblicato per questo mercato", value: null,
                    note: "lo short selling è pratica statunitense: fuori dagli Stati Uniti il driver non ha valore, come dice il metodo" };
      case 5: return { label: "Free Cash Flow atteso medio " + fmtSigned(m.fcfAtteso, cur) + " contro cassa e titoli a bilancio " + fmtSigned(m.cassa, cur), value: null };
      case 6: return { label: "Free Cash Flow ÷ Ebitda, media dei tre esercizi", value: pct(m.fcfConversion) };
      case 7: return nd;
      case 8: return { label: "ROE medio dei tre esercizi", value: pct(m.roe) };
      case 9: return { label: "rating ESG non esposto da fonti gratuite", value: null,
                       note: "MSCI lo pubblica solo sul proprio sito, una società alla volta: valore neutro, da correggere a mano" };
      case 10: return { label: m.tsrFonte === "tsr5y" ? "rendimento annuo composto a 5 anni, dividendi inclusi"
                                                      : "crescita annua del prezzo sulle chiusure d'esercizio disponibili",
                        value: pct(m.tsr5y) };
      case 11: return nd;
      default: return null;
    }
  }
  const fmtSigned = (v, cur) => {
    if (!isNum(v)) return "n/d";
    const loc = (typeof window !== "undefined" && window.TQ_LOCALE) || "it-IT";
    return (cur ? cur + " " : "") + v.toLocaleString(loc, { maximumFractionDigits: 0 }) + " mln";
  };

  function qualitativeProfile(c, ov) {
    const mis = c.qualitativeInputs || {};
    const items = QUALITATIVE_QUESTIONS.map((q, i) => {
      const manual = ov && isNum(ov[i]);
      return { ...q, value: manual ? ov[i] : c.qualitative[i], manual, idx: i,
               measured: qualitativeMeasure(i, mis, c.currency) };
    });
    const total = sum(items.map(it => it.value));
    return { items, total, notch: total / 3 };
  }

  // ============================================================
  // 7. MULTIPLI STORICI — foglio "Profilo di mkt (multipli stor.)"
  //
  //    Il foglio non calcola un fair value di OGGI: calcola un TARGET PRICE A
  //    12 MESI, e lo confronta con il prezzo attuale (colonna G17: =F17/$I$4-1,
  //    dove I4 è «Prezzo di mercato attuale»). La slide 36 lo dice per esteso
  //    sull'esempio LVMH: «per stimare il target price atteso tra 12 mesi (es.
  //    nel 2023), il file moltiplicherà tale valore per i ricavi attesi nel
  //    2024». È la convenzione del price target a dodici mesi, e un multiplo
  //    NTM per definizione accoppia l'EV a una data con la grandezza dei
  //    dodici mesi successivi: se la data obiettivo è fra un anno, la
  //    grandezza è quella dell'anno dopo ancora.
  //
  //    Le colonne del foglio (riga 6) sono E = ultimo consuntivo +1,
  //    F = +2, G = +3, cioè i nostri indici 3, 4 e 5. Le formule:
  //      NTM EV/x   F17 = (multiplo × G[grandezza] − G14[PFN]) / F7[azioni]
  //      NTM P/E    F23 = multiplo × G8[EPS]
  //      LTM EV/x   F25 = (multiplo × F[grandezza] − F14[PFN]) / F7[azioni]
  //      LTM P/E    F31 = multiplo × F8    LTM P/BV F33 = multiplo × F9
  //      LTM MC/FCF F35 = (multiplo × F10[FCF]) / F7
  //    quindi: NTM sull'indice 5 con la PFN dell'indice 5, LTM sull'indice 4
  //    con la PFN dell'indice 4.
  //
  //    Il foglio divide per le azioni ATTESE all'anno F (cella F7); qui restano
  //    quelle correnti, perché le stime sul numero di azioni non sono esposte
  //    da fonti gratuite. È l'unico scostamento, e vale l'entità dei buyback
  //    di un anno.
  // ============================================================
  function historicalMultiples(c, r, ov5, ov3) {
    const f = c.fin, sh = c.shares, P = c.price;
    const iL = 4, iN = 5;                       // colonne F e G del foglio
    const epsL = f.netIncome[iL] / sh, epsN = f.netIncome[iN] / sh;
    const bvpsL = f.equity[iL] / sh;
    const fcfL = r.fcf[iL];
    const defs = [
      { key: "ntmEvRev",    label: "NTM EV/Revenues",  tp: m => (m * f.revenues[iN] - r.pfn[iN]) / sh },
      { key: "ntmEvEbitda", label: "NTM EV/Ebitda",    tp: m => (m * f.ebitda[iN]   - r.pfn[iN]) / sh },
      { key: "ntmEvEbit",   label: "NTM EV/Ebit",      tp: m => (m * f.ebit[iN]     - r.pfn[iN]) / sh },
      { key: "ntmPe",       label: "NTM P/E",          tp: m => m * epsN },
      { key: "ltmEvRev",    label: "LTM EV/Revenues",  tp: m => (m * f.revenues[iL] - r.pfn[iL]) / sh },
      { key: "ltmEvEbitda", label: "LTM EV/Ebitda",    tp: m => (m * f.ebitda[iL]   - r.pfn[iL]) / sh },
      { key: "ltmEvEbit",   label: "LTM EV/Ebit",      tp: m => (m * f.ebit[iL]     - r.pfn[iL]) / sh },
      { key: "ltmPe",       label: "LTM P/E",          tp: m => m * epsL },
      { key: "ltmPbv",      label: "LTM P/BV",         tp: m => m * bvpsL },
      { key: "ltmMcFcf",    label: "LTM Mkt Cap/FCF",  tp: m => (m * fcfL) / sh },
    ];
    const evOk = evBridgeMeaningful(c);
    // La media storica di un multiplo è calcolata solo sugli anni in cui il
    // denominatore era positivo, ma applicandola si moltiplicava per la
    // grandezza di oggi qualunque fosse il suo segno. La dispensa lo dice:
    // «con società in perdita operativa la maggior parte dei multipli non è
    // applicabile, perché il denominatore è negativo». Su una banca il flusso
    // di cassa libero è strutturalmente negativo e "Mkt Cap/FCF" restituiva un
    // target price di −202 dollari per JP Morgan, poi mediato con gli altri.
    const rows = defs.map(d => {
      const m5 = c.mult5[d.key], m3 = c.mult3[d.key];
      const noEv = d.key.indexOf("Ev") > 0 && !evOk;   // multiplo su EV in una società finanziaria
      const t5 = (m5 && !noEv) ? d.tp(m5) : NaN, t3 = (m3 && !noEv) ? d.tp(m3) : NaN;
      const tp5 = t5 > 0 ? t5 : NaN, tp3 = t3 > 0 ? t3 : NaN;
      const na = noEv || (!isNum(tp5) && !isNum(tp3));
      return { label: d.label, m5, m3, tp5, tp3, up5: tp5 / P - 1, up3: tp3 / P - 1, na, noEv };
    });
    const tp5avg = avg(rows.map(x => x.tp5).filter(isNum));
    const tp3avg = avg(rows.map(x => x.tp3).filter(isNum));
    // Il foglio ha DUE interruttori di rilevanza, non uno: F38 sulla finestra a
    // 5 anni e J38 su quella a 3, e la media finale (G41) prende solo le
    // finestre attive. La slide 35 mostra a cosa servono — quando una delle due
    // medie è distorta da una fase di mercato eccezionale, si spegne quella
    // sola invece di buttare l'intero metodo. È una scelta da analista, non una
    // regola: entrambe restano accese finché il target è calcolabile, e i due
    // interruttori sono sulla scheda.
    const w5 = ov5 !== false && isNum(tp5avg) && tp5avg > 0;
    const w3 = ov3 !== false && isNum(tp3avg) && tp3avg > 0;
    const usate = [w5 ? tp5avg : NaN, w3 ? tp3avg : NaN].filter(isNum);
    const target = usate.length ? avg(usate) : NaN;
    return { rows, tp5avg, tp3avg, up5: tp5avg / P - 1, up3: tp3avg / P - 1,
             w5, w3, ov5, ov3, target, upside: target / P - 1 };
  }

  // ============================================================
  // 8. PEER ANALYSIS — regressione multiplo ↔ CAGR (SLOPE/INTERCEPT)
  // ============================================================
  function peerAnalysis(c, r) {
    const f = c.fin, P = c.price, sh = c.shares;
    // CAGR società su anni di stima (+1 → +3, 2 anni) come nel foglio
    const coCagr = {
      rev:    Math.pow(f.revenues[5] / f.revenues[3], 1 / 2) - 1,
      ebitda: Math.pow(f.ebitda[5] / f.ebitda[3], 1 / 2) - 1,
      eps:    Math.pow(f.netIncome[5] / f.netIncome[3], 1 / 2) - 1,
    };
    const mkReg = (xKey, yKey, cagr, fallbackMult) => {
      // Un peer senza multiplo entra nel file con 0 (in build/transform.py lo
      // zero è il segnaposto di "dato non calcolabile", non un multiplo di
      // zero volte gli utili): trattarlo come un'osservazione vera storce la
      // pendenza della retta. Va escluso, non azzerato.
      const usable = c.peers.filter(p => isNum(p[yKey]) && p[yKey] > 0 && isNum(p[xKey]));
      const xs = usable.map(p => p[xKey]);
      const ys = usable.map(p => p[yKey]);
      // regressione valida solo con ≥2 peer con x distinti; altrimenti si
      // usa la media dei multipli dei peer (o il multiplo storico della società)
      if (xs.length < 2 || new Set(xs).size < 2) {
        const m = ys.length ? avg(ys) : fallbackMult;
        return { slope: 0, intercept: m, targetMult: m, cagr, clamped: false };
      }
      let fit = slopeIntercept(ys, xs);
      // Slide 19: «quando nella distribuzione dei peer ci sono disparità nei
      // multipli esagerata rispetto ai tassi di crescita, allora è meglio
      // eliminare o aggiustare lo specifico multiplo che appare meno
      // coerente». Il comparabile che sta a più del doppio o a meno della metà
      // di quanto la retta prevede per la SUA crescita non descrive la
      // relazione fra multiplo e crescita: si toglie e si rifà il calcolo una
      // volta sola, purché ne restino almeno tre.
      let scartati = [];
      if (xs.length >= 4) {
        const coerenti = usable.filter(p => {
          const atteso = fit.slope * p[xKey] + fit.intercept;
          if (!(atteso > 0)) return true;
          const r = p[yKey] / atteso;
          return r >= 0.5 && r <= 2;
        });
        if (coerenti.length >= 3 && coerenti.length < usable.length) {
          scartati = usable.filter(p => !coerenti.includes(p)).map(p => p.name);
          const xs2 = coerenti.map(p => p[xKey]), ys2 = coerenti.map(p => p[yKey]);
          if (new Set(xs2).size >= 2) {
            fit = slopeIntercept(ys2, xs2);
            ys.length = 0; ys.push(...ys2);
          } else scartati = [];
        }
      }
      // Foglio "Profilo di mkt (peer analysis)", riga 23:
      //   Multiplo target = PENDENZA × CAGR società + INTERCETTA
      // Nessun vincolo sul punto in cui la retta viene letta: quando il
      // risultato non sta in piedi, il foglio lo esclude col flag "Rilevante"
      // (riga 30), non correggendo la formula.
      const { slope, intercept } = fit;
      const targetMult = slope * cagr + intercept;
      const lo = Math.min(...ys), hi = Math.max(...ys);
      return { slope, intercept, targetMult, cagr, scartati,
               extrapolated: targetMult < lo || targetMult > hi, lo, hi };
    };
    const regRev    = mkReg("revCagr", "evRev", coCagr.rev, c.mult5.ltmEvRev);
    const regEbitda = mkReg("ebitdaCagr", "evEbitda", coCagr.ebitda, c.mult5.ltmEvEbitda);
    const regPe     = mkReg("epsCagr", "pe", coCagr.eps, c.mult5.ltmPe);

    // Foglio "Profilo di mkt (peer analysis)", righe 25-29:
    //   EV      E25 = multiplo target × D8, dove D8 = multipli!G11 (ricavi indice 5)
    //   PFN     E26 = multipli!G14                       (PFN indice 5)
    //   azioni  E28 = multipli!F7                        (azioni indice 4)
    //   P/E     K29 = multiplo × J8, dove J8 = multipli!G8 (EPS indice 5)
    // Stessa data obiettivo dei multipli storici: un target price a 12 mesi
    // costruito su multipli forward, non un fair value di oggi.
    const iM = 5;
    const M = k => f[k][iM];
    const pfnRef = r.pfn[iM];
    const evOk = evBridgeMeaningful(c);
    // Slide 21: «non tutti i multipli sono adatti per i vari settori o per le
    // tipologie di azioni. Tipicamente per le società "value" tutti e tre i
    // multipli possono andare bene. Per le "growth" è consigliabile utilizzare
    // solo l'EV/Revenues». Su una società in forte crescita Ebitda e utili
    // sono piccoli o negativi e i due multipli che li usano al denominatore
    // esplodono; i ricavi no.
    const growth = Math.pow(f.revenues[5] / f.revenues[3], 1 / 2) - 1 > 0.25;
    const tpRev    = evOk ? (regRev.targetMult    * M("revenues") - pfnRef) / sh : NaN;
    const tpEbitda = (evOk && !growth) ? (regEbitda.targetMult * M("ebitda") - pfnRef) / sh : NaN;
    const tpPe     = growth ? NaN : regPe.targetMult * (M("netIncome") / sh);
    const target = avg([tpRev, tpEbitda, tpPe].filter(isNum));
    return {
      coCagr, regRev, regEbitda, regPe, growth,
      tpRev, tpEbitda, tpPe, pfnRef,
      evRev: regRev.targetMult * M("revenues"),
      evEbitda: regEbitda.targetMult * M("ebitda"),
      target, upside: target / P - 1,
    };
  }

  // ============================================================
  // 9. WACC — foglio "Profilo di mkt (Calcolo WACC)"
  // ============================================================
  function waccCalc(c, r) {
    const w = c.wacc, f = c.fin;
    // Tax rate prospettico, celle C13:E20 del foglio: aliquota implicita anno
    // per anno sui tre esercizi di stima (imposte ÷ utile ante imposte), poi
    // la media. La nota in D20 dice quando NON fidarsene: «se risultato poco
    // lineare nel tempo o troppo sottostimato/sovrastimato o negativo,
    // inserire un dato ragionevole in linea con la tassazione del Paese».
    // Qui le tre condizioni sono una regola: ogni anno dentro una banda
    // plausibile e i tre anni vicini fra loro; altrimenti si ripiega
    // sull'aliquota effettiva storica della società, che è il «dato
    // ragionevole» più vicino disponibile.
    // Prima il ripiego scattava SEMPRE, e l'aliquota prospettica non veniva
    // mai usata: le stime, costruite su ricavi e utili di consenso, producono
    // aliquote implicite che oscillano (Adobe 2%, Merck 3%, KLA 0%) perché
    // utile netto ed Ebit sono stimati separatamente e fra loro non tornano.
    const taxYears = [3, 4, 5].map(i => {
      const ebt = f.ebit[i] + f.grossFinExp[i];
      return ebt > 0 ? 1 - f.netIncome[i] / ebt : NaN;
    });
    const impliedTax = avg(taxYears.filter(isNum));
    const taxOk = taxYears.every(x => isNum(x) && x >= 0.05 && x <= 0.50) &&
                  (Math.max(...taxYears) - Math.min(...taxYears)) <= 0.15;
    const tax = taxOk ? impliedTax : (w.taxOverride != null ? w.taxOverride : impliedTax);
    const taxFonte = taxOk ? "prospettico" : "storico";
    // Beta: unlever di settore → relever società → aggiustamento di Blume
    const unleveredBeta = w.sectorBeta / (1 + (1 - w.sectorTax) * w.sectorDE);
    const grossDebtNow = f.stDebt[2] + f.ltDebt[2];
    const mktCapNow = c.price * c.shares;
    const de = grossDebtNow / mktCapNow;
    const releveredBeta = unleveredBeta * (1 + (1 - tax) * de);
    const blumeBeta = releveredBeta * (2 / 3) + 1 * (1 / 3);
    // ke (CAPM) = (ERP + CRP) × β + rf + extra
    const ke = (w.erp + w.crp) * blumeBeta + w.rf + w.extra;
    // kd = oneri finanziari lordi ÷ debiti finanziari lordi MEDI di due
    // esercizi (celle C45, C49, C51 del foglio). Nessun pavimento e nessun
    // tetto: la slide 31 mostra Johnson & Johnson con un kd dello 0,5% contro
    // un risk-free del 3,78%, ed è un dato vero — debito vecchio a cedola
    // bassa. Avevo introdotto una banda [rf, rf+15%] per impedire che il WACC
    // finisse sotto il tasso privo di rischio; il foglio non la prevede, e il
    // caso che la motivava (le case auto con banca interna, dove gli oneri non
    // coprono il debito perché stanno nel costo del venduto del segmento
    // finanziario) è già escluso in blocco dal test sulla captive finance.
    // Senza pavimento restano quattro società col WACC sotto il risk-free, e
    // sono esattamente quelle quattro: per loro non si pubblica alcun target.
    const avgDebt = (grossDebtNow + f.stDebt[1] + f.ltDebt[1]) / 2;
    const kd = avgDebt > 0 ? -f.grossFinExp[2] / avgDebt : 0;

    // pesi su debito lordo e market cap (cella C11 = C28/(C28+C29))
    const dW = grossDebtNow / (grossDebtNow + mktCapNow);
    const eW = 1 - dW;
    const wacc = eW * ke + dW * kd * (1 - tax);
    return { impliedTax, taxYears, taxFonte, tax, unleveredBeta, releveredBeta, blumeBeta,
             ke, kd, avgDebt, de, dW, eW, wacc, grossDebtNow, mktCapNow };
  }

  // ============================================================
  // 10. DCF — foglio "Profilo di mkt (Calcolo DCF)"
  // ============================================================
  function dcfCalc(c, r, w) {
    const f = c.fin, d = c.dcf, wacc = w.wacc, tax = w.tax;
    const Y = 10;
    // Ricavi: 3 anni di stima + crescite anni 4-10
    const rev = [f.revenues[3], f.revenues[4], f.revenues[5]];
    for (let i = 0; i < 7; i++) rev.push(rev[rev.length - 1] * (1 + d.growth[i]));
    // Ebitda: 3 anni di stima, poi margine dell'anno 3 mantenuto
    const mEbitda = f.ebitda[5] / f.revenues[5];
    const ebitda = [f.ebitda[3], f.ebitda[4], f.ebitda[5]];
    for (let i = 3; i < Y; i++) ebitda.push(rev[i] * mEbitda);
    // D&A ed EBIT
    const da = rev.map(v => v * d.daPct);
    const ebit = ebitda.map((e, i) => e - da[i]);
    // EBT (Risultato ante imposte), come da slide: per i 3 anni di stima
    // EBT = Ebit + oneri finanziari; per gli anni 4-10 si mantiene il gap
    // percentuale tra Ebitda margin ed EBT margin dell'anno 3
    const gfe = f.grossFinExp[5];                                    // oneri (negativi)
    const ebt = [];
    for (let i = 0; i < 3; i++) ebt.push(ebit[i] + f.grossFinExp[3 + i]);
    const gapEbtY3 = ebitda[2] / rev[2] - ebt[2] / rev[2];           // gap margine anno 3
    for (let i = 3; i < Y; i++) ebt.push((ebitda[i] / rev[i] - gapEbtY3) * rev[i]);
    // Imposte sull'EBT e Utile netto; NOPAT = Ebitda + Imposte + Ammortamenti(-)
    const taxes = ebt.map(e => e > 0 ? -tax * e : 0);
    const nopat = ebitda.map((e, i) => e + taxes[i] - da[i]);
    const netIncome = ebt.map((e, i) => e > 0 ? e + taxes[i] : 0);   // Utile/Perdita netta
    // ΔCCN
    const prevRev = [f.revenues[2], ...rev.slice(0, Y - 1)];
    const dWC = rev.map((v, i) => d.ccnPct * (prevRev[i] - v));     // = CCN% × (rev t-1 − rev t)

    // Patrimonio netto prospettico (per Terminal ROE). Va calcolato PRIMA
    // delle capex, perché il tasso di reinvestimento che ne discende serve a
    // definire il livello di capex a regime.
    const eq = [f.equity[2]];
    for (let i = 0; i < Y; i++) eq.push(eq[i] + netIncome[i] - (i > 0 ? d.payout * netIncome[i - 1] : d.payout * f.netIncome[2]));
    const equityPath = eq.slice(1);
    const gTerm = Math.min(d.g, wacc - 0.01);
    const roeTerm = netIncome[Y - 1] / equityPath[Y - 1];
    const reinvestment = gTerm / roeTerm;
    // Il tasso di reinvestimento è g/ROE: perché descriva uno stato
    // stazionario deve stare fra zero e uno, cioè il ROE terminale deve essere
    // positivo e superiore alla crescita perpetua. Se non lo è, la società non
    // guadagna abbastanza per finanziare la propria crescita e la formula di
    // Gordon restituisce un flusso terminale negativo — un valore terminale
    // sotto zero, che non è una valutazione prudente, è un'assurdità.
    // Succedeva su Starbucks (ROE negativo, patrimonio eroso dai buyback),
    // BASF, Philips e GameStop. Lì la gamba di Gordon non si calcola.
    const gordonOk = isNum(reinvestment) && reinvestment >= 0 && reinvestment < 1;

    // --- Capex ---
    // Il foglio tiene una percentuale sui ricavi costante per tutto il piano.
    // Su una società che sta attraversando un ciclo di investimenti quella
    // percentuale non descrive un regime: Oracle ha speso in capex il 13%,
    // il 37% e l'82,6% dei ricavi nei tre esercizi, per una media del 44,2%
    // che, tenuta ferma per dieci anni su ricavi che intanto crescono, portava
    // a capex di 190 miliardi contro un NOPAT di 122 — un reinvestimento del
    // 113% dell'utile operativo, all'infinito.
    //
    // Il punto è che le due fasi del modello si contraddicevano. Il valore
    // terminale si costruisce su un reinvestimento pari a g/ROE (24,2% per
    // Oracle): è la definizione stessa di stato stazionario. Se l'ultimo anno
    // di piano reinveste il 113%, fra l'anno 10 e l'anno 11 il flusso passa da
    // −17 a +97 miliardi senza che succeda nulla. Il valore intrinseco usciva
    // per il 108% dal terminale, con la prima fase che valeva meno di zero.
    //
    // I primi tre anni restano quelli del piano analitico. Dal quarto la
    // percentuale converge verso il livello che rende l'anno 10 coerente col
    // valore terminale, cioè quello per cui il reinvestimento dell'ultimo anno
    // è esattamente g/ROE. È anche la lettura che la dispensa dà nel suo unico
    // esempio svolto: per J&J le capex di lungo periodo vengono ancorate al
    // livello degli ammortamenti, non alla media storica.
    const capexAnalitico = rev.map(v => -d.capexPct * v);
    let capex = capexAnalitico.slice();
    if (gordonOk) {
      // capex a regime nell'anno 10: FCFF = NOPAT × (1 − reinvestimento)
      const capexY10 = -(reinvestment * nopat[Y - 1] + da[Y - 1] + dWC[Y - 1]);
      const rateY10 = -capexY10 / rev[Y - 1];
      // mai sotto gli ammortamenti, come chiede il metodo
      const rateFin = Math.max(rateY10, d.daPct);
      for (let i = 3; i < Y; i++) {
        const q = (i - 2) / (Y - 3);                 // 0 → 1 dal 4° al 10° anno
        const rate = d.capexPct + (rateFin - d.capexPct) * q;
        capex[i] = -rate * rev[i];
      }
    }
    // FCFF = NOPAT + D&A − ΔCCN − Capex
    const fcff = nopat.map((n, i) => n + da[i] + dWC[i] + capex[i]);

    const dcfValue = npv(wacc, fcff);           // NPV dei 10 flussi

    // --- Terminal Value con formula di Gordon ---
    // La crescita perpetua deve restare sotto il tasso di sconto: il
    // denominatore (WACC − g) della formula di Gordon, se g lo raggiunge,
    // porta il valore terminale a infinito o a un numero negativo. La
    // dispensa dà la banda [risk free; crescita nominale del PIL mondiale] ma
    // presuppone un WACC più alto di entrambi; quando non lo è — società a
    // beta bassissimo e senza debito — g si ferma un punto sotto il WACC.
    const g = gTerm;
    const nopatTV = nopat[Y - 1] * (1 + g);
    const terminalROE = roeTerm;
    // Foglio "Profilo di mkt (Calcolo DCF)", righe 48-50:
    //   F48 Terminal ROE            = utile netto anno 10 / patrimonio anno 10
    //   F49 Tasso di reinvestimento = g / Terminal ROE
    //   F50 Terminal FCFF           = NOPAT(1+g) × (1 − reinvestimento)
    // Nessun limite sul reinvestimento: se il ROE terminale è piccolo il
    // flusso terminale collassa, ed è il flag "Rilevante?" (riga 69) a
    // scartare la gamba, non un vincolo sulla formula.
    const terminalFCFF = nopatTV * (1 - reinvestment);
    const tvGordon = gordonOk ? terminalFCFF / (wacc - g) : NaN;
    const pvTvGordon = tvGordon / Math.pow(1 + wacc, 11);
    const evGordon = pvTvGordon + dcfValue;

    // --- Bridge EV → Equity (dati ultimo consuntivo) ---
    const bridge = (f.stDebt[2] + f.ltDebt[2]) - f.cash[2] - f.stInv[2];   // = PFN
    const eqGordon = evGordon - bridge;
    const fairGordon = eqGordon / c.shares;

    // --- Terminal Value con exit multiple a 10 anni ---
    // Come da slide: media tra il multiplo EV/Ebitda LTM medio della società
    // (5 anni, dal foglio multipli) e il multiplo medio di settore
    // (Damodaran se disponibile in market_params, altrimenti media dei peer).
    const coMult = c.mult5 && c.mult5.ltmEvEbitda > 0 ? c.mult5.ltmEvEbitda : null;
    const peerMults = (c.peers || []).map(p => p.evEbitda).filter(x => isNum(x) && x > 0);
    const secMult = (isNum(d.sectorEvEbitda) && d.sectorEvEbitda > 0) ? d.sectorEvEbitda
                  : (peerMults.length ? avg(peerMults) : null);
    // Foglio DCF, riga 78: =IF(G76="SI"; MEDIA(società; settore); settore)
    // G76 è l'interruttore con cui l'analista dichiara se il multiplo STORICO
    // della società è rappresentativo di come varrà da matura. Qui è deciso da
    // una regola: al decimo anno la crescita è già sfumata a g (~2%), quindi un
    // multiplo che stava in piedi solo in ipercrescita non descrive più quella
    // società. Se il multiplo storico esce dalla banda [0,5x; 2x] di quello di
    // settore si usa il settore da solo, come fa il foglio quando l'analista
    // mette "NO". Senza questa regola Nvidia usciva con un exit multiple di
    // 33,8x l'Ebitda del 2036 e Oracle di 21,6x: valori terminali che da soli
    // valevano più di tutto il resto del piano.
    const coUsable = coMult && secMult ? (coMult >= 0.5 * secMult && coMult <= 2 * secMult) : !!coMult;
    const exitM = coMult && secMult ? (coUsable ? (coMult + secMult) / 2 : secMult)
                                    : (coMult || secMult || d.exitMultiple);
    const pvTvExit = (ebitda[Y - 1] * exitM) / Math.pow(1 + wacc, 10);
    const evExit = pvTvExit + dcfValue;
    const eqExit = evExit - bridge;
    const fairExit = eqExit / c.shares;

    // Il foglio calcola ENTRAMBE le gambe terminali e ne fa la media, e la
    // verifica che le tiene oneste è che si inquadrino a vicenda (la riga 69
    // scarta il DCF quando divergono oltre tre volte). Con una gamba sola quel
    // controllo non esiste più: resta un valore terminale che nessuno smentisce.
    // E quando a saltare è Gordon, il motivo è quasi sempre che il modello
    // proietta utile nullo al decimo anno — JP Morgan, Eni, Intel, Micron —
    // cioè una società che, come è modellata, non guadagna niente. Valutarla
    // con un multiplo di uscita sull'Ebitda sarebbe una risposta a una domanda
    // che il modello ha già dichiarato di non saper affrontare.
    const fair = (isNum(fairGordon) && fairGordon > 0 && isNum(fairExit) && fairExit > 0)
      ? avg([fairGordon, fairExit]) : NaN;
    const P = c.price;
    // Quanto le due gambe terminali (Gordon e multiplo di uscita) dicono
    // cose diverse. Dovrebbero inquadrare lo stesso valore da due lati: se
    // divergono di più di tre volte, la loro media non è una stima, è il
    // punto di mezzo fra due numeri scollegati — e il DCF va dichiarato
    // inattendibile invece che esposto come se fosse un fair value.
    const terminalSpread = (fairGordon > 0 && fairExit > 0)
      ? Math.max(fairGordon, fairExit) / Math.min(fairGordon, fairExit) : NaN;

    // --- Sensitivity Gordon: WACC ±1% × g ±0.5% ---
    const priceAt = (wq, gq) => {
      const tv = (nopat[Y - 1] * (1 + gq)) * (1 - gq / terminalROE) / (wq - gq) / Math.pow(1 + wq, 11);
      return (npv(wq, fcff) + tv - bridge) / c.shares;
    };
    const wRange = [-0.01, -0.005, 0, 0.005, 0.01].map(x => wacc + x);
    const gRange = [-0.005, -0.0025, 0, 0.0025, 0.005].map(x => g + x);
    const sensGordon = wRange.map(wq => gRange.map(gq => priceAt(wq, gq)));

    // --- Sensitivity Exit: WACC ±1% × multiplo ±2 ---
    const mRange = [-2, -1, 0, 1, 2].map(x => exitM + x);
    const sensExit = wRange.map(wq => mRange.map(mq =>
      (npv(wq, fcff) + (ebitda[Y - 1] * mq) / Math.pow(1 + wq, 10) - bridge) / c.shares));

    return {
      years: [...c.estYears, ...Array.from({ length: 7 }, (_, i) => c.estYears[2] + i + 1)],
      rev, ebitda, da, ebit, taxes, nopat, netIncome, dWC, capex, fcff, equityPath,
      dcfValue, g, nopatTV, terminalROE, reinvestment, terminalFCFF,
      tvGordon, pvTvGordon, evGordon, eqGordon, fairGordon, upGordon: fairGordon / P - 1,
      exitM, pvTvExit, evExit, eqExit, fairExit, upExit: fairExit / P - 1,
      bridge, fair, upside: fair / P - 1, terminalSpread,
      wRange, gRange, mRange, sensGordon, sensExit,
    };
  }

  // ============================================================
  // 11. SINTESI — foglio "Profilo di mkt (sintesi)"
  // ============================================================
  // Test di rilevanza AUTOMATICO, con le regole delle slide:
  // - multipli storici: non applicabili a società in perdita o "growth"
  //   (CAGR ricavi atteso >25%), perché fuorvianti (slide p280-281)
  // - peer analysis: servono comparabili a sufficienza
  // - DCF: metodo "assoluto", utilizzabile sempre (se calcolabile)
  // - infine: un metodo con target fuori scala rispetto alla mediana
  //   degli altri viene escluso (analogo al giudizio dell'analista)
  function autoRelevance(c, mult, peer, dcf) {
    const f = c.fin;
    const fwdCagr = Math.pow(f.revenues[5] / f.revenues[3], 1 / 2) - 1;
    const inLoss = f.ebitda[2] <= 0 || f.netIncome[2] <= 0;
    const out = {
      mult: { ok: true, reason: "" },
      peer: { ok: true, reason: "" },
      dcf:  { ok: true, reason: "" },
    };
    // Esclusioni "strutturali" (hard): il metodo non è proprio applicabile a
    // questa società. Le altre sono "morbide" (soft): il metodo funzionerebbe
    // ma il risultato è poco affidabile. La salvaguardia in fondo può
    // riabilitare solo le seconde.
    if (inLoss) out.mult = { ok: false, hard: true, reason: "società in perdita: multipli non applicabili" };
    else if (fwdCagr > 0.25) out.mult = { ok: false, reason: "growth stock (CAGR atteso " + Math.round(fwdCagr * 100) + "%): i multipli storici sono fuorvianti" };
    // de-rating strutturale: se il titolo tratta a meno della METÀ del multiplo di
    // riferimento, la convergenza assunta dai metodi relativi è quasi sempre
    // fuorviante (il mercato ha ri-prezzato il titolo): resta il DCF (valore intrinseco)
    const xfmt = v => String(v.toFixed(1)).replace(".", ",") + "x";
    const pfnNow = f.stDebt[2] + f.ltDebt[2] - f.cash[2] - f.stInv[2];
    const evNow = c.price * c.shares + pfnNow;
    // Multipli NTM correnti: EV di oggi sulle grandezze dei prossimi dodici
    // mesi, cioè il primo anno di stima. Sono il termine di paragone del
    // multiplo storico medio, che è misurato sulla stessa base.
    const niF = f.netIncome[3], ebF = f.ebitda[3];
    const peNowF = niF > 0 ? c.price / (niF / c.shares) : NaN;                           // NTM P/E corrente
    const evEbNowF = ebF > 0 && evNow > 0 ? evNow / ebF : NaN;                           // NTM EV/Ebitda corrente
    const histPe = avg([c.mult5 && c.mult5.ntmPe, c.mult3 && c.mult3.ntmPe].filter(isNum));
    const histEv = avg([c.mult5 && c.mult5.ntmEvEbitda, c.mult3 && c.mult3.ntmEvEbitda].filter(isNum));
    const ratios = [];
    if (isNum(peNowF) && peNowF > 0 && isNum(histPe) && histPe > 0) ratios.push({ label: "NTM P/E", now: peNowF, hist: histPe });
    if (isNum(evEbNowF) && evEbNowF > 0 && isNum(histEv) && histEv > 0) ratios.push({ label: "NTM EV/Ebitda", now: evEbNowF, hist: histEv });
    const worst = ratios.filter(x => x.now / x.hist < 0.5).sort((a, b) => a.now / a.hist - b.now / b.hist)[0];
    if (out.mult.ok && worst)
      out.mult = { ok: false, reason: "de-rating strutturale: " + worst.label + " corrente " + xfmt(worst.now) + " vs media storica " + xfmt(worst.hist) + " — mean reversion fuorviante" };
    if ((c.peers || []).length < 3) out.peer = { ok: false, reason: "comparabili insufficienti (" + (c.peers || []).length + " peer)" };
    // Il confronto EV/Ebitda con la retta dei peer presuppone che l'EV voglia
    // dire qualcosa: in banche e assicurazioni i peer non hanno un EV/Ebitda
    // sensato, la regressione ripiegava sul multiplo storico della società
    // (60x, il tetto) e il test scattava contro un numero inventato.
    const peerMult = peer && peer.regEbitda && peer.regEbitda.targetMult;
    if (out.peer.ok && evBridgeMeaningful(c) && isNum(evEbNowF) && evEbNowF > 0 && isNum(peerMult) && peerMult > 0 && evEbNowF / peerMult < 0.5)
      out.peer = { ok: false, reason: "de-rating specifico: EV/Ebitda corrente " + xfmt(evEbNowF) + " vs " + xfmt(peerMult) + " implicito dalla retta dei peer — confronto fuorviante" };
    // un target nullo o negativo (es. PFN che supera l'EV implicito) non è un prezzo:
    // va escluso come "non calcolabile", non mediato con gli altri metodi
    if (out.mult.ok && (!isNum(mult.target) || mult.target <= 0))
      out.mult = { ok: false, hard: true, reason: "target non calcolabile (valore implicito negativo)" };
    if (out.peer.ok && (!isNum(peer.target) || peer.target <= 0))
      out.peer = { ok: false, hard: true, reason: "target non calcolabile (la PFN supera l'EV implicito dai peer)" };
    if (!isNum(dcf.fair) || dcf.fair <= 0) out.dcf = { ok: false, hard: true, reason: "DCF non calcolabile con le ipotesi correnti" };
    else if (isNum(dcf.terminalSpread) && dcf.terminalSpread > 3)
      out.dcf = { ok: false, unreliable: true, reason: "le due stime del valore terminale divergono di " + xfmt(dcf.terminalSpread) + ": la loro media non è significativa" };

    // Enterprise value negativo: la posizione finanziaria netta supera la
    // capitalizzazione (tipico di banche e assicurazioni, dove le passività
    // non sono debito ma raccolta e riserve tecniche). Tutto l'impianto EV →
    // equity perde significato: il ponte "meno la PFN" aggiungerebbe più volte
    // il valore di borsa, gonfiando i target. Nessuno dei tre metodi si applica.
    if (evNow <= 0) {
      const why = "enterprise value negativo: i metodi basati sull'EV non si applicano a questa struttura di bilancio";
      out.mult = { ok: false, hard: true, reason: why };
      out.peer = { ok: false, hard: true, reason: why };
      out.dcf = { ok: false, hard: true, reason: why };
    }
    // Captive finance. Nelle case automobilistiche con banca interna (VW, BMW,
    // Mercedes, Ford, GM) il bilancio consolidato porta la raccolta con cui la
    // banca finanzia i clienti, ma non il portafoglio crediti che le sta
    // dall'altra parte, e gli interessi che paga finiscono nel costo del
    // venduto del segmento finanziario. Il tell è nei dati, non nel nome: un
    // debito lordo superiore all'INTERA capitalizzazione, a un costo apparente
    // inferiore alla metà di quello che paga uno Stato. Non esiste. Quel debito
    // non finanzia le fabbriche, finanzia un'attività di prestito.
    // Il ponte EV → equity sottrae allora un debito senza il suo attivo, il
    // WACC pesa il 70-80% su un costo del debito finto, e il DCF esplode:
    // Volkswagen usciva con un target price di 285 euro contro 74,66 di borsa.
    // Finché i due segmenti non sono separabili dai dati pubblici, nessuno dei
    // tre metodi regge, e la valutazione non si pubblica.
    const kdApparent = -f.grossFinExp[2] / ((f.stDebt[2] + f.ltDebt[2] + f.stDebt[1] + f.ltDebt[1]) / 2);
    const grossDebtNow = f.stDebt[2] + f.ltDebt[2];
    const mktCapNow = c.price * c.shares;
    if (isNum(kdApparent) && kdApparent < c.wacc.rf / 2 && grossDebtNow > mktCapNow && mktCapNow > 0) {
      const why = "debito lordo superiore alla capitalizzazione a un costo apparente del " + (kdApparent * 100).toFixed(1).replace(".", ",") +
                  "%: è la raccolta di una captive finance, non debito operativo — il ponte da EV a equity e il WACC non sono affidabili";
      out.mult = { ok: false, hard: true, reason: why };
      out.peer = { ok: false, hard: true, reason: why };
      out.dcf = { ok: false, hard: true, reason: why };
    }
    // esclusione outlier: target che devia >75% dalla mediana dei metodi validi
    const vals = [["mult", mult.target], ["peer", peer.target], ["dcf", dcf.fair]]
      .filter(([k, v]) => out[k].ok && isNum(v) && v > 0);
    if (vals.length >= 3) {
      const sorted = vals.map(([, v]) => v).sort((a, b) => a - b);
      const med = sorted[1];
      for (const [k, v] of vals) {
        if (Math.abs(v / med - 1) > 0.75) out[k] = { ok: false, unreliable: true, reason: "target fuori scala rispetto agli altri metodi (>±75% dalla mediana)" };
      }
    } else if (vals.length === 2 && isNum(dcf.fair) && dcf.fair > 0 && out.dcf.ok) {
      // Con due soli metodi non c'è una mediana su cui incrociare, e prima si
      // finiva per mediare valori distanti anche dieci volte fra loro (che non
      // è una valutazione, è una media di due numeri scollegati). Qui il DCF
      // fa da riferimento: è il metodo ASSOLUTO, mentre multipli e peer
      // dipendono da confronti che si rompono più facilmente (peer sbagliati,
      // multipli storici non più rappresentativi). Se il metodo relativo dista
      // più di tre volte dal DCF, a cedere è il relativo.
      for (const [k, v] of vals) {
        if (k === "dcf") continue;
        const r = v / dcf.fair;
        if (r > 3 || r < 1 / 3)
          out[k] = { ok: false, unreliable: true, reason: "incoerente con il DCF (" + (r > 1 ? xfmt(r) : xfmt(1 / r) + " sotto") + "): con due soli metodi non è mediabile" };
      }
    }
    // Salvaguardia: almeno un metodo dovrebbe restare — ma solo riabilitando
    // un'esclusione MORBIDA con un target valido. Prima si riabilitava il DCF
    // comunque, anche quando era stato escluso perché non calcolabile: bastava
    // un fair value negativo per ritrovarsi un "target price" sotto zero.
    // Una terza categoria, oltre a "hard" e "morbida": le esclusioni che non
    // dicono «questo metodo non si applica» ma «questo numero non è
    // attendibile» (valore terminale che diverge, target fuori scala rispetto
    // agli altri, metodo incoerente col DCF). Riabilitarle significava
    // ripubblicare esattamente la cifra che la regola precedente aveva appena
    // dichiarato priva di significato: Oracle usciva con un target price
    // costruito su due valori terminali distanti 3,8 volte l'uno dall'altro.
    // Quando resta solo quello, la valutazione non si pubblica.
    if (!out.mult.ok && !out.peer.ok && !out.dcf.ok) {
      const candidati = [["dcf", dcf.fair], ["mult", mult.target], ["peer", peer.target]];
      for (const [k, v] of candidati) {
        if (!out[k].hard && !out[k].unreliable && isNum(v) && v > 0) { out[k] = { ok: true, reason: "" }; break; }
      }
    }

    // Ultimo controllo di attendibilità: con meno di tre metodi non c'è modo di
    // incrociare i risultati, e se quel che resta vale più del triplo del prezzo
    // di borsa si tratta quasi sempre di una rottura del modello (bilanci con
    // finanziaria interna, stime fuori scala), non di un'occasione. Meglio
    // dichiarare la valutazione non attendibile che esporre un upside assurdo.
    const validi = [["mult", mult.target], ["peer", peer.target], ["dcf", dcf.fair]]
      .filter(([k, v]) => out[k].ok && isNum(v) && v > 0);
    if (validi.length > 0 && validi.length < 3 && c.price > 0) {
      const medio = validi.reduce((a, [, v]) => a + v, 0) / validi.length;
      // Il controllo era solo verso l'alto: un target dieci volte il prezzo
      // veniva bloccato, uno pari a un ventesimo passava. Ma un titolo che
      // varrebbe il 5% di quel che costa non è un'occasione al contrario: è
      // il modello che si è rotto, quasi sempre su bilanci in cui la PFN non
      // è debito operativo (banche, assicurazioni, captive finance).
      const fuoriScala = medio / c.price > 3 || medio / c.price < 1 / 3;
      if (fuoriScala) {
        const verso = medio / c.price > 3 ? "supera di oltre tre volte" : "vale meno di un terzo del";
        for (const [k] of validi)
          out[k] = { ok: false, hard: true, reason: "valutazione non attendibile: il target " + verso + " prezzo di mercato con meno di tre metodi a confronto" };
      }
    }
    return out;
  }

  function synthesis(c, mult, peer, dcf, matrix, liq, qual, relevance) {
    const P = c.price;
    // rilevanza: automatica (regole delle slide) + eventuale forzatura manuale
    const auto = autoRelevance(c, mult, peer, dcf);
    const manual = relevance || {};
    const targets = [
      { key: "mult", label: "Target price con metodo dei multipli storici", tp: mult.target },
      { key: "peer", label: "Target price con peer analysis", tp: peer.target },
      { key: "dcf",  label: "Fair value con metodo del DCF", tp: dcf.fair },
    ].map(t => {
      const hasManual = typeof manual[t.key] === "boolean";
      const relevant = hasManual ? manual[t.key] : auto[t.key].ok;
      return { ...t, up: t.tp / P - 1, relevant, mode: hasManual ? "manual" : "auto", reason: auto[t.key].reason };
    });
    const used = targets.filter(t => t.relevant && isNum(t.tp));
    const avgTarget = used.length ? avg(used.map(t => t.tp)) : NaN;
    const avgUp = avgTarget / P - 1;
    // Notch quantitativo: <-10%: -2 · -10/0: -1 · 0/+20%: 0 · +20/+35%: +1 · >+35%: +2
    let quantNotch;
    if (!isNum(avgUp)) quantNotch = 0;
    else if (avgUp < -0.10) quantNotch = -2;
    else if (avgUp < 0) quantNotch = -1;
    else if (avgUp <= 0.20) quantNotch = 0;
    else if (avgUp <= 0.35) quantNotch = 1;
    else quantNotch = 2;

    // il rating vive su scala 0–10: i notch non possono spingerlo oltre gli estremi
    const finalScore = Math.max(0, Math.min(10, matrix.score + (liq.notch + qual.notch + quantNotch) / 3));
    const finalLabel = numberToRating(finalScore);
    let giudizio, color;
    if (liq.avoid) { giudizio = "Evitare l'investimento (liquidità critica)"; color = "red"; }
    else if (finalScore >= 9) { giudizio = "Eccellente"; color = "green"; }
    else if (finalScore >= 8) { giudizio = "Molto buono"; color = "green"; }
    else if (finalScore >= 7) { giudizio = "Buono"; color = "green"; }
    else if (finalScore >= 6) { giudizio = "Discreto"; color = "blue"; }
    else if (finalScore >= 5) { giudizio = "Sufficiente"; color = "orange"; }
    else if (finalScore >= 4) { giudizio = "Debole"; color = "orange"; }
    else if (finalScore >= 2) { giudizio = "Rischioso"; color = "red"; }
    else giudizio = "Critico", color = "red";
    return {
      targets, avgTarget, avgUp, quantNotch,
      matrixScore: matrix.score, matrixCell: matrix.cell,
      liqNotch: liq.notch, qualNotch: qual.notch,
      finalScore, finalLabel, giudizio, color, avoid: liq.avoid,
    };
  }

  // ============================================================
  // overrides (facoltativi) = giudizi manuali dell'analista:
  // { business: {key:score}, qualitative: {idx:val},
  //   relevance: {mult, peer, dcf, mult5, mult3} }
  function computeAll(c, overrides) {
    const ov = overrides || {};
    const r = riclassifiche(c);
    const bp = businessProfile(c, ov.business);
    const fp = financialProfile(c, r);
    const matrix = ratingMatrix(bp, fp);
    const liq = liquidityAnalysis(c, r);
    const qual = qualitativeProfile(c, ov.qualitative);
    const rel = ov.relevance || {};
    const mult = historicalMultiples(c, r, rel.mult5, rel.mult3);
    const peer = peerAnalysis(c, r);
    const wacc = waccCalc(c, r);
    const dcf = dcfCalc(c, r, wacc);
    const synth = synthesis(c, mult, peer, dcf, matrix, liq, qual, ov.relevance);
    return { company: c, r, bp, fp, matrix, liq, qual, mult, peer, wacc, dcf, synth };
  }

  // Ricalcolo rapido del fair value DCF con parametri "what-if" (per gli slider
  // di sensitività): riusa i flussi già calcolati e cambia solo WACC, g, exit
  // multiple. Replica esattamente la logica di dcfCalc (Gordon + exit, media).
  function dcfWhatIf(D, p) {
    const d = D.dcf, sh = D.company.shares, P = D.company.price, Y = 10;
    const dcfValue = npv(p.wacc, d.fcff);
    const terminalFCFF = d.nopat[Y - 1] * (1 + p.g) * (1 - p.g / d.terminalROE);
    const fairGordon = ((terminalFCFF / (p.wacc - p.g)) / Math.pow(1 + p.wacc, 11) + dcfValue - d.bridge) / sh;
    const fairExit = ((d.ebitda[Y - 1] * p.exitM) / Math.pow(1 + p.wacc, 10) + dcfValue - d.bridge) / sh;
    const fair = (fairGordon + fairExit) / 2;
    return { fairGordon, fairExit, fair, upside: fair / P - 1 };
  }

  // Scenari bear / base / bull sul DCF.
  // Le griglie di sensitività mostrano il prezzo al variare di UN parametro
  // per volta; qui invece i parametri si muovono INSIEME, come succede nella
  // realtà: se il costo del capitale sale, di solito è perché le prospettive
  // peggiorano, quindi crescita perpetua e multiplo di uscita scendono con lui.
  // Ampiezze scelte per essere leggibili e dichiarate, non ottimizzate:
  //   WACC ±150pb · g ∓50pb · multiplo di uscita ∓2x
  const DCF_SCENARIOS = [
    { key: "bear", label: "Bear", dWacc: 0.015, dG: -0.005, dExit: -2 },
    { key: "base", label: "Base", dWacc: 0, dG: 0, dExit: 0 },
    { key: "bull", label: "Bull", dWacc: -0.015, dG: 0.005, dExit: 2 },
  ];
  function dcfScenarios(D) {
    const d = D.dcf, w = D.wacc.wacc;
    return DCF_SCENARIOS.map(s => {
      // la crescita perpetua deve restare sotto il WACC, altrimenti Gordon esplode
      const wacc = Math.max(0.02, w + s.dWacc);
      const g = Math.min(d.g + s.dG, wacc - 0.005);
      const exitM = Math.max(2, d.exitM + s.dExit);
      const r = dcfWhatIf(D, { wacc, g, exitM });
      return { ...s, wacc, g, exitM, ...r };
    });
  }

  return { computeAll, numberToRating, dcfWhatIf, dcfScenarios };
})();
