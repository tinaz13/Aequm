/* ============================================================
   Aequm — Piano operativo (swing lungo / quasi investimento)
   ------------------------------------------------------------
   Aequm dice se un titolo è caro o a sconto. Non dice A QUANTO
   entrare, a quanto uscire e quanto comprarne. Questo modulo
   trasforma la valutazione in un piano eseguibile: zona di
   acquisto, tranche, stop di invalidazione, target scalari,
   dimensione della posizione e orizzonte.

   NON È UN CONSIGLIO DI INVESTIMENTO: è un motore di regole
   deterministico. Ogni livello è la conseguenza aritmetica dei
   parametri dichiarati in DEFAULTS e delle regole scritte qui
   sotto. Cambiando i parametri cambiano i livelli, e nient'altro
   entra nel calcolo.

   LE CINQUE SCELTE DI METODO, dichiarate perché cambiano i numeri
   (chi le vuole diverse cambia i parametri, non il codice):

   1) L'ANCORA È IL VALORE, IL TECNICO È SOLO IL MOMENTO.
      La zona di acquisto nasce dal fair value del modello meno un
      margine di sicurezza; le medie e i supporti servono unicamente
      a scegliere QUANDO entrare dentro quella zona, mai a decidere
      SE un titolo vale. L'orizzonte è 6-18 mesi: su quella scala i
      fondamentali hanno tempo di riprezzarsi, il grafico no.

   2) IL MARGINE DI SICUREZZA NON È FISSO.
      Un titolo che oscilla del 3% a settimana e uno che ne fa il 9%
      non meritano lo stesso sconto: il secondo tornerà comunque più
      in basso. Il margine si allarga con la volatilità, con un
      macro ostile e con un rating basso, e si stringe sulla qualità.

   3) SI COMPRA IN TRANCHE, NON IN UNA VOLTA.
      Nessun modello di valutazione indovina il minimo. Tre ingressi
      scaglionati dentro la zona rendono il prezzo medio di carico
      una MEDIA invece che una scommessa su un singolo giorno.

   4) LO STOP È L'INVALIDAZIONE DELLA TESI, NON UN LIVELLO STRETTO.
      Su un orizzonte annuale uno stop a due ATR dal prezzo verrebbe
      colpito dal rumore. Qui lo stop sta sotto la struttura di
      prezzo (minimo a 20 settimane) e viene affiancato da tre
      invalidazioni fondamentali: rating che scende, liquidità
      critica, target che sparisce. Escono di scena quelle, non il
      grafico.

   5) LA CONFERMA DI TREND È UN FRENO, NON UN SEGNALE.
      Il rischio numero uno dell'analisi fondamentale pura è
      accumulare a metà di un crollo. Se il prezzo è dentro la zona
      ma sta ancora scendendo, il piano NON dice di comprare: dice
      quale livello aspettare perché la discesa risulti finita.

   Dipende da: js/engine.js (valutazione), js/track.js (orizzonte
   misurato), window.TQ_PRICES (storico settimanale, build/prices.py),
   window.TQ_MACRO (regime).
   ============================================================ */

