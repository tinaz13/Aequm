#!/usr/bin/env node
/* ============================================================
   Aequm — Portafoglio automatico
   ------------------------------------------------------------
   Esegue da solo, una volta al giorno, le regole del Piano
   operativo (js/plan.js) su un portafoglio simulato: apre le
   tranche quando il prezzo entra in zona, alleggerisce ai target,
   chiude sugli stop e sulle invalidazioni. Nessun intervento
   umano, nessun bottone da premere.

   È un portafoglio SIMULATO su carta. Non manda ordini a nessun
   broker e non muove denaro: registra che cosa le regole avrebbero
   fatto, ai prezzi di chiusura del giorno in cui il job è girato.

   LE SEI SCELTE DI METODO, dichiarate perché cambiano i risultati:

   1) NESSUN BACKFILL. Il portafoglio parte vuoto il giorno della
      prima esecuzione. Ricostruire le operazioni del passato coi
      bilanci di oggi produrrebbe una curva di equity bellissima e
      completamente falsa (look-ahead bias), esattamente come per
      il track record.

   2) I LIVELLI SI CONGELANO ALL'INGRESSO. Quando una posizione
      viene aperta, zona-tranche-stop-target vengono scritti nella
      posizione e non si muovono più. Il fair value oscilla ogni
      giorno col riprezzarsi delle stime: se lo stop lo seguisse,
      non sarebbe uno stop ma un nastro trasportatore. Restano
      invece VIVE le invalidazioni fondamentali (rating, liquidità,
      target sotto il carico): quelle dicono che la tesi è rotta,
      non che il prezzo si è mosso.

   3) SI ESEGUE ALLA CHIUSURA DEL GIORNO IN CUI IL JOB GIRA. Non
      c'è intraday: se il job salta un giorno (Mac spento), quel
      giorno semplicemente non esiste. Un livello attraversato e
      rientrato dentro la stessa giornata non viene visto — la
      simulazione è quindi più prudente sugli ingressi e più
      generosa sugli stop del trading reale.

   4) LE COMMISSIONI CI SONO. 0,1% con un minimo di 2 euro, il
      profilo di un broker retail europeo. Un backtest senza costi
      è una brochure: su un portafoglio che ruota, le commissioni
      si mangiano una parte visibile del rendimento.

   5) IL BENCHMARK È L'EQUIPESATO DELLO STESSO UNIVERSO, non un
      indice qualsiasi: misura quanto vale la SELEZIONE, separata
      dalla direzione del mercato. Se tutto sale del 20% e il
      portafoglio fa 21%, il merito delle regole è 1 punto, non 21.

   6) SI GIRA UNA VOLTA AL GIORNO E BASTA. Rilanciarlo nello stesso
      giorno non fa nulla: le operazioni non si ripetono.

   7) DOPO UN'USCITA IL TITOLO VA IN QUARANTENA per 30 giorni. Senza
      questa regola il giro dei candidati ricomprava, nello stesso
      minuto, il titolo appena chiuso in stop — che è come non avere
      lo stop, e in più pagando due volte le commissioni. Le
      condizioni che rendono un titolo "da comprare" sono le stesse
      che c'erano un istante prima di venderlo: a decidere dev'essere
      il tempo, non il caso.

   Uso:
       node build/portfolio.js                 # esegue la giornata di oggi
       node build/portfolio.js --date 2026-08-10
       node build/portfolio.js --dry-run       # mostra cosa farebbe, non scrive
       node build/portfolio.js --reset         # riparte da zero (ARCHIVIA il vecchio)
   ============================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const P = p => path.join(ROOT, p);

// I DATI possono essere dirottati altrove con AEQ_DATA_DIR: serve al test
// (build/test_portfolio.js), che gira su una copia dei dati reali con i prezzi
// mossi a mano per far scattare stop, target e aggiunte. Il CODICE del motore
// resta sempre quello del repo: si testano le regole vere, non una loro copia.
const DATA_DIR = process.env.AEQ_DATA_DIR || null;
const D = p => (DATA_DIR ? path.join(DATA_DIR, path.basename(p)) : path.join(ROOT, p));
const readJSON = p => JSON.parse(fs.readFileSync(D(p), "utf8"));
const exists = p => fs.existsSync(D(p));

const OUT = "data/portfolio.json";
const OUT_JS = "js/portfolio-data.js";
const SRC = ["js/data.js", "js/engine.js", "js/track.js", "js/plan.js"];

// ------------------------------------------------------------
// Parametri del portafoglio simulato. Stanno qui e vengono anche
// SCRITTI nel file dei risultati: una curva di equity senza le
// regole che l'hanno prodotta non è verificabile da nessuno.
// ------------------------------------------------------------
const SETUP = {
  capital: 50000,          // capitale iniziale, in euro
  ccy: "EUR",
  feePct: 0.001,           // commissione per eseguito
  feeMin: 2,               // ... con un minimo fisso
  maxPositions: 15,        // oltre questo numero non si segue più niente davvero
  minTicket: 300,          // sotto questa cifra l'operazione costa più di quanto pesa
  coolOffDays: 30,         // quarantena dopo un'uscita (vedi nota 7)
};

// Configurazione opzionale: se esiste build/portfolio.config.json i suoi
// valori sovrascrivono SETUP e i parametri del piano. È l'UNICO posto da cui
// si cambiano le regole del portafoglio automatico — i parametri che si
// toccano nel sito valgono solo per la lista dei candidati che guardi tu,
// non per ciò che il job esegue di notte.
function loadConfig() {
  if (!exists("build/portfolio.config.json")) return {};
  try {
    return readJSON("build/portfolio.config.json") || {};
  } catch (e) {
    console.log("⚠  build/portfolio.config.json illeggibile: si usano i valori predefiniti");
    return {};
  }
}

function loadEngine() {
  const src = SRC.map(f => fs.readFileSync(P(f), "utf8")).join("\n;\n") + "\n;globalThis.__E = Engine;\n";
  const ctx = { window: {}, console, module: undefined };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: "bundle.js" });
  if (!ctx.__E || !ctx.window.Plan) throw new Error("engine.js/plan.js caricati ma Engine o Plan mancano");
  return { Engine: ctx.__E, Plan: ctx.window.Plan, Track: ctx.window.Track };
}

// Impronta delle regole: se cambiano, le operazioni di prima e di dopo non
// vengono dalla stessa strategia. Registrarlo rende la cosa visibile invece
// che silenziosa — una curva che mescola due strategie non misura niente.
const fingerprint = () =>
  crypto.createHash("sha256").update(SRC.map(f => fs.readFileSync(P(f), "utf8")).join("")).digest("hex").slice(0, 12);

const isNum = v => typeof v === "number" && isFinite(v);
const r2 = v => (isNum(v) ? Math.round(v * 100) / 100 : null);
const r4 = v => (isNum(v) ? Math.round(v * 10000) / 10000 : null);
const fee = eur => Math.max(SETUP.feeMin, Math.abs(eur) * SETUP.feePct);

function emptyState(today) {
  return {
    schema: 1, startedAt: today, updatedAt: null,
    ccy: SETUP.ccy, capital0: SETUP.capital, setup: SETUP, prefs: null, model: null,
    cash: SETUP.capital, positions: {}, trades: [], equity: [],
    lastPrices: {}, benchIndex: 100, today: [], coolOff: {},
  };
}

function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const reset = args.includes("--reset");
  const di = args.indexOf("--date");
  const today = di >= 0 && args[di + 1] ? args[di + 1] : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error(`Data non valida: ${today}`);

  if (!exists("data/companies.json")) throw new Error("manca data/companies.json — esegui prima build.py");
  if (!exists("data/prices.json")) throw new Error("manca data/prices.json — esegui prima prices.py");

  const cfg = loadConfig();
  Object.assign(SETUP, cfg.setup || {});

  const { Engine, Plan, Track } = loadEngine();
  const companies = readJSON("data/companies.json").companies || {};
  const prices = readJSON("data/prices.json");
  const macro = exists("data/macro.json") ? readJSON("data/macro.json") : null;
  const track = exists("data/track.json") ? readJSON("data/track.json") : null;

  // ---- stato ----
  let S = emptyState(today);
  if (exists(OUT) && !reset) {
    try {
      const prev = readJSON(OUT);
      if (prev && prev.positions && Array.isArray(prev.trades)) S = prev;
    } catch (e) {
      throw new Error(`${OUT} illeggibile — mettilo da parte a mano prima di rigenerarlo`);
    }
  } else if (exists(OUT) && reset) {
    const bak = D(OUT).replace(/\.json$/, `.${Date.now()}.json`);
    fs.renameSync(D(OUT), bak);
    console.log(`Vecchio portafoglio archiviato in ${path.basename(bak)}`);
  }
  S.setup = SETUP;

  // Una giornata già eseguita non si rifà: ripetere le operazioni
  // raddoppierebbe le commissioni e falserebbe la curva.
  if (S.equity.some(e => e.d === today)) {
    console.log(`Il ${today} è già stato eseguito (${S.trades.filter(t => t.d === today).length} operazioni). Nulla da fare.`);
    return;
  }

  const model = fingerprint();
  if (S.model && S.model !== model) {
    console.log(`⚠  Le regole sono cambiate (${S.model} → ${model}).`);
    console.log("   Le operazioni precedenti restano ma vengono da una strategia diversa:");
    console.log("   per una misura pulita conviene ripartire da zero (--reset).");
  }
  S.model = model;

  // ---- contesto del piano (identico a quello del sito) ----
  const stance = Plan.stance(macro);
  const horizon = Plan.horizon(track ? Track.analyse(track) : null, Plan.DEFAULTS);

  const fxOf = t => {
    const c = companies[t];
    return c && isNum(c.eurRate) && c.eurRate > 0 ? c.eurRate : 1;
  };
  const pxOf = t => {
    const c = companies[t];
    return c && isNum(c.price) && c.price > 0 ? c.price : NaN;
  };
  const invested = () => Object.entries(S.positions)
    .reduce((s, [t, p]) => s + p.shares * (pxOf(t) || 0) * fxOf(t), 0);

  // Si rischia l'1% del patrimonio DI OGGI, non di quello di partenza: dopo un
  // anno in guadagno il capitale iniziale non descrive più niente, e dopo un
  // anno in perdita farebbe rischiare più di quanto si ha.
  const nav0 = S.cash + invested();
  const prefs = Object.assign({}, Plan.DEFAULTS, { capital: nav0 }, cfg.prefs || {});
  S.prefs = prefs;

  const benchUS = Plan.benchSeries(prices, "US");
  const benchEU = Plan.benchSeries(prices, "EU");

  const plans = {};
  for (const [t, c] of Object.entries(companies)) {
    try {
      const D = Engine.computeAll(c, {});
      const s = Plan.series(prices, t);
      plans[t] = Plan.build({
        D, key: t, scenarios: Engine.dcfScenarios(D),
        tech: s ? Plan.tech(s, c._cc === "US" ? benchUS : benchEU) : null,
        stance, horizon, prefs,
      });
    } catch (e) { /* società non calcolabile: resta fuori dall'universo operativo */ }
  }

  // ---- benchmark: equipesato dell'universo, giorno su giorno ----
  // Si costruisce dai prezzi di ieri memorizzati nello stato: è l'unico modo
  // di averlo incrementale senza ricostruire il passato.
  const todayPrices = {};
  for (const t of Object.keys(companies)) { const p = pxOf(t); if (isNum(p)) todayPrices[t] = p; }
  let benchRet = 0, benchN = 0;
  for (const [t, p1] of Object.entries(todayPrices)) {
    const p0 = S.lastPrices[t];
    if (isNum(p0) && p0 > 0) { benchRet += p1 / p0 - 1; benchN++; }
  }
  benchRet = benchN >= 5 ? benchRet / benchN : 0;
  S.benchIndex = (S.benchIndex || 100) * (1 + benchRet);

  // ------------------------------------------------------------
  // Esecuzione
  // ------------------------------------------------------------
  const log = [];
  const fx = fxOf;
  const trade = (t, side, sh, px, why, tag) => {
    const f = fx(t), gross = sh * px * f, cost = fee(gross);
    if (side === "buy") S.cash -= gross + cost; else S.cash += gross - cost;
    // la motivazione si salva in ENTRAMBE le lingue: il sito è in inglese,
    // il log di questo job lo legge chi lo lancia a mano, in italiano
    const rec = { d: today, t, side, tag, sh: r4(sh), px: r4(px), ccy: companies[t].currency,
                  eur: r2(gross), fee: r2(cost), why: why.en, whyIt: why.it };
    S.trades.push(rec);
    log.push(`${side === "buy" ? "COMPRA" : "VENDE"} ${t} ${sh.toFixed(2)} @ ${px.toFixed(2)} (${tag}) — ${why.it}`);
    return rec;
  };

  const sellAll = (t, why, tag) => {
    const pos = S.positions[t], px = pxOf(t);
    if (!pos || !isNum(px)) return;
    trade(t, "sell", pos.shares, px, why, tag);
    const proceeds = pos.shares * px * fx(t);
    pos.closed = { d: today, px: r4(px), pnl: r2(proceeds - pos.costEur) };
    S.closed = S.closed || [];
    S.closed.push(Object.assign({ t }, pos));
    delete S.positions[t];
    S.coolOff = S.coolOff || {};
    S.coolOff[t] = today;                     // quarantena: vedi nota 7 in testa
  };
  const sellPart = (t, frac, why, tag) => {
    const pos = S.positions[t], px = pxOf(t);
    if (!pos || !isNum(px)) return;
    const sh = pos.shares * frac;
    trade(t, "sell", sh, px, why, tag);
    // il costo si riduce in proporzione: quello che resta conserva il prezzo medio
    pos.costEur *= 1 - frac;
    pos.shares -= sh;
  };
  const buy = (t, eur, tag, why, frozen) => {
    const px = pxOf(t), f = fx(t);
    if (!isNum(px) || eur < SETUP.minTicket) return false;
    const cost = fee(eur);
    if (S.cash < eur + cost) return false;
    const sh = eur / (px * f);
    trade(t, "buy", sh, px, why, tag);
    const pos = S.positions[t] || (S.positions[t] = {
      shares: 0, costEur: 0, tranches: [], trimmed: false, opened: today, plan: frozen,
    });
    pos.shares += sh;
    pos.costEur += eur;
    pos.tranches.push({ d: today, sh: r4(sh), px: r4(px), eur: r2(eur) });
    return true;
  };

  // ---------- 1-2. POSIZIONI APERTE: uscite, alleggerimenti, aggiunte ----------
  // La decisione NON si prende qui: la prende Plan.positionAction, la stessa
  // funzione che il sito usa per mostrare cosa succederà. Qui si esegue e basta.
  for (const t of Object.keys(S.positions)) {
    const pos = S.positions[t], px = pxOf(t);
    if (!isNum(px)) continue;
    const a = Plan.positionAction({
      pos, live: plans[t], price: px, prefs, horizon, today,
      costPerShare: pos.shares > 0 ? pos.costEur / (pos.shares * fxOf(t)) : NaN,
    });
    if (a.act === "exit") sellAll(t, a, a.tag);
    else if (a.act === "trim") { sellPart(t, a.frac, a, a.tag); S.positions[t].trimmed = true; }
    else if (a.act === "add") buy(t, pos.plan.size * a.tranche.weight, a.tag, a, pos.plan);
  }

  // ---------- 3. NUOVE POSIZIONI ----------
  const expo = [1.0, 0.80, 0.55, 0.30][stance.level];
  let budget = nav0 * expo - invested();

  const coolOff = S.coolOff || {};
  const inQuarantine = t => {
    const d = coolOff[t];
    if (!d) return false;
    return Math.round((Date.parse(today) - Date.parse(d)) / 86400000) < SETUP.coolOffDays;
  };
  const candidates = Plan.sortPlans(Object.values(plans)
    .filter(p => p.ok && p.status.key === "buy" && !S.positions[p.key] && !inQuarantine(p.key)));
  for (const pl of candidates) {
    if (Object.keys(S.positions).length >= SETUP.maxPositions) break;
    if (budget < SETUP.minTicket) break;
    const want = Math.min(pl.size.value, budget, nav0 * prefs.maxWeight);
    const first = pl.tranches[0];
    const ticket = want * first.weight;
    // i livelli si congelano qui: da adesso la posizione ha il SUO piano
    const frozen = {
      stop: pl.stop.price, t1: pl.targets.t1.price, t2: pl.targets.t2.price,
      zone: { high: pl.zone.high, low: pl.zone.low }, size: want, entry: pl.entryRef,
      tranches: pl.tranches.map(x => ({ n: x.n, price: x.price, weight: x.weight })),
      rating: pl.rating, fair: pl.fair, rr: pl.rr, horizonMonths: horizon.months, d: today,
    };
    const why = {
      it: `prezzo dentro la zona di acquisto · rating ${pl.rating.toFixed(1)}, rendimento/rischio ${pl.rr.toFixed(1)}×, upside ${(pl.upside * 100).toFixed(0)}%`,
      en: `price inside the buy zone · rating ${pl.rating.toFixed(1)}, reward/risk ${pl.rr.toFixed(1)}×, upside ${(pl.upside * 100).toFixed(0)}%`,
    };
    if (buy(pl.key, ticket, "tranche 1", why, frozen)) {
      budget -= ticket;
    }
  }

  // ---------- 4. chiusura della giornata ----------
  const inv = invested();
  const nav = S.cash + inv;
  S.equity.push({
    d: today, nav: r2(nav), cash: r2(S.cash), invested: r2(inv),
    bench: r2(S.benchIndex), n: Object.keys(S.positions).length,
  });
  for (const [t, d] of Object.entries(S.coolOff || {}))
    if (Math.round((Date.parse(today) - Date.parse(d)) / 86400000) >= SETUP.coolOffDays) delete S.coolOff[t];
  S.lastPrices = todayPrices;
  S.updatedAt = new Date().toISOString();
  S.today = log;
  S.horizon = horizon;
  S.stance = { level: stance.level, score: stance.score, en: stance.stance.en, it: stance.stance.it, expo };

  // ---------- resoconto ----------
  const first = S.equity[0];
  const tr = nav / S.capital0 - 1;
  const bh = S.benchIndex / 100 - 1;
  console.log(`Portafoglio automatico — ${today}`);
  console.log(`  operazioni oggi: ${log.length || "nessuna"}`);
  log.forEach(l => console.log("   · " + l));
  console.log(`  posizioni: ${Object.keys(S.positions).length} · liquidità ${S.cash.toFixed(0)} € · investito ${inv.toFixed(0)} €`);
  console.log(`  valore: ${nav.toFixed(0)} € (${(tr * 100).toFixed(2)}% dal ${S.startedAt}) · universo equipesato ${(bh * 100).toFixed(2)}%`);
  console.log(`  giorni registrati: ${S.equity.length}`);

  if (dry) { console.log("(--dry-run: nessun file scritto)"); return; }

  fs.writeFileSync(D(OUT), JSON.stringify(S), "utf8");
  fs.writeFileSync(D(OUT_JS),
    "/* Generato da build/portfolio.js — portafoglio automatico (per file://). Non modificare a mano. */\n" +
    "window.TQ_PORTFOLIO = " + JSON.stringify(S) + ";\n", "utf8");
  console.log(`✅ Scritto ${OUT}`);
  console.log(`   e ${OUT_JS}`);
}

try {
  main();
} catch (e) {
  console.error(`✗ portfolio.js: ${e.message}`);
  process.exit(1);
}
