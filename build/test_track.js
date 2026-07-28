/* Verifica del modulo statistico js/track.js su dati sintetici. */
const Track = require("../js/track.js");

let fails = 0;
const ok = (cond, msg, extra) => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra != null ? "  → " + extra : ""));
  if (!cond) fails++;
};
const close = (a, b, tol) => Math.abs(a - b) <= tol;

// ---------- 1. primitive statistiche contro valori noti ----------
console.log("\n[1] primitive");
ok(close(Track.spearman([1, 2, 3, 4, 5], [1, 2, 3, 4, 5]), 1, 1e-12), "Spearman monotona crescente = 1");
ok(close(Track.spearman([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]), -1, 1e-12), "Spearman monotona decrescente = -1");
// Spearman è invariante a trasformazioni monotone non lineari
ok(close(Track.spearman([1, 2, 3, 4, 5], [1, 4, 9, 16, 25]), 1, 1e-12), "Spearman invariante a x²");
ok(JSON.stringify(Track.ranks([10, 20, 20, 30])) === JSON.stringify([1, 2.5, 2.5, 4]), "ranghi con pari merito medi");
// Wilson: valore di riferimento noto per 50/100 → circa [0.404, 0.596]
const w = Track.wilson(50, 100);
ok(close(w.p, 0.5, 1e-12) && close(w.lo, 0.4038, 1e-3) && close(w.hi, 0.5962, 1e-3),
  "Wilson 50/100 ≈ [0.404, 0.596]", `[${w.lo.toFixed(4)}, ${w.hi.toFixed(4)}]`);
ok(close(Track.median([3, 1, 2]), 2, 1e-12) && close(Track.median([4, 1, 2, 3]), 2.5, 1e-12), "mediana pari/dispari");
ok(close(Track.stdev([2, 4, 4, 4, 5, 5, 7, 9]), 2.13809, 1e-4), "stdev campionaria");

// ---------- generatore di storico sintetico ----------
// signal = quanto il rating "spiega" il rendimento futuro (0 = nessun potere predittivo)
function makeTrack({ nDays = 400, nStocks = 60, signal = 0, drift = 0.0004, seed = 7 }) {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;   // LCG deterministico
  const gauss = () => {
    let u = 0, v = 0;
    while (!u) u = rnd();
    while (!v) v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const tickers = Array.from({ length: nStocks }, (_, i) => "T" + i);
  // rating fisso per titolo, uniforme su 0-10
  const rating = {}; tickers.forEach((t, i) => { rating[t] = (i / (nStocks - 1)) * 10; });
  const price = {}; tickers.forEach(t => { price[t] = 100; });
  const snapshots = [];
  const start = Date.parse("2024-01-01");
  for (let d = 0; d < nDays; d++) {
    const date = new Date(start + d * 86400000).toISOString().slice(0, 10);
    const mkt = drift + gauss() * 0.008;                       // fattore di mercato comune
    const rows = {};
    for (const t of tickers) {
      // extra-rendimento atteso proporzionale al rating centrato
      const edge = signal * (rating[t] - 5) / 5 * 0.0012;
      price[t] *= 1 + mkt + edge + gauss() * 0.012;
      rows[t] = [Number(price[t].toFixed(4)), Number(rating[t].toFixed(2)),
                 Number((price[t] * (1 + (rating[t] - 5) / 25)).toFixed(4))];
    }
    snapshots.push({ d: date, rows });
  }
  return { schema: 1, startedAt: snapshots[0].d, snapshots };
}

// ---------- 2. nessun segnale → IC ~ 0 ----------
console.log("\n[2] storico SENZA potere predittivo (signal = 0)");
let a = Track.analyse(makeTrack({ signal: 0 }));
let h3 = a.horizons.find(h => h.key === "3m");
ok(a.ready && h3.available, "orizzonte 3m disponibile con 400 giorni di storico");
ok(Math.abs(h3.icRating.mean) < 0.06, "IC del rating ≈ 0", h3.icRating.mean.toFixed(4));
ok(Math.abs(h3.icRating.t) < 2.5, "t-stat non significativo", h3.icRating.t.toFixed(2));
ok(close(h3.hit.p, 0.5, 0.08), "hit rate ≈ 50%", (h3.hit.p * 100).toFixed(1) + "%");

// ---------- 3. segnale forte → IC > 0, monotonia, t-stat alto ----------
console.log("\n[3] storico CON potere predittivo (signal = 1)");
a = Track.analyse(makeTrack({ signal: 1 }));
h3 = a.horizons.find(h => h.key === "3m");
ok(h3.icRating.mean > 0.15, "IC del rating nettamente positivo", h3.icRating.mean.toFixed(4));
ok(h3.icRating.t > 2, "t-stat significativo", h3.icRating.t.toFixed(2));
ok(h3.hit.p > 0.55, "hit rate direzionale > 55%", (h3.hit.p * 100).toFixed(1) + "%");
ok(h3.spread.mean > 0, "spread top-bottom quintile positivo", (h3.spread.mean * 100).toFixed(2) + "%");
const ex = h3.buckets.filter(b => b.n > 0).map(b => b.excess);
ok(ex[0] > ex[ex.length - 1], "fascia 9-10 batte la fascia più bassa",
  ex.map(v => (v * 100).toFixed(2) + "%").join(" / "));
ok(a.curve.length > 1 && a.curve[a.curve.length - 1].model > a.curve[a.curve.length - 1].bench,
  "curva di equity del modello sopra il benchmark");

// ---------- 4. la correzione per sovrapposizione morde davvero ----------
console.log("\n[4] correzione per sovrapposizione");
ok(h3.icRating.nEff < h3.icRating.n / 10,
  "finestre indipendenti ≪ numero di sezioni", `nEff=${h3.icRating.nEff} vs n=${h3.icRating.n}`);
ok(h3.icRating.nEff === Math.floor(a.spanDays / 91), "nEff = giorni di storico / orizzonte");

// ---------- 5. storico corto → nessuna metrica inventata ----------
console.log("\n[5] storico troppo corto");
const short = Track.analyse(makeTrack({ nDays: 10 }));
ok(!short.ready, "nessun orizzonte disponibile con 10 giorni");
ok(short.horizons.every(h => !h.available && h.unlocksOn), "ogni orizzonte dichiara la data di sblocco");
ok(short.horizons[0].unlocksOn === "2024-01-31", "1m si sblocca a +30 giorni", short.horizons[0].unlocksOn);

// ---------- 6. casi limite ----------
console.log("\n[6] casi limite");
const empty = Track.analyse({ snapshots: [] });
ok(empty.snapshots === 0 && !empty.ready && empty.curve.length === 0, "storico vuoto non esplode");
ok(Track.analyse(null).snapshots === 0, "input null non esplode");
const oneSnap = Track.analyse(makeTrack({ nDays: 1 }));
ok(oneSnap.snapshots === 1 && oneSnap.curve.length === 0, "una sola istantanea: nessuna curva");

// ---------- 7. buchi nel job giornaliero ----------
console.log("\n[7] robustezza ai buchi nello storico");
const gappy = makeTrack({ signal: 1, nDays: 400 });
gappy.snapshots = gappy.snapshots.filter((_, i) => i % 7 < 5);      // via i "weekend"
const g3 = Track.analyse(gappy).horizons.find(h => h.key === "3m");
ok(g3.available && g3.icRating.mean > 0.15,
  "con 5 istantanee su 7 il segnale resta misurato", g3.icRating.mean.toFixed(4));

console.log(fails ? `\n${fails} VERIFICHE FALLITE\n` : "\nTutte le verifiche superate\n");
process.exit(fails ? 1 : 0);