(function (root) {
  "use strict";

  const isNum = v => typeof v === "number" && isFinite(v);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

  // ------------------------------------------------------------
  // Parametri. Sono TUTTI i numeri arbitrari del modulo: se un
  // livello non piace, si cambia qui, non nelle formule.
  // ------------------------------------------------------------
  const DEFAULTS = {
    capital: 50000,        // capitale di riferimento per il sizing
    capitalCcy: "EUR",     // valuta del capitale: i prezzi restano in valuta di bilancio
    riskPct: 0.01,         // quota di capitale a rischio per singola posizione
    maxWeight: 0.10,       // peso massimo di una posizione sul capitale
    minRating: 6.5,        // sotto questo rating non si apre nulla
    minUpside: 0.15,       // upside minimo sul fair value per aprire
    minRR: 2.0,            // rapporto rendimento/rischio minimo
    exitRating: 5.5,       // rating sotto il quale una posizione aperta si chiude
    mosBase: 0.15,         // margine di sicurezza di partenza
    mosMin: 0.05,
    mosMax: 0.40,
    maxStopDist: 0.35,     // oltre questa distanza lo stop non è più uno stop
    trim1: 0.5,            // quota alleggerita al primo target
    tranches: [0.40, 0.30, 0.30],
    horizonMonths: 12,     // orizzonte predefinito finché il track record non ne misura uno
  };

  // ============================================================
  // 1. POSTURA MACRO
  // Estratta qui (e non lasciata nella UI) perché il piano la usa
  // per due cose concrete: allargare il margine di sicurezza e
  // ridurre la dimensione delle posizioni. Il testo del riquadro
  // "La lettura di oggi" nella vista Macro usa questa stessa
  // funzione: la postura del sito è una sola.
  // ============================================================
  const STANCES = [
    { it: "Favorevole alle azioni", en: "Favorable for equities", color: "green",
      buyIt: "Sì, il contesto macro è di supporto.", buyEn: "Yes, the macro backdrop is supportive.",
      mIt: "Puoi fidarti dei multipli storici e delle stime degli analisti nel modello. Concentrati sull'upside e sui rating alti: è la fase in cui conviene essere esposti.",
      mEn: "You can trust historical multiples and analyst estimates in the model. Focus on upside and high ratings: this is the phase to be exposed.",
      size: 1.00, mos: -0.02 },
    { it: "Costruttivo ma selettivo", en: "Constructive but selective", color: "blue",
      buyIt: "Sì, ma con selettività.", buyEn: "Yes, but be selective.",
      mIt: "Il contesto regge, non è generoso. Preferisci rating alti con upside solido e bada alla qualità (profilo finanziario e liquidità); evita le storie tirate solo dai multipli.",
      mEn: "The backdrop holds but isn't generous. Prefer high ratings with solid upside and mind quality (financial profile and liquidity); avoid stories driven only by multiples.",
      size: 0.85, mos: 0.00 },
    { it: "Cauto", en: "Cautious", color: "orange",
      buyIt: "Con prudenza, meglio alzare l'asticella.", buyEn: "With caution, raise the bar.",
      mIt: "Vento contrario. Nel modello dai più peso al DCF che ai multipli storici (che qui sopravvalutano), privilegia leva bassa e liquidità ampia, e diffida dei target costruiti su stime che potrebbero essere riviste al ribasso.",
      mEn: "Headwinds. In the model weigh the DCF more than historical multiples (which overstate here), favor low leverage and ample liquidity, and distrust targets built on estimates that may be cut.",
      size: 0.65, mos: 0.04 },
    { it: "Difensivo", en: "Defensive", color: "red",
      buyIt: "Meglio di no, o solo su qualità difensiva.", buyEn: "Better not, or only defensive quality.",
      mIt: "Priorità alla difesa. L'analisi di liquidità (fonti/impieghi) diventa il primo filtro; in contrazione le stime scendono e i target invecchiano male. Cassa e bilanci solidi contano più dell'upside.",
      mEn: "Defense first. The liquidity analysis (sources/uses) becomes the top filter; in a contraction estimates fall and targets age badly. Cash and solid balance sheets matter more than upside.",
      size: 0.40, mos: 0.08 },
  ];

  function stance(M) {
    if (!M) return { score: 0, level: 1, drivers: [], stance: STANCES[1], missing: true };
    const sig = k => (M.signals || []).find(s => s.key === k);
    const state = k => { const s = sig(k); return s ? s.state : null; };
    const indVal = lab => {
      const i = (M.indicators || []).find(x => x.label === lab);
      return i ? parseFloat(String(i.value).replace(",", ".").replace(/[^0-9.\-]/g, "")) : null;
    };
    const assetChg = lab => { const a = (M.assets || []).find(x => x.label === lab); return a ? a.chg : null; };

    let score = 0;
    const drivers = [];
    const add = (pts, it, en) => { score += pts; if (pts !== 0) drivers.push({ pts, it, en }); };

    const pf = [2, -1, -3, 2][M.phaseIdx] || 0;
    add(pf,
      ["siamo in espansione: il ciclo sostiene gli utili", "il ciclo è al picco: la parte facile della corsa è alle spalle", "siamo in contrazione: utili e stime sono sotto pressione", "siamo in ripresa: storicamente la fase con i rendimenti migliori"][M.phaseIdx] || "",
      ["we're in expansion: the cycle supports earnings", "the cycle is at its peak: the easy part is behind us", "we're in contraction: earnings and estimates are under pressure", "we're in recovery: historically the best-returning phase"][M.phaseIdx] || "");

    if (M.regime) {
      const rg = [2, 0, -2, 1][M.regime.quad];
      add(rg,
        ["regime Goldilocks: crescita senza pressioni sui prezzi, l'ideale per le azioni", "regime di surriscaldamento: c'è crescita, ma l'inflazione costringe la Fed alla stretta", "regime di stagflazione: crescita debole e inflazione alta, il contesto più ostile", "regime di raffreddamento: crescita e inflazione scendono, si apre spazio ai tagli"][M.regime.quad],
        ["Goldilocks regime: growth without price pressure, ideal for equities", "overheating regime: there is growth, but inflation forces the Fed to tighten", "stagflation regime: weak growth and high inflation, the most hostile backdrop", "cooling regime: growth and inflation falling, room for rate cuts opens up"][M.regime.quad]);
    }
    const hy = state("hy");
    if (hy) add(hy === "ok" ? 1 : hy === "warn" ? 0 : -2,
      hy === "ok" ? "il credito è tranquillo: nessuno stress nel mercato obbligazionario" : hy === "warn" ? "gli spread di credito si allargano: da tenere d'occhio" : "gli spread di credito segnalano stress",
      hy === "ok" ? "credit is calm: no stress in the bond market" : hy === "warn" ? "credit spreads are widening: worth watching" : "credit spreads signal stress");
    const rec = state("recession");
    if (rec) add(rec === "ok" ? 1 : rec === "warn" ? -1 : -2,
      rec === "ok" ? "la probabilità di recessione è bassa" : "la probabilità di recessione sta salendo",
      rec === "ok" ? "recession probability is low" : "recession probability is rising");
    const cv = state("curve");
    if (cv) add(cv === "ok" ? 1 : -2,
      cv === "ok" ? "la curva dei tassi è positiva" : "la curva è invertita, campanello classico di rallentamento",
      cv === "ok" ? "the yield curve is positive" : "the curve is inverted, a classic slowdown warning");
    if (M.curve && M.curve.verdict === "in appiattimento") add(-1,
      "la curva si sta appiattendo: il mercato inizia a prezzare un rallentamento",
      "the curve is flattening: the market is starting to price a slowdown");
    if (state("cpi") === "bad") add(-1, "l'inflazione è alta e tiene la Fed sotto pressione", "inflation is high and keeps the Fed under pressure");
    const sh = state("sahm");
    if (sh === "bad") add(-3, "la regola di Sahm è scattata: recessione probabilmente già in corso", "the Sahm rule has triggered: a recession is likely already underway");
    else if (sh === "warn") add(-1, "la disoccupazione ha iniziato a salire", "unemployment has started to rise");
    const vix = indVal("VIX");
    if (vix != null) {
      if (vix < 15) add(1, "volatilità bassa: mercato calmo", "low volatility: calm market");
      else if (vix > 22) add(-1, "volatilità elevata: mercato nervoso", "elevated volatility: nervous market");
    }
    const sp = assetChg("Azioni · S&P 500");
    if (sp != null) {
      if (sp > 3) add(1, "le azioni sono in trend positivo negli ultimi 6 mesi", "equities are in a positive trend over the last 6 months");
      else if (sp < -5) add(-1, "le azioni sono in calo negli ultimi 6 mesi", "equities have fallen over the last 6 months");
    }

    const level = score >= 4 ? 0 : score >= 1 ? 1 : score >= -3 ? 2 : 3;
    return { score, level, drivers, stance: STANCES[level] };
  }

  // ============================================================
  // 2. LETTURA DELLO STORICO
  // ============================================================

  // Le date settimanali sono uguali per quasi tutti i titoli, quindi
  // prices.json le tiene una volta sola in `cals` e ogni società ne
  // referenzia l'indice: qui si ricompone la serie completa.
  function series(P, ticker) {
    if (!P || !P.prices) return null;
    const r = P.prices[ticker];
    if (!r || !Array.isArray(r.c) || r.c.length < 30) return null;
    const cal = (P.cals || [])[r.ci] || [];
    return { d: cal, c: r.c, h: r.h || r.c, l: r.l || r.c, ccy: r.ccy };
  }

  function benchSeries(P, area) {
    if (!P || !P.bench) return null;
    const b = P.bench[area] || P.bench.US;
    if (!b) return null;
    return { d: (P.cals || [])[b.ci] || [], c: b.c, symbol: b.symbol };
  }

  const last = a => (a && a.length ? a[a.length - 1] : NaN);
  const tail = (a, n) => a.slice(Math.max(0, a.length - n));
  const sma = (a, n) => (a.length >= n ? mean(tail(a, n)) : NaN);

  // ATR settimanale alla Wilder. Serve a misurare quanto un titolo si
  // muove NORMALMENTE: è l'unità con cui si dimensionano la larghezza
  // della zona e la distanza dello stop. Senza, si userebbe la stessa
  // percentuale per una utility e per una società di semiconduttori.
  function atr(s, n) {
    const N = s.c.length;
    if (N < n + 1) return NaN;
    const tr = [];
    for (let i = N - n; i < N; i++) {
      const pc = s.c[i - 1];
      tr.push(Math.max(s.h[i] - s.l[i], Math.abs(s.h[i] - pc), Math.abs(pc - s.l[i])));
    }
    return mean(tr);
  }

  // Fotografia tecnica: SOLO grandezze che servono al piano.
  // 40 settimane ≈ la media a 200 giorni, 52 ≈ un anno, 20 ≈ il
  // semestre entro cui si forma un supporto riconoscibile.
  function tech(s, bench) {
    if (!s) return null;
    const c = s.c, N = c.length;
    const px = last(c);
    const ma40 = sma(c, 40), ma10 = sma(c, 10);
    const ma40prev = N >= 53 ? mean(c.slice(N - 53, N - 13)) : NaN;   // la 40s di 13 settimane fa
    const hi52 = N >= 52 ? Math.max(...tail(s.h, 52)) : Math.max(...s.h);
    const lo52 = N >= 52 ? Math.min(...tail(s.l, 52)) : Math.min(...s.l);
    const low20 = Math.min(...tail(s.l, Math.min(20, N)));
    const high4 = Math.max(...tail(s.h, Math.min(4, N)));
    const low8 = Math.min(...tail(s.l, Math.min(8, N)));
    const a = atr(s, 14);

    const mom6 = N >= 27 ? px / c[N - 27] - 1 : NaN;
    const mom12 = N >= 53 ? px / c[N - 53] - 1 : NaN;
    let rs = NaN;
    if (bench && bench.c && bench.c.length >= 27) {
      const bpx = last(bench.c), b6 = bench.c[bench.c.length - 27];
      if (isNum(mom6) && bpx && b6) rs = mom6 - (bpx / b6 - 1);
    }

    // Tre stati, non due: fra "sale" e "scende" c'è la fase in cui un
    // titolo ha smesso di fare nuovi minimi ma non ha ancora recuperato
    // la media. È lì che i titoli a sconto passano più tempo, ed
    // escluderla vorrebbe dire non comprare mai davvero a buon mercato.
    // La discriminante fra "sta ancora scendendo" e "ha smesso" è la media a
    // 10 settimane: finché il prezzo le sta sotto, ogni rimbalzo è stato
    // rivenduto e la discesa è in corso. Averla dimenticata classificava come
    // "in ripresa" titoli a −59% dal massimo, sotto una media a 40 settimane
    // in discesa — cioè esattamente i casi in cui il freno deve scattare.
    const slopeUp = isNum(ma40) && isNum(ma40prev) ? ma40 >= ma40prev : true;
    const newLow = px <= lo52 * 1.02;
    const below40 = isNum(ma40) && px < ma40;
    let trend;
    if (isNum(ma40) && px >= ma40 && slopeUp) trend = "up";
    else if (newLow || (below40 && !slopeUp && isNum(ma10) && px < ma10)) trend = "down";
    else trend = "repair";

    return {
      px, ma40, ma10, hi52, lo52, low20, low8, high4, atr: a,
      atrPct: isNum(a) && px ? a / px : NaN,
      dd: hi52 ? px / hi52 - 1 : NaN,
      fromLow: lo52 ? px / lo52 - 1 : NaN,
      mom6, mom12, rs, trend, slopeUp, weeks: N,
      firstDate: s.d[0] || null, lastDate: s.d[N - 1] || null,
    };
  }

  // ============================================================
  // 3. ORIZZONTE
  // Non si sceglie a tavolino: si prende quello a cui il track record
  // dimostra che il segnale funziona. Finché lo storico è troppo corto
  // per misurarlo si usa il valore predefinito e lo si DICHIARA — un
  // orizzonte inventato spacciato per misurato sarebbe la bugia più
  // costosa di tutto il modulo.
  // ============================================================
  function horizon(analysis, prefs) {
    const p = prefs || DEFAULTS;
    const fallback = {
      key: p.horizonMonths + "m", months: p.horizonMonths, days: Math.round(p.horizonMonths * 30.44),
      measured: false,
      it: "orizzonte predefinito: il track record non è ancora abbastanza lungo per misurarlo",
      en: "default horizon: the track record isn't long enough to measure it yet",
    };
    if (!analysis || !Array.isArray(analysis.horizons)) return fallback;
    // Si guardano solo 6 e 12 mesi: sotto i sei mesi si esce dall'orizzonte
    // dichiarato di questo piano, e un IC alto a un mese non autorizza a
    // trasformarlo in una strategia diversa da quella scelta.
    const cand = analysis.horizons.filter(h =>
      h.available && (h.key === "6m" || h.key === "12m") &&
      h.icRating && isNum(h.icRating.mean) && h.icRating.mean > 0 && Math.abs(h.icRating.t) >= 1);
    if (!cand.length) {
      const un = (analysis.horizons.find(h => h.key === p.horizonMonths + "m") || {}).unlocksOn;
      return { ...fallback, unlocksOn: un || null };
    }
    const best = cand.sort((a, b) => b.icRating.mean - a.icRating.mean)[0];
    const months = best.key === "6m" ? 6 : 12;
    return {
      key: best.key, months, days: best.days, measured: true, ic: best.icRating.mean, t: best.icRating.t,
      it: `orizzonte misurato sul track record: a ${months} mesi il rating ha l'IC più alto (${best.icRating.mean.toFixed(3)}, t ${best.icRating.t.toFixed(1)})`,
      en: `horizon measured on the track record: at ${months} months the rating has the highest IC (${best.icRating.mean.toFixed(3)}, t ${best.icRating.t.toFixed(1)})`,
    };
  }

  // ============================================================
  // 4. IL PIANO
  // ============================================================

  // Margine di sicurezza: quanto sotto il fair value si comincia a comprare.
  // Ogni componente è esplicitata così il numero finale è ricostruibile a
  // mano invece di uscire da una scatola nera.
  function marginOfSafety(rating, atrPct, st, prefs) {
    const parts = [];
    let mos = prefs.mosBase;
    parts.push({ it: "base", en: "base", v: prefs.mosBase });

    // volatilità: riferimento 4% settimanale, il valore tipico di una large cap
    if (isNum(atrPct)) {
      const v = clamp((atrPct - 0.04) * 2, -0.03, 0.10);
      if (Math.abs(v) > 0.001) parts.push({
        it: `volatilità settimanale ${(atrPct * 100).toFixed(1)}%`,
        en: `weekly volatility ${(atrPct * 100).toFixed(1)}%`, v });
      mos += v;
    }
    // qualità: su un'azienda eccellente si accetta di pagare di più
    const q = rating >= 9 ? -0.03 : rating >= 8 ? -0.015 : rating >= 7 ? 0 : rating >= 6 ? 0.03 : 0.06;
    if (q !== 0) parts.push({ it: `rating ${rating.toFixed(1)}`, en: `rating ${rating.toFixed(1)}`, v: q });
    mos += q;
    // macro: in un contesto ostile lo stesso titolo va comprato più in basso
    if (st && st.stance.mos !== 0) {
      parts.push({ it: `macro ${st.stance.it.toLowerCase()}`, en: `macro ${st.stance.en.toLowerCase()}`, v: st.stance.mos });
      mos += st.stance.mos;
    }
    return { mos: clamp(mos, prefs.mosMin, prefs.mosMax), parts };
  }

  /**
   * build({D, scenarios, tech, stance, horizon, prefs, position})
   *   D          risultato di Engine.computeAll
   *   scenarios  risultato di Engine.dcfScenarios (facoltativo)
   *   tech       risultato di Plan.tech (facoltativo: senza, niente conferme)
   *   position   {shares, avg, date, tranches:[n], trimmed:bool} se aperta
   */
  function build(input) {
    const prefs = Object.assign({}, DEFAULTS, input.prefs || {});
    const D = input.D, S = input.synth || (D && D.synth);
    const T = input.tech, st = input.stance, pos = input.position || null;
    const c = D.company;
    const P = c.price;
    const H = input.horizon || horizon(null, prefs);

    const out = {
      // `ticker` è il simbolo da mostrare, `key` la chiave dell'universo: per i
      // titoli con suffisso di borsa (NOVO-B.CO) i due non coincidono, e usare
      // il primo per cercare la società la fa risultare inesistente.
      ticker: c.ticker, key: input.key || c._key || c.ticker,
      name: c.name, currency: c.currency, sector: c.sector,
      price: P, rating: S.finalScore, fair: S.avgTarget, upside: S.avgUp,
      horizon: H, tech: T || null, prefs,
      macroLevel: st ? st.level : null,
      blocks: [], invalidation: [], notes: [],
    };

    // ---- porta d'ingresso: i motivi per cui NON esiste un piano ----
    if (S.avoid) out.blocks.push({ key: "avoid", it: "liquidità critica: il modello sconsiglia l'investimento", en: "critical liquidity: the model advises against investing" });
    if (!isNum(S.avgTarget) || S.avgTarget <= 0) out.blocks.push({ key: "notarget", it: "nessun metodo di valutazione è risultato rilevante: senza un target non esiste un livello", en: "no valuation method is relevant: without a target there is no level" });
    if (!isNum(P) || P <= 0) out.blocks.push({ key: "noprice", it: "prezzo non disponibile", en: "price unavailable" });
    if (isNum(S.finalScore) && S.finalScore < prefs.minRating) out.blocks.push({ key: "rating", it: `rating ${S.finalScore.toFixed(1)} sotto la soglia di ${prefs.minRating}`, en: `rating ${S.finalScore.toFixed(1)} below the ${prefs.minRating} threshold` });
    if (out.blocks.some(b => b.key === "notarget" || b.key === "noprice")) {
      out.ok = false;
      out.status = status("none", out, pos);
      return out;
    }

    // ---- ancore di valore ----
    const sc = k => (input.scenarios || []).find(s => s.key === k);
    const bear = sc("bear"), bull = sc("bull");
    out.bear = bear && isNum(bear.fair) ? bear.fair : NaN;
    out.bull = bull && isNum(bull.fair) ? bull.fair : NaN;

    const m = marginOfSafety(S.finalScore, T ? T.atrPct : NaN, st, prefs);
    out.mos = m.mos;
    out.mosParts = m.parts;

    // ---- zona di acquisto ----
    // Alto = fair value scontato del margine di sicurezza.
    // Basso = un'ampiezza proporzionale alla volatilità del titolo, con
    // un minimo dell'8%: sotto quella soglia le tre tranche cadrebbero
    // tutte sullo stesso prezzo e scaglionare non servirebbe a niente.
    const byValue = S.avgTarget * (1 - m.mos);
    const bandRaw = isNum(T && T.atrPct) ? T.atrPct * 3 : 0.12;
    const band = clamp(bandRaw, 0.08, 0.25);
    const anchors = [];
    // Non si paga più di quanto il mercato stia chiedendo. Quando un titolo è
    // così a sconto che la zona calcolata sul fair value cade SOPRA il prezzo,
    // la zona si riancora al prezzo di oggi: proporre un ingresso a 133 mentre
    // il mercato offre a 107 non è un piano, è un errore di lettura — e
    // gonfierebbe il carico medio su cui si misurano stop e rendimento.
    const high = Math.min(byValue, P);
    if (high < byValue) anchors.push({
      it: `la zona parte dal prezzo di mercato: il titolo tratta già sotto il livello di ingresso calcolato sul fair value (${fmt(byValue, c.currency)})`,
      en: `the zone starts at the market price: the stock already trades below the entry level derived from fair value (${fmt(byValue, c.currency)})`,
    });
    let low = high * (1 - band);
    // Se il minimo delle ultime 20 settimane cade dentro la zona, la
    // tranche più bassa si appoggia lì: è un prezzo a cui si sono già
    // visti dei compratori, mentre high×(1−band) è solo aritmetica.
    if (T && isNum(T.low20) && T.low20 < high && T.low20 > high * (1 - 0.35)) {
      if (T.low20 < low * 1.03 && T.low20 > low * 0.85) {
        low = T.low20;
        anchors.push({ it: "la tranche bassa è appoggiata al minimo delle ultime 20 settimane", en: "the bottom tranche sits on the 20-week low" });
      }
    }
    const zone = { high, low, mid: (high + low) / 2, byValue };
    out.zone = zone;
    out.anchors = anchors;

    // ---- tranche ----
    const w = prefs.tranches;
    out.tranches = w.map((weight, i) => ({
      n: i + 1, weight,
      price: high - (high - low) * (i / (w.length - 1)),
    }));
    // prezzo medio di carico se si eseguono tutte le tranche: è il numero
    // su cui si misurano rischio e rendimento, non il prezzo di oggi
    const entryRef = out.tranches.reduce((s, t) => s + t.price * t.weight, 0) /
                     w.reduce((s, x) => s + x, 0);
    out.entryRef = entryRef;

    // ---- stop di invalidazione ----
    // Sotto la struttura (minimo a 20 settimane) e sotto il rumore
    // (un ATR e mezzo dalla tranche più bassa): si prende il più lontano
    // dei due, perché uno stop colpito dall'oscillazione normale non
    // protegge da niente, chiude soltanto in perdita al momento sbagliato.
    let stop;
    const basis = [];
    const byStruct = T && isNum(T.low20) ? T.low20 * 0.97 : NaN;
    const byVol = T && isNum(T.atr) ? low - T.atr * 1.5 : NaN;
    if (isNum(byStruct) && isNum(byVol)) { stop = Math.min(byStruct, byVol); basis.push("struct", "vol"); }
    else if (isNum(byStruct)) { stop = byStruct; basis.push("struct"); }
    else if (isNum(byVol)) { stop = byVol; basis.push("vol"); }
    else { stop = low * 0.80; basis.push("flat"); }
    // Uno stop più lontano del 35% non è uno stop: è una perdita subita.
    if ((entryRef - stop) / entryRef > prefs.maxStopDist) {
      stop = entryRef * (1 - prefs.maxStopDist);
      basis.push("capped");
    }
    out.stop = {
      price: stop,
      dist: entryRef ? stop / entryRef - 1 : NaN,
      fromPrice: P ? stop / P - 1 : NaN,
      basis,
      it: basis.includes("capped")
        ? `distanza massima ammessa del ${(prefs.maxStopDist * 100).toFixed(0)}%: la struttura di prezzo sarebbe ancora più in basso`
        : basis.includes("struct") ? "sotto il minimo delle ultime 20 settimane e sotto un ATR e mezzo dalla tranche più bassa"
        : "un ATR e mezzo sotto la tranche più bassa",
      en: basis.includes("capped")
        ? `capped at the maximum ${(prefs.maxStopDist * 100).toFixed(0)}% distance: the price structure would sit even lower`
        : basis.includes("struct") ? "below the 20-week low and 1.5 ATR below the bottom tranche"
        : "1.5 ATR below the bottom tranche",
    };
    // Lo scenario pessimistico del DCF è una riga di riferimento, non uno
    // stop: se il prezzo ci scende sotto, o il titolo è un regalo o il
    // modello ha sbagliato qualcosa. In entrambi i casi si RIGUARDA, non
    // si vende in automatico.
    if (isNum(out.bear)) {
      out.bearNote = stop < out.bear
        ? { it: "lo stop cade sotto il fair value dello scenario pessimistico: se il prezzo arriva lì, il mercato sta prezzando qualcosa che il modello non vede", en: "the stop sits below the bear-case fair value: if price gets there, the market is pricing something the model doesn't see" }
        : { it: "lo stop resta sopra il fair value dello scenario pessimistico", en: "the stop stays above the bear-case fair value" };
    }

    // ---- target ----
    // T1 è il fair value: è il punto in cui il motivo per cui si è comprato
    // ha smesso di esistere. Si alleggerisce, non si chiude, perché sul
    // resto lavora il trend e i titoli buoni superano il fair value.
    const t1 = S.avgTarget;
    const t2 = isNum(out.bull) && out.bull > t1 * 1.05 ? out.bull : t1 * 1.15;
    out.targets = {
      t1: { price: t1, up: t1 / entryRef - 1, upFromPrice: t1 / P - 1, trim: prefs.trim1 },
      t2: { price: t2, up: t2 / entryRef - 1, upFromPrice: t2 / P - 1,
            it: isNum(out.bull) && out.bull > t1 * 1.05 ? "fair value nello scenario bull del DCF" : "fair value +15%, in assenza di uno scenario bull più alto",
            en: isNum(out.bull) && out.bull > t1 * 1.05 ? "bull-case DCF fair value" : "fair value +15%, absent a higher bull case" },
    };

    // ---- rischio / rendimento ----
    // Il rapporto si misura sul PRIMO target, non sul secondo: T1 è il livello
    // che il modello sa difendere (è il fair value), T2 è una possibilità.
    // Mediare i due gonfierebbe il rapporto con la parte ottimistica del piano.
    // `rrFull` mostra il piano completo — metà al fair value, metà allo
    // scenario bull — ma non filtra nulla.
    const reward = t1 - entryRef, risk = entryRef - stop;
    out.rr = risk > 0 ? reward / risk : NaN;
    const blended = t1 * prefs.trim1 + t2 * (1 - prefs.trim1);
    out.rrFull = risk > 0 ? (blended - entryRef) / risk : NaN;
    if (isNum(out.rr) && out.rr < prefs.minRR)
      out.blocks.push({ key: "rr", it: `rapporto rendimento/rischio ${out.rr.toFixed(1)}, sotto il minimo di ${prefs.minRR}`, en: `reward/risk ratio ${out.rr.toFixed(1)}, below the ${prefs.minRR} minimum` });
    if (isNum(S.avgUp) && S.avgUp < prefs.minUpside)
      out.blocks.push({ key: "upside", it: `upside ${(S.avgUp * 100).toFixed(0)}% sotto la soglia del ${(prefs.minUpside * 100).toFixed(0)}%`, en: `upside ${(S.avgUp * 100).toFixed(0)}% below the ${(prefs.minUpside * 100).toFixed(0)}% threshold` });

    // ---- dimensione della posizione ----
    // Il rischio, non il capitale, decide quante azioni: si rischia sempre
    // la stessa cifra per posizione, e a distanze di stop diverse
    // corrispondono quantità diverse. Il peso massimo e i due
    // moltiplicatori (convinzione, macro) sono tetti sopra a questo.
    // Il capitale è in euro, i prezzi nella valuta di bilancio della società:
    // senza il cambio, 1.719 "euro" di Nvidia sarebbero in realtà dollari, e il
    // peso di ogni posizione europea e americana verrebbe da scale diverse.
    // `eurRate` è il cambio valuta-di-bilancio → euro già presente nei dati.
    const fx = isNum(c.eurRate) && c.eurRate > 0 ? c.eurRate : 1;
    const conv = S.finalScore >= 9 ? 1 : S.finalScore >= 8 ? 0.85 : S.finalScore >= 7 ? 0.7 : 0.5;
    const macroMult = st ? st.stance.size : 1;
    const riskBudget = prefs.capital * prefs.riskPct;          // in euro
    const perShareRisk = entryRef - stop;                      // in valuta del titolo
    const byRisk = perShareRisk > 0 ? (riskBudget / (perShareRisk * fx)) * (entryRef * fx) : 0;
    const capped = Math.min(byRisk, prefs.capital * prefs.maxWeight);
    const value = capped * conv * macroMult;                   // in euro
    const shares = entryRef > 0 ? value / (entryRef * fx) : 0;
    out.size = {
      value, shares, fx,
      valueLocal: shares * entryRef,
      weight: prefs.capital ? value / prefs.capital : 0,
      riskBudget, perShareRisk, byRisk, conv, macroMult,
      byTranche: out.tranches.map(t => ({
        n: t.n, price: t.price, value: value * t.weight,
        shares: t.price > 0 ? (value * t.weight) / (t.price * fx) : 0,
      })),
    };

    // ---- invalidazioni dichiarate ----
    out.invalidation = [
      { key: "stop", it: `il prezzo chiude una settimana sotto ${fmt(stop, c.currency)}`, en: `price closes a week below ${fmt(stop, c.currency)}` },
      { key: "rating", it: `il rating scende sotto ${prefs.exitRating} in un aggiornamento dei dati`, en: `the rating falls below ${prefs.exitRating} on a data refresh` },
      { key: "liq", it: "l'analisi di liquidità passa a «evitare l'investimento»", en: "the liquidity analysis flips to «avoid»" },
      { key: "target", it: "il target price medio scende sotto il prezzo di carico", en: "the average target price falls below the average cost" },
      { key: "time", it: `passano ${H.months} mesi senza che il prezzo abbia raggiunto ${fmt(t1, c.currency)}`, en: `${H.months} months pass without price reaching ${fmt(t1, c.currency)}` },
    ];

    out.ok = out.blocks.length === 0;
    out.status = status(out.ok ? "ok" : "blocked", out, pos);
    return out;
  }

  // ------------------------------------------------------------
  // Che cosa fare OGGI. È l'unica funzione che guarda insieme il
  // piano, il prezzo corrente e l'eventuale posizione aperta.
  // Ordine delle regole = ordine di priorità: prima si protegge il
  // capitale, poi si incassa, poi si accumula.
  // ------------------------------------------------------------
  function status(kind, p, pos) {
    const P = p.price, cur = p.currency;
    const cap = (p.prefs && p.prefs.capitalCcy) || "EUR";      // gli importi investiti sono nella valuta del capitale
    const T = p.tech;

    // ---------- posizione aperta ----------
    if (pos && pos.shares > 0) {
      const done = (pos.tranches || []).length;
      if (p.blocks.some(b => b.key === "avoid"))
        return S("exit", "Esci: liquidità critica", "Exit: critical liquidity", "red",
          "L'analisi di liquidità è passata a «evitare l'investimento»: è la prima delle invalidazioni dichiarate.",
          "The liquidity analysis flipped to «avoid»: the first of the declared invalidations.");
      if (isNum(p.rating) && p.rating < p.prefs.exitRating)
        return S("exit", `Esci: rating sceso a ${p.rating.toFixed(1)}`, `Exit: rating down to ${p.rating.toFixed(1)}`, "red",
          `Sotto ${p.prefs.exitRating} la tesi non regge più: era la qualità a giustificare la posizione.`,
          `Below ${p.prefs.exitRating} the thesis no longer holds: quality was what justified the position.`);
      if (p.stop && P <= p.stop.price)
        return S("exit", "Esci: stop raggiunto", "Exit: stop hit", "red",
          `Il prezzo è sotto ${fmt(p.stop.price, cur)}, il livello dichiarato di invalidazione.`,
          `Price is below ${fmt(p.stop.price, cur)}, the declared invalidation level.`);
      if (p.targets && P >= p.targets.t2.price)
        return S("trim", "Chiudi il resto: secondo target", "Close the rest: second target", "green",
          `${fmt(p.targets.t2.price, cur)} era il target dello scenario favorevole: oltre, si sta solo tenendo un titolo caro.`,
          `${fmt(p.targets.t2.price, cur)} was the favorable-case target: beyond it you're just holding an expensive stock.`);
      if (p.targets && P >= p.targets.t1.price && !pos.trimmed)
        return S("trim", `Alleggerisci il ${(p.prefs.trim1 * 100).toFixed(0)}%: primo target`, `Trim ${(p.prefs.trim1 * 100).toFixed(0)}%: first target`, "green",
          `Il prezzo ha raggiunto il fair value ${fmt(p.targets.t1.price, cur)}: il motivo per cui hai comprato è esaurito. Sul resto lavora il trend fino a ${fmt(p.targets.t2.price, cur)}.`,
          `Price reached fair value ${fmt(p.targets.t1.price, cur)}: the reason you bought is used up. The rest rides the trend to ${fmt(p.targets.t2.price, cur)}.`);
      const nextT = (p.tranches || [])[done];
      if (nextT && P <= nextT.price && p.ok)
        return S("add", `Aggiungi la tranche ${nextT.n}`, `Add tranche ${nextT.n}`, "blue",
          `Il prezzo è sceso sotto ${fmt(nextT.price, cur)}, il livello previsto per la tranche ${nextT.n} (${(nextT.weight * 100).toFixed(0)}% della posizione).`,
          `Price dropped below ${fmt(nextT.price, cur)}, the level planned for tranche ${nextT.n} (${(nextT.weight * 100).toFixed(0)}% of the position).`);
      if (pos.date && p.horizon) {
        const age = Math.round((Date.now() - Date.parse(pos.date)) / 86400000);
        if (age > p.horizon.days && isNum(p.upside) && p.upside < 0.05)
          return S("exit", "Chiudi: scadenza dell'orizzonte", "Close: horizon expired", "orange",
            `Sono passati ${Math.round(age / 30.4)} mesi e l'upside residuo è ${(p.upside * 100).toFixed(0)}%: il capitale sta lavorando meglio altrove.`,
            `${Math.round(age / 30.4)} months have passed and residual upside is ${(p.upside * 100).toFixed(0)}%: the capital works better elsewhere.`);
      }
      return S("hold", "Tieni", "Hold", "blue",
        `Prossimo passo: ${nextT ? `tranche ${nextT.n} a ${fmt(nextT.price, cur)}` : `primo target a ${fmt(p.targets.t1.price, cur)}`}. Stop a ${fmt(p.stop.price, cur)}.`,
        `Next step: ${nextT ? `tranche ${nextT.n} at ${fmt(nextT.price, cur)}` : `first target at ${fmt(p.targets.t1.price, cur)}`}. Stop at ${fmt(p.stop.price, cur)}.`);
    }

    // ---------- nessuna posizione ----------
    if (kind === "none" || !p.zone) {
      const b = p.blocks[0];
      return S("na", "Nessun piano", "No plan", "grey", b ? b.it : "dati insufficienti", b ? b.en : "insufficient data");
    }
    if (!p.ok) {
      const b = p.blocks[0];
      return S("no", "Fuori dai criteri", "Outside the criteria", "grey", b.it, b.en);
    }
    if (P > p.fair)
      return S("wait", "Troppo caro", "Too expensive", "grey",
        `Il prezzo è sopra il fair value ${fmt(p.fair, cur)}: la zona di acquisto parte da ${fmt(p.zone.high, cur)}, il ${Math.abs((p.zone.high / P - 1) * 100).toFixed(0)}% più in basso.`,
        `Price is above fair value ${fmt(p.fair, cur)}: the buy zone starts at ${fmt(p.zone.high, cur)}, ${Math.abs((p.zone.high / P - 1) * 100).toFixed(0)}% lower.`);
    if (P > p.zone.high)
      return S("wait", `In attesa: zona a ${fmt(p.zone.high, cur)}`, `Waiting: zone at ${fmt(p.zone.high, cur)}`, "orange",
        `Manca il ${Math.abs((p.zone.high / P - 1) * 100).toFixed(1)}% perché il prezzo entri nella zona di acquisto. Il titolo è a sconto sul fair value, ma non abbastanza da coprire il margine di sicurezza del ${(p.mos * 100).toFixed(0)}%.`,
        `Price needs another ${Math.abs((p.zone.high / P - 1) * 100).toFixed(1)}% to enter the buy zone. The stock trades below fair value, but not enough to cover the ${(p.mos * 100).toFixed(0)}% margin of safety.`);
    if (P < p.stop.price)
      return S("no", "Sotto il livello di invalidazione", "Below the invalidation level", "red",
        `Il prezzo è già sotto ${fmt(p.stop.price, cur)}: comprare qui significherebbe aprire una posizione senza stop. Prima va capito che cosa il mercato sta prezzando.`,
        `Price is already below ${fmt(p.stop.price, cur)}: buying here would mean opening a position with no stop. First understand what the market is pricing.`);

    // dentro la zona: qui entra in gioco la conferma di trend
    const t = p.tranches.filter(x => P <= x.price);
    const n = t.length ? t[t.length - 1].n : 1;
    if (T && T.trend === "down")
      return S("confirm", "In zona, manca la conferma", "In the zone, awaiting confirmation", "orange",
        `Il prezzo è nella zona di acquisto ma sta ancora scendendo${isNum(T.dd) ? ` (${(T.dd * 100).toFixed(0)}% dal massimo a 52 settimane)` : ""}. Conferma: una chiusura settimanale sopra ${fmt(T.high4, cur)} — il massimo delle ultime 4 settimane — oppure sopra la media a 40 settimane, ${fmt(T.ma40, cur)}.`,
        `Price is in the buy zone but still falling${isNum(T.dd) ? ` (${(T.dd * 100).toFixed(0)}% off the 52-week high)` : ""}. Confirmation: a weekly close above ${fmt(T.high4, cur)} — the 4-week high — or above the 40-week average, ${fmt(T.ma40, cur)}.`);
    return S("buy", `Compra la tranche ${n}`, `Buy tranche ${n}`, "green",
      `Il prezzo è dentro la zona e ${T && T.trend === "up" ? "sopra la media a 40 settimane" : "ha smesso di fare nuovi minimi"}. Tranche ${n}: ${fmt(p.size.byTranche[n - 1].value, cap, 0)} (${Math.round(p.size.byTranche[n - 1].shares)} azioni). Stop a ${fmt(p.stop.price, cur)}, primo target a ${fmt(p.targets.t1.price, cur)}.`,
      `Price is inside the zone and ${T && T.trend === "up" ? "above the 40-week average" : "has stopped making new lows"}. Tranche ${n}: ${fmt(p.size.byTranche[n - 1].value, cap, 0)} (${Math.round(p.size.byTranche[n - 1].shares)} shares). Stop at ${fmt(p.stop.price, cur)}, first target at ${fmt(p.targets.t1.price, cur)}.`);
  }

  const S = (key, it, en, tone, dIt, dEn) => ({ key, it, en, tone, detailIt: dIt, detailEn: dEn });

  const CUR_SYM = { USD: "$", EUR: "€", GBP: "£", CHF: "CHF", SEK: "kr", NOK: "kr", DKK: "kr", JPY: "¥" };
  function fmt(v, cur, dec) {
    if (!isNum(v)) return "—";
    const d = dec == null ? (Math.abs(v) >= 100 ? 2 : Math.abs(v) >= 1 ? 2 : 3) : dec;
    const loc = (typeof window !== "undefined" && window.TQ_LOCALE) || "en-US";
    const n = v.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d });
    return cur ? (CUR_SYM[cur] || cur) + " " + n : n;
  }

  // Ordinamento dei candidati per la vista d'insieme: prima chi è
  // pronto ad agire, poi chi ha il rapporto rendimento/rischio migliore.
  const RANK = { buy: 0, add: 1, trim: 2, confirm: 3, exit: 4, hold: 5, wait: 6, no: 7, na: 8 };
  function sortPlans(plans) {
    return plans.slice().sort((a, b) => {
      const ra = RANK[a.status.key] ?? 9, rb = RANK[b.status.key] ?? 9;
      if (ra !== rb) return ra - rb;
      const ua = isNum(a.rr) ? a.rr : -1, ub = isNum(b.rr) ? b.rr : -1;
      if (ub !== ua) return ub - ua;
      return (b.rating || 0) - (a.rating || 0);
    });
  }

  // ============================================================
  // 5. COSA FARE DI UNA POSIZIONE APERTA
  // Una sola definizione, usata da DUE chiamanti: build/portfolio.js
  // (che esegue davvero, di notte) e la vista Piano (che mostra ciò
  // che accadrà). Se vivessero separate, il sito racconterebbe una
  // cosa e il job ne farebbe un'altra — e nessuno se ne accorgerebbe
  // finché non è troppo tardi.
  //
  // Due insiemi di livelli, di proposito:
  //   · CONGELATI (pos.plan): stop, target e tranche decisi all'apertura.
  //     Il fair value oscilla ogni giorno: uno stop che lo insegue non è
  //     uno stop.
  //   · VIVI (live): rating, liquidità e target price di oggi. Quelli
  //     dicono se la TESI è ancora in piedi, ed è l'unica cosa che
  //     giustifica la chiusura di una posizione in guadagno.
  //
  // L'ordine delle regole è l'ordine delle priorità: prima si protegge
  // il capitale, poi si incassa, poi si accumula.
  // ============================================================
  const ACT = (act, tag, it, en, extra) => Object.assign({ act, tag, it, en }, extra || {});

  function positionAction(input) {
    const { pos, live, price, prefs, horizon, today, costPerShare } = input;
    const p = Object.assign({}, DEFAULTS, prefs || {});
    const fp = pos.plan || {};
    const f = v => fmt(v, live && live.currency);

    if (!live) return ACT("exit", "uscita",
      "la società è uscita dall'universo coperto: senza analisi non c'è tesi da tenere in piedi",
      "the company left the covered universe: with no analysis there is no thesis to hold");

    // ---- invalidazioni fondamentali (dati di oggi) ----
    if (live.blocks && live.blocks.some(b => b.key === "avoid")) return ACT("exit", "liquidità",
      "l'analisi di liquidità è passata a «evitare l'investimento»",
      "the liquidity analysis flipped to «avoid»");
    if (isNum(live.rating) && live.rating < p.exitRating) return ACT("exit", "rating",
      `il rating è sceso a ${live.rating.toFixed(1)}, sotto la soglia di uscita ${p.exitRating}`,
      `the rating fell to ${live.rating.toFixed(1)}, below the ${p.exitRating} exit threshold`);
    if (isNum(live.fair) && isNum(costPerShare) && live.fair < costPerShare) return ACT("exit", "target",
      `il target price medio (${f(live.fair)}) è sceso sotto il prezzo di carico (${f(costPerShare)})`,
      `the average target price (${f(live.fair)}) fell below the average cost (${f(costPerShare)})`);

    // ---- livelli congelati all'ingresso ----
    if (isNum(fp.stop) && price <= fp.stop) return ACT("exit", "stop",
      `il prezzo ha rotto lo stop di ${f(fp.stop)}`,
      `price broke the ${f(fp.stop)} stop`);
    if (isNum(fp.t2) && price >= fp.t2) return ACT("exit", "target 2",
      `raggiunto il secondo target di ${f(fp.t2)}: oltre si terrebbe solo un titolo caro`,
      `second target of ${f(fp.t2)} reached: beyond it you would just hold an expensive stock`);
    if (isNum(fp.t1) && price >= fp.t1 && !pos.trimmed) return ACT("trim", "target 1",
      `raggiunto il fair value di ${f(fp.t1)}: il motivo per cui era stato comprato è esaurito`,
      `fair value of ${f(fp.t1)} reached: the reason it was bought is used up`,
      { frac: p.trim1 });

    // ---- aggiunte: solo se non si è già alleggerito ----
    const done = (pos.tranches || []).length;
    const next = (fp.tranches || [])[done];
    if (!pos.trimmed && next && price <= next.price) {
      // la conferma di trend vale anche in aggiunta: non si media al ribasso
      // dentro una discesa ancora in corso
      if (live.tech && live.tech.trend === "down") return ACT("hold", "attesa",
        `il prezzo è sotto ${f(next.price)}, il livello della tranche ${next.n}, ma sta ancora scendendo: si aspetta`,
        `price is below ${f(next.price)}, the tranche ${next.n} level, but is still falling: waiting`);
      return ACT("add", `tranche ${next.n}`,
        `il prezzo è sceso sotto ${f(next.price)}, livello previsto all'ingresso per la tranche ${next.n}`,
        `price dropped below ${f(next.price)}, the level planned at entry for tranche ${next.n}`,
        { tranche: next });
    }

    // ---- scadenza dell'orizzonte ----
    if (pos.opened && horizon && today) {
      const age = Math.round((Date.parse(today) - Date.parse(pos.opened)) / 86400000);
      if (age > horizon.days && isNum(live.upside) && live.upside < 0.05) return ACT("exit", "scadenza",
        `${Math.round(age / 30.4)} mesi senza che la tesi si realizzasse, upside residuo ${(live.upside * 100).toFixed(0)}%`,
        `${Math.round(age / 30.4)} months without the thesis playing out, residual upside ${(live.upside * 100).toFixed(0)}%`);
    }

    const nextTxt = next
      ? { it: `tranche ${next.n} a ${f(next.price)}`, en: `tranche ${next.n} at ${f(next.price)}` }
      : { it: `${pos.trimmed ? "secondo target" : "primo target"} a ${f(pos.trimmed ? fp.t2 : fp.t1)}`,
          en: `${pos.trimmed ? "second target" : "first target"} at ${f(pos.trimmed ? fp.t2 : fp.t1)}` };
    return ACT("hold", "tieni",
      `prossimo passo: ${nextTxt.it}. Stop a ${f(fp.stop)}.`,
      `next step: ${nextTxt.en}. Stop at ${f(fp.stop)}.`);
  }

  // ============================================================
  // 6. VINCOLO DI PORTAFOGLIO
  // Il piano di ogni titolo è calcolato per conto suo, e su un
  // universo di 193 società i candidati "da comprare" possono
  // essere trenta insieme: sommati, chiedono tre volte il
  // capitale. Qui si decide quali ci stanno davvero dentro.
  // Il tetto complessivo lo detta la macro: è la traduzione in
  // euro della postura, e l'unica leva che agisce sul rischio di
  // TUTTO il portafoglio invece che su una posizione per volta.
  // ============================================================
  function allocate(plans, prefs, openPositions) {
    const p = Object.assign({}, DEFAULTS, prefs || {});
    const level = plans.length && isNum(plans[0].macroLevel) ? plans[0].macroLevel : 1;
    const expo = [1.0, 0.80, 0.55, 0.30][level];
    const budget = p.capital * expo;
    const held = (openPositions || []).reduce((s, o) => s + (o.value || 0), 0);
    let left = Math.max(0, budget - held);

    const rows = [];
    for (const pl of sortPlans(plans.filter(x => x.ok && x.status.key === "buy"))) {
      const want = pl.size.value;
      // Sotto l'1% del capitale una posizione non sposta il portafoglio ma
      // costa comunque commissioni e attenzione: si chiude la lista.
      if (left < p.capital * 0.01) { rows.push({ plan: pl, value: 0, fits: false }); continue; }
      const value = Math.min(want, left);
      left -= value;
      rows.push({ plan: pl, value, fits: value >= want * 0.999, partial: value < want * 0.999 });
    }
    return { budget, expo, held, used: budget - held - left, left, rows, level };
  }

  const API = { DEFAULTS, STANCES, stance, series, benchSeries, tech, atr, horizon, build,
                sortPlans, allocate, positionAction, marginOfSafety, fmt };
  root.Plan = API;
  if (typeof module === "object" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
