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
    const deltaPfn = idx.map(i => fcf[i] + f.dividends[i]);                         // Variazione PFN

    const mktCap = c.priceHist.map((p, i) => p * c.sharesHist[i]);                  // solo anni consuntivi
    const eps = idx.map(i => f.netIncome[i] / (i < 3 ? c.sharesHist[i] : c.shares));

    const grow = arr => idx.map(i => i === 0 ? NaN : arr[i] / arr[i - 1] - 1);

    return {
      years: allYears, pfn, grossDebt, cin, cfo, fcf, deltaPfn, mktCap, eps,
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

  // ============================================================
  // 2. PROFILO DI BUSINESS — media ribilanciata = media × 6/7
  //    ov = eventuali giudizi manuali dell'analista { key: score }
  // ============================================================
  function businessProfile(c, ov) {
    const scores = BUSINESS_CRITERIA.map(cr => {
      const manual = ov && isNum(ov[cr.key]);
      return { ...cr, score: manual ? ov[cr.key] : c.business[cr.key], manual };
    });
    const media = avg(scores.map(s => s.score)) * 6 / 7;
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

    // 1. Dimensione dei Ricavi (EUR/USD mln): <100mln→0 · >20mld→6
    const size = avg(H(c.fin.revenues));
    m.push({ label: "Dimensione dei Ricavi", value: size, fmt: "mln",
      score: scoreInterp(size, [[100, 0], [250, 1], [500, 2], [1500, 3], [5000, 4], [10000, 5], [20000, 6]]) });

    // 2. Ebitda margin (media 3 anni): negativo→0 · >60%→6
    const em = avg(H(r.ebitdaMargin));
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
    const fcfLev = avg(H(r.fcf)) / avg(H(r.pfn));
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
    const fcf12m = r.fcf[3] * 1.25;   // FCF atteso nei prossimi 12-18 mesi (~15 mesi)
    const fonti = [
      { label: "Cassa a bilancio", v: f.cash[2] + f.stInv[2] },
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
    else { giudizio = "Critica"; notch = -2; avoid = true; }
    return { fonti, impieghi, totFonti, totImpieghi, index, giudizio, notch, avoid };
  }

  // ============================================================
  // 6. PROFILO DI MKT QUALITATIVO — score = Σ risposte / 3
  // ============================================================
  function qualitativeProfile(c, ov) {
    const items = QUALITATIVE_QUESTIONS.map((q, i) => {
      const manual = ov && isNum(ov[i]);
      return { ...q, value: manual ? ov[i] : c.qualitative[i], manual, idx: i };
    });
    const total = sum(items.map(it => it.value));
    return { items, total, notch: total / 3 };
  }

  // ============================================================
  // 7. MULTIPLI STORICI — foglio "Profilo di mkt (multipli stor.)"
  //    NTM → metriche anno +3 (col G) · LTM → metriche anno +2 (col F)
  // ============================================================
  function historicalMultiples(c, r) {
    const f = c.fin, sh = c.shares, P = c.price;
    const iL = 4, iN = 5;                       // indici: anno+2 (LTM), anno+3 (NTM)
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
    const rows = defs.map(d => {
      const m5 = c.mult5[d.key], m3 = c.mult3[d.key];
      const tp5 = m5 ? d.tp(m5) : NaN, tp3 = m3 ? d.tp(m3) : NaN;
      return { label: d.label, m5, m3, tp5, tp3, up5: tp5 / P - 1, up3: tp3 / P - 1 };
    });
    const tp5avg = avg(rows.map(x => x.tp5).filter(isNum));
    const tp3avg = avg(rows.map(x => x.tp3).filter(isNum));
    const target = avg([tp5avg, tp3avg]);
    return { rows, tp5avg, tp3avg, up5: tp5avg / P - 1, up3: tp3avg / P - 1, target, upside: target / P - 1 };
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
      const xs = c.peers.map(p => p[xKey]);
      const ys = c.peers.map(p => p[yKey]);
      // regressione valida solo con ≥2 peer con x distinti; altrimenti si
      // usa la media dei multipli dei peer (o il multiplo storico della società)
      if (xs.length < 2 || new Set(xs).size < 2) {
        const m = ys.length ? avg(ys) : fallbackMult;
        return { slope: 0, intercept: m, targetMult: m, cagr, clamped: false };
      }
      const { slope, intercept } = slopeIntercept(ys, xs);
      const raw = slope * cagr + intercept;
      // La retta vale DENTRO la nuvola dei peer, non fuori: se la crescita
      // attesa della società cade oltre l'intervallo osservato, prolungare la
      // retta produce multipli negativi o assurdi (e con essi target price da
      // pochi centesimi o multipli del prezzo). Si riporta quindi il multiplo
      // dentro il minimo e il massimo effettivamente osservati fra i peer:
      // è l'estrapolazione, non la regressione, il punto debole del metodo.
      const lo = Math.min(...ys), hi = Math.max(...ys);
      const targetMult = Math.min(Math.max(raw, lo), hi);
      return { slope, intercept, targetMult, rawMult: raw, cagr, clamped: targetMult !== raw, lo, hi };
    };
    const regRev    = mkReg("revCagr", "evRev", coCagr.rev, c.mult5.ltmEvRev);
    const regEbitda = mkReg("ebitdaCagr", "evEbitda", coCagr.ebitda, c.mult5.ltmEvEbitda);
    const regPe     = mkReg("epsCagr", "pe", coCagr.eps, c.mult5.ltmPe);

    // EV-based: EV = multiplo target × metrica anno+3; Equity = EV − PFN
    const pfnRef = r.pfn[5];
    const tpRev    = (regRev.targetMult    * f.revenues[5] - pfnRef) / sh;
    const tpEbitda = (regEbitda.targetMult * f.ebitda[5]   - pfnRef) / sh;
    const tpPe     = regPe.targetMult * (f.netIncome[5] / sh);
    const target = avg([tpRev, tpEbitda, tpPe].filter(isNum));
    return {
      coCagr, regRev, regEbitda, regPe,
      tpRev, tpEbitda, tpPe, pfnRef,
      evRev: regRev.targetMult * f.revenues[5],
      evEbitda: regEbitda.targetMult * f.ebitda[5],
      target, upside: target / P - 1,
    };
  }

  // ============================================================
  // 9. WACC — foglio "Profilo di mkt (Calcolo WACC)"
  // ============================================================
  function waccCalc(c, r) {
    const w = c.wacc, f = c.fin;
    // tax rate prospettico: media 3 anni di stima (o override "ragionevole")
    const impliedTax = avg([3, 4, 5].map(i => {
      const ebt = f.ebit[i] + f.grossFinExp[i];
      return 1 - f.netIncome[i] / ebt;
    }));
    const tax = w.taxOverride != null ? w.taxOverride : impliedTax;
    // Beta: unlever di settore → relever società → aggiustamento di Blume
    const unleveredBeta = w.sectorBeta / (1 + (1 - w.sectorTax) * w.sectorDE);
    const grossDebtNow = f.stDebt[2] + f.ltDebt[2];
    const mktCapNow = c.price * c.shares;
    const de = grossDebtNow / mktCapNow;
    const releveredBeta = unleveredBeta * (1 + (1 - tax) * de);
    const blumeBeta = releveredBeta * (2 / 3) + 1 * (1 / 3);
    // ke (CAPM) = (ERP + CRP) × β + rf + extra
    const ke = (w.erp + w.crp) * blumeBeta + w.rf + w.extra;
    // kd = oneri finanziari lordi / debiti lordi medi
    const avgDebt = (grossDebtNow + f.stDebt[1] + f.ltDebt[1]) / 2;
    const kd = -f.grossFinExp[2] / avgDebt;
    // pesi su debito lordo e market cap
    const dW = grossDebtNow / (grossDebtNow + mktCapNow);
    const eW = 1 - dW;
    const wacc = eW * ke + dW * kd * (1 - tax);
    return { impliedTax, tax, unleveredBeta, releveredBeta, blumeBeta, ke, kd, de, dW, eW, wacc, grossDebtNow, mktCapNow };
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
    // ΔCCN e Capex
    const prevRev = [f.revenues[2], ...rev.slice(0, Y - 1)];
    const dWC = rev.map((v, i) => d.ccnPct * (prevRev[i] - v));     // = CCN% × (rev t-1 − rev t)
    const capex = rev.map(v => -d.capexPct * v);
    // FCFF = NOPAT + D&A − ΔCCN − Capex
    const fcff = nopat.map((n, i) => n + da[i] + dWC[i] + capex[i]);
    // Patrimonio netto prospettico (per Terminal ROE)
    const eq = [f.equity[2]];
    for (let i = 0; i < Y; i++) eq.push(eq[i] + netIncome[i] - (i > 0 ? d.payout * netIncome[i - 1] : d.payout * f.netIncome[2]));
    const equityPath = eq.slice(1);

    const dcfValue = npv(wacc, fcff);           // NPV dei 10 flussi

    // --- Terminal Value con formula di Gordon ---
    const g = d.g;
    const nopatTV = nopat[Y - 1] * (1 + g);
    const terminalROE = netIncome[Y - 1] / equityPath[Y - 1];
    // Tasso di reinvestimento = g / ROE terminale: quanto dell'utile va
    // rimesso nell'azienda per sostenere la crescita perpetua. La formula
    // esplode quando il ROE terminale è piccolo o negativo — con ROE 1% e
    // g 2% chiederebbe di reinvestire il 200% dell'utile, azzerando o
    // rendendo negativo il flusso terminale. Si tiene entro [0, 75%]:
    // oltre, l'ipotesi di crescita perpetua non sta in piedi comunque.
    const reinvRaw = g / terminalROE;
    const reinvestment = isNum(reinvRaw) ? Math.min(Math.max(reinvRaw, 0), 0.75) : 0.75;
    const terminalFCFF = nopatTV * (1 - reinvestment);
    const tvGordon = terminalFCFF / (wacc - g);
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
    let exitM = coMult && secMult ? (coMult + secMult) / 2 : (coMult || secMult || d.exitMultiple);
    exitM = Math.min(Math.max(exitM, 3), 35);
    const pvTvExit = (ebitda[Y - 1] * exitM) / Math.pow(1 + wacc, 10);
    const evExit = pvTvExit + dcfValue;
    const eqExit = evExit - bridge;
    const fairExit = eqExit / c.shares;

    const fair = avg([fairGordon, fairExit]);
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
    const peNowF = f.netIncome[3] > 0 ? c.price / (f.netIncome[3] / c.shares) : NaN;    // NTM P/E corrente
    const evEbNowF = f.ebitda[3] > 0 && evNow > 0 ? evNow / f.ebitda[3] : NaN;          // NTM EV/Ebitda corrente
    const histPe = avg([c.mult5 && c.mult5.ntmPe, c.mult3 && c.mult3.ntmPe].filter(isNum));
    const histEv = avg([c.mult5 && c.mult5.ntmEvEbitda, c.mult3 && c.mult3.ntmEvEbitda].filter(isNum));
    const ratios = [];
    if (isNum(peNowF) && peNowF > 0 && isNum(histPe) && histPe > 0) ratios.push({ label: "NTM P/E", now: peNowF, hist: histPe });
    if (isNum(evEbNowF) && evEbNowF > 0 && isNum(histEv) && histEv > 0) ratios.push({ label: "NTM EV/Ebitda", now: evEbNowF, hist: histEv });
    const worst = ratios.filter(x => x.now / x.hist < 0.5).sort((a, b) => a.now / a.hist - b.now / b.hist)[0];
    if (out.mult.ok && worst)
      out.mult = { ok: false, reason: "de-rating strutturale: " + worst.label + " corrente " + xfmt(worst.now) + " vs media storica " + xfmt(worst.hist) + " — mean reversion fuorviante" };
    if ((c.peers || []).length < 3) out.peer = { ok: false, reason: "comparabili insufficienti (" + (c.peers || []).length + " peer)" };
    const peerMult = peer && peer.regEbitda && peer.regEbitda.targetMult;
    if (out.peer.ok && isNum(evEbNowF) && evEbNowF > 0 && isNum(peerMult) && peerMult > 0 && evEbNowF / peerMult < 0.5)
      out.peer = { ok: false, reason: "de-rating specifico: EV/Ebitda corrente " + xfmt(evEbNowF) + " vs " + xfmt(peerMult) + " implicito dalla retta dei peer — confronto fuorviante" };
    // un target nullo o negativo (es. PFN che supera l'EV implicito) non è un prezzo:
    // va escluso come "non calcolabile", non mediato con gli altri metodi
    if (out.mult.ok && (!isNum(mult.target) || mult.target <= 0))
      out.mult = { ok: false, hard: true, reason: "target non calcolabile (valore implicito negativo)" };
    if (out.peer.ok && (!isNum(peer.target) || peer.target <= 0))
      out.peer = { ok: false, hard: true, reason: "target non calcolabile (la PFN supera l'EV implicito dai peer)" };
    if (!isNum(dcf.fair) || dcf.fair <= 0) out.dcf = { ok: false, hard: true, reason: "DCF non calcolabile con le ipotesi correnti" };
    else if (isNum(dcf.terminalSpread) && dcf.terminalSpread > 3)
      out.dcf = { ok: false, reason: "le due stime del valore terminale divergono di " + xfmt(dcf.terminalSpread) + ": la loro media non è significativa" };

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
    // esclusione outlier: target che devia >75% dalla mediana dei metodi validi
    const vals = [["mult", mult.target], ["peer", peer.target], ["dcf", dcf.fair]]
      .filter(([k, v]) => out[k].ok && isNum(v) && v > 0);
    if (vals.length >= 3) {
      const sorted = vals.map(([, v]) => v).sort((a, b) => a - b);
      const med = sorted[1];
      for (const [k, v] of vals) {
        if (Math.abs(v / med - 1) > 0.75) out[k] = { ok: false, reason: "target fuori scala rispetto agli altri metodi (>±75% dalla mediana)" };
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
          out[k] = { ok: false, reason: "incoerente con il DCF (" + (r > 1 ? xfmt(r) : xfmt(1 / r) + " sotto") + "): con due soli metodi non è mediabile" };
      }
    }
    // Salvaguardia: almeno un metodo dovrebbe restare — ma solo riabilitando
    // un'esclusione MORBIDA con un target valido. Prima si riabilitava il DCF
    // comunque, anche quando era stato escluso perché non calcolabile: bastava
    // un fair value negativo per ritrovarsi un "target price" sotto zero.
    if (!out.mult.ok && !out.peer.ok && !out.dcf.ok) {
      const candidati = [["dcf", dcf.fair], ["mult", mult.target], ["peer", peer.target]];
      for (const [k, v] of candidati) {
        if (!out[k].hard && isNum(v) && v > 0) { out[k] = { ok: true, reason: "" }; break; }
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
  // { business: {key:score}, qualitative: {idx:val}, relevance: {mult,peer,dcf} }
  function computeAll(c, overrides) {
    const ov = overrides || {};
    const r = riclassifiche(c);
    const bp = businessProfile(c, ov.business);
    const fp = financialProfile(c, r);
    const matrix = ratingMatrix(bp, fp);
    const liq = liquidityAnalysis(c, r);
    const qual = qualitativeProfile(c, ov.qualitative);
    const mult = historicalMultiples(c, r);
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
