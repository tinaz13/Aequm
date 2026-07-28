/* ============================================================
   Aequm — Track record: statistica
   ------------------------------------------------------------
   Misura, a posteriori, quanto il modello ci prende. Prende in
   ingresso lo storico prodotto da build/track.js
   ({d, rows:{ticker:[prezzo, rating, target]}}) e restituisce
   metriche di qualità del segnale.

   TRE SCELTE DI METODO, dichiarate perché cambiano i numeri:

   1) Si misura l'EXTRA-RENDIMENTO, non il rendimento assoluto.
      Il benchmark è l'equipesato dello stesso universo Aequm.
      Se il mercato sale del 20% e un titolo con rating 9 sale del
      21%, il modello ha aggiunto 1 punto, non 21: solo così si
      isola la capacità di selezione dalla direzione del mercato.

   2) Le finestre si sovrappongono (ogni giorno è un possibile
      inizio), quindi le osservazioni NON sono indipendenti: la
      significatività è corretta usando il numero di finestre
      indipendenti (giorni di storico / orizzonte), non il numero
      di osservazioni. Senza questa correzione ogni t-stat
      sembrerebbe enormemente più forte di quanto sia.

   3) I rendimenti sono in VALUTA LOCALE, cambio escluso: è il
      rendimento che ottiene chi investe su quella borsa.

   Lo storico parte dalla prima istantanea: non esiste alcun
   backfill. Ricostruire i rating del passato sui bilanci di oggi
   introdurrebbe look-ahead bias e renderebbe il track record
   una finzione.
   ============================================================ */

(function (root) {
  "use strict";

  // ---------- utilità statistiche ----------
  const isNum = v => typeof v === "number" && isFinite(v);
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  function stdev(a) {                                    // campionaria (n-1)
    if (a.length < 2) return NaN;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
  }
  function median(a) {
    if (!a.length) return NaN;
    const s = a.slice().sort((x, y) => x - y), h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  }
  // ranghi con media sui pari merito (come Excel RANK.AVG): serve a Spearman
  function ranks(a) {
    const idx = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]);
    const out = new Array(a.length);
    let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const r = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) out[idx[k][1]] = r;
      i = j + 1;
    }
    return out;
  }
  function pearson(xs, ys) {
    const n = xs.length;
    if (n < 3) return NaN;
    const mx = mean(xs), my = mean(ys);
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < n; i++) {
      const a = xs[i] - mx, b = ys[i] - my;
      num += a * b; dx += a * a; dy += b * b;
    }
    const den = Math.sqrt(dx * dy);
    return den ? num / den : NaN;
  }
  // Spearman = Pearson sui ranghi
  const spearman = (xs, ys) => pearson(ranks(xs), ranks(ys));

  // Intervallo di Wilson al 95%: più onesto dell'approssimazione normale
  // quando le osservazioni sono poche o la proporzione è vicina a 0/1.
  function wilson(k, n) {
    if (!n) return { p: NaN, lo: NaN, hi: NaN };
    const z = 1.959964, p = k / n, d = 1 + z * z / n;
    const c = (p + z * z / (2 * n)) / d;
    const half = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
    return { p, lo: Math.max(0, c - half), hi: Math.min(1, c + half) };
  }

  const DAY = 86400000;
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
  const addDays = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

  // orizzonti di misura, in giorni di calendario
  const HORIZONS = [
    { key: "1m", label: "1 month", days: 30 },
    { key: "3m", label: "3 months", days: 91 },
    { key: "6m", label: "6 months", days: 182 },
    { key: "12m", label: "12 months", days: 365 },
  ];

  // ---------- accoppiamento delle istantanee ----------
  // Per l'istantanea in posizione i cerca quella più vicina a d+H giorni.
  // Tolleranza: 15% dell'orizzonte (min 4 giorni), così un buco nel job
  // giornaliero (weekend, festivi, macchina spenta) non invalida la misura.
  function matchIndex(snaps, i, H) {
    const target = Date.parse(snaps[i].d) + H * DAY;
    const tol = Math.max(4, Math.round(H * 0.15)) * DAY;
    let best = -1, bestGap = Infinity;
    for (let j = i + 1; j < snaps.length; j++) {
      const gap = Math.abs(Date.parse(snaps[j].d) - target);
      if (gap < bestGap) { bestGap = gap; best = j; }
      if (Date.parse(snaps[j].d) > target + tol) break;      // ordinate: si può uscire
    }
    return bestGap <= tol ? best : -1;
  }

  // ---------- costruzione delle osservazioni ----------
  // Un'osservazione = una società, in una data, con il rendimento
  // realizzato fino all'orizzonte e l'extra-rendimento sul benchmark.
  function observations(snaps, H) {
    const obs = [], perDate = [];
    for (let i = 0; i < snaps.length; i++) {
      const j = matchIndex(snaps, i, H);
      if (j < 0) continue;
      const A = snaps[i].rows, B = snaps[j].rows;
      const local = [];
      for (const t of Object.keys(A)) {
        const a = A[t], b = B[t];
        if (!a || !b) continue;
        const p0 = a[0], rating = a[1], target = a[2], p1 = b[0];
        if (!isNum(p0) || !isNum(p1) || p0 <= 0 || !isNum(rating)) continue;
        local.push({
          t, d: snaps[i].d, dEnd: snaps[j].d,
          price: p0, priceEnd: p1, rating, target: isNum(target) ? target : NaN,
          upside: isNum(target) ? target / p0 - 1 : NaN,
          ret: p1 / p0 - 1,
        });
      }
      if (local.length < 5) continue;                        // sezione troppo sottile
      const bench = mean(local.map(o => o.ret));             // equipesato dell'universo
      local.forEach(o => { o.bench = bench; o.excess = o.ret - bench; });
      obs.push(...local);
      perDate.push({ d: snaps[i].d, dEnd: snaps[j].d, rows: local, bench });
    }
    return { obs, perDate };
  }

  // ---------- metriche ----------

  // Information Coefficient: correlazione di rango fra rating e
  // extra-rendimento successivo, calcolata sezione per sezione e poi
  // mediata. È la misura standard di qualità di un segnale: 0 = nessuna
  // capacità predittiva, 0,03-0,05 già considerato buono in equity.
  function icSeries(perDate, field) {
    return perDate
      .map(p => {
        const rows = p.rows.filter(o => isNum(o[field]) && isNum(o.excess));
        return rows.length >= 8
          ? { d: p.d, ic: spearman(rows.map(o => o[field]), rows.map(o => o.excess)), n: rows.length }
          : null;
      })
      .filter(x => x && isNum(x.ic));
  }

  // t-stat con correzione per sovrapposizione: le finestre che partono
  // ogni giorno si sovrappongono quasi del tutto, quindi il numero di
  // osservazioni indipendenti è (giorni di storico / orizzonte).
  function icStats(series, spanDays, H) {
    if (!series.length) return { mean: NaN, sd: NaN, t: NaN, nEff: 0, n: 0 };
    const v = series.map(x => x.ic);
    const m = mean(v), sd = stdev(v);
    const nEff = Math.max(1, Math.floor(spanDays / H));
    const t = isNum(sd) && sd > 0 ? m / (sd / Math.sqrt(nEff)) : NaN;
    return { mean: m, sd, t, nEff, n: series.length };
  }

  // Hit rate direzionale: quante volte il SEGNO dell'upside indicato dal
  // modello ha anticipato il segno dell'extra-rendimento realizzato.
  function hitRate(obs) {
    const rows = obs.filter(o => isNum(o.upside) && isNum(o.excess) && o.upside !== 0);
    const k = rows.filter(o => (o.upside > 0) === (o.excess > 0)).length;
    return { ...wilson(k, rows.length), k, n: rows.length };
  }

  // Extra-rendimento medio per fascia di rating: se il modello ordina bene,
  // la colonna dev'essere monotòna decrescente dall'alto verso il basso.
  const BUCKETS = [
    { key: "9+", label: "9 – 10", lo: 9, hi: 10.01 },
    { key: "8", label: "8 – 9", lo: 8, hi: 9 },
    { key: "7", label: "7 – 8", lo: 7, hi: 8 },
    { key: "6", label: "6 – 7", lo: 6, hi: 7 },
    { key: "<6", label: "below 6", lo: -1, hi: 6 },
  ];
  function byBucket(obs) {
    return BUCKETS.map(b => {
      const rows = obs.filter(o => o.rating >= b.lo && o.rating < b.hi && isNum(o.excess));
      return {
        ...b, n: rows.length,
        excess: rows.length ? mean(rows.map(o => o.excess)) : NaN,
        ret: rows.length ? mean(rows.map(o => o.ret)) : NaN,
        hit: rows.length ? rows.filter(o => o.excess > 0).length / rows.length : NaN,
      };
    });
  }

  // Spread quintile alto − quintile basso sull'upside: il rendimento di una
  // strategia che comprasse i più sottovalutati e vendesse i più cari.
  function quintileSpread(perDate) {
    const spreads = [];
    for (const p of perDate) {
      const rows = p.rows.filter(o => isNum(o.upside) && isNum(o.excess)).sort((a, b) => b.upside - a.upside);
      if (rows.length < 10) continue;
      const q = Math.max(1, Math.floor(rows.length / 5));
      spreads.push(mean(rows.slice(0, q).map(o => o.excess)) - mean(rows.slice(-q).map(o => o.excess)));
    }
    return { mean: spreads.length ? mean(spreads) : NaN, n: spreads.length };
  }

  // Calibrazione del target price: di quanto il prezzo realizzato manca il
  // target, e con che frequenza il target viene effettivamente raggiunto.
  function calibration(obs) {
    const rows = obs.filter(o => isNum(o.target) && o.target > 0);
    if (!rows.length) return { medErr: NaN, reached: NaN, n: 0, bias: NaN };
    const err = rows.map(o => Math.abs(o.priceEnd / o.target - 1));
    const reached = rows.filter(o =>
      o.upside > 0 ? o.priceEnd >= o.target : o.priceEnd <= o.target).length;
    // bias: >0 = il modello ha chiesto target sistematicamente troppo alti
    const bias = mean(rows.map(o => o.target / o.priceEnd - 1));
    return { medErr: median(err), reached: reached / rows.length, n: rows.length, bias };
  }

  // Curva di equity: portafoglio equipesato dei titoli con rating ≥ soglia,
  // ribilanciato a ogni istantanea, contro l'equipesato di tutto l'universo.
  function equityCurve(snaps, minRating) {
    const pts = [{ d: snaps[0] ? snaps[0].d : null, model: 1, bench: 1 }];
    let model = 1, bench = 1;
    for (let i = 1; i < snaps.length; i++) {
      const A = snaps[i - 1].rows, B = snaps[i].rows;
      const all = [], sel = [];
      for (const t of Object.keys(A)) {
        const a = A[t], b = B[t];
        if (!a || !b || !isNum(a[0]) || !isNum(b[0]) || a[0] <= 0) continue;
        const r = b[0] / a[0] - 1;
        all.push(r);
        if (isNum(a[1]) && a[1] >= minRating) sel.push(r);
      }
      if (all.length < 5) continue;
      bench *= 1 + mean(all);
      model *= 1 + (sel.length ? mean(sel) : mean(all));    // nessun titolo idoneo → si sta a benchmark
      pts.push({ d: snaps[i].d, model, bench });
    }
    return pts;
  }

  // ---------- API ----------
  function analyse(track) {
    const snaps = (track && Array.isArray(track.snapshots) ? track.snapshots : [])
      .slice().sort((a, b) => a.d.localeCompare(b.d));
    const first = snaps.length ? snaps[0].d : null;
    const last = snaps.length ? snaps[snaps.length - 1].d : null;
    const spanDays = first && last ? days(first, last) : 0;

    const horizons = HORIZONS.map(h => {
      if (spanDays < h.days * 0.85) {
        // non ancora misurabile: si dichiara QUANDO si attiverà
        return { ...h, available: false, unlocksOn: first ? addDays(first, h.days) : null };
      }
      const { obs, perDate } = observations(snaps, h.days);
      if (!obs.length) return { ...h, available: false, unlocksOn: first ? addDays(first, h.days) : null };
      const icRating = icStats(icSeries(perDate, "rating"), spanDays, h.days);
      const icUpside = icStats(icSeries(perDate, "upside"), spanDays, h.days);
      return {
        ...h, available: true,
        n: obs.length, nDates: perDate.length,
        icRating, icUpside,
        hit: hitRate(obs),
        buckets: byBucket(obs),
        spread: quintileSpread(perDate),
        calib: calibration(obs),
        avgBench: mean(perDate.map(p => p.bench)),
      };
    });

    return {
      snapshots: snaps.length,
      first, last, spanDays,
      universe: snaps.length ? Object.keys(snaps[snaps.length - 1].rows).length : 0,
      horizons,
      curve: snaps.length > 1 ? equityCurve(snaps, 8) : [],
      ready: horizons.some(h => h.available),
    };
  }

  const API = { analyse, HORIZONS, BUCKETS, spearman, wilson, ranks, median, mean, stdev, addDays, days };
  root.Track = API;
  if (typeof module === "object" && module.exports) module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
