#!/usr/bin/env node
/* ============================================================
   Aequm — Test del piano operativo (js/plan.js)
   ------------------------------------------------------------
   Gira su TUTTE le società reali e verifica le invarianti che un
   piano non può violare: la zona sta sotto il fair value, lo stop
   sta sotto la zona, i target stanno sopra, il rischio per
   posizione non supera il budget dichiarato, il rapporto
   rendimento/rischio è coerente con i livelli.

   Un piano che le violasse mostrerebbe all'utente livelli
   impossibili — comprare sopra il target, uno stop sopra
   l'ingresso — quindi qui si fallisce, non si avvisa.

   Uso:  node build/test_plan.js  [--verbose]
   ============================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

// ---- caricamento del motore del sito (stessa tecnica di build/track.js) ----
function load() {
  const src = ["js/data.js", "js/engine.js", "js/track.js", "js/plan.js"]
    .map(f => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n;\n") +
    "\n;globalThis.__E = Engine;\n";
  // plan.js e track.js si agganciano a `window` quando esiste (come nel browser),
  // mentre engine.js resta un const di primo livello: vanno letti da due posti.
  const ctx = { window: {}, console, module: undefined };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: "bundle.js" });
  return { Engine: ctx.__E, Plan: ctx.window.Plan, Track: ctx.window.Track };
}

const { Engine, Plan, Track } = load();
const verbose = process.argv.includes("--verbose");

const companies = read("data/companies.json").companies;
const prices = fs.existsSync(path.join(ROOT, "data/prices.json")) ? read("data/prices.json") : null;
const macro = fs.existsSync(path.join(ROOT, "data/macro.json")) ? read("data/macro.json") : null;
const track = fs.existsSync(path.join(ROOT, "data/track.json")) ? read("data/track.json") : null;

if (!prices) { console.error("✗ manca data/prices.json — esegui build/prices.py"); process.exit(1); }

const st = Plan.stance(macro);
const H = Plan.horizon(track ? Track.analyse(track) : null, Plan.DEFAULTS);
const benchUS = Plan.benchSeries(prices, "US");
const benchEU = Plan.benchSeries(prices, "EU");

console.log(`Macro: ${st.stance.it} (score ${st.score}) · size ×${st.stance.size} · MoS ${st.stance.mos >= 0 ? "+" : ""}${(st.stance.mos * 100).toFixed(0)}pp`);
console.log(`Orizzonte: ${H.months} mesi — ${H.it}\n`);

const errors = [];
const plans = [];
let noSeries = 0;

for (const [tk, c] of Object.entries(companies)) {
  let D, S;
  try {
    D = Engine.computeAll(c, {});
    S = Engine.dcfScenarios(D);
  } catch (e) {
    errors.push(`${tk}: computeAll è andato in eccezione — ${e.message}`);
    continue;
  }
  const s = Plan.series(prices, tk);
  if (!s) noSeries++;
  const T = s ? Plan.tech(s, (c._cc === "US" ? benchUS : benchEU)) : null;

  let p;
  try {
    p = Plan.build({ D, key: tk, scenarios: S, tech: T, stance: st, horizon: H });
  } catch (e) {
    errors.push(`${tk}: Plan.build è andato in eccezione — ${e.message}`);
    continue;
  }
  plans.push(p);

  // ---------------- invarianti ----------------
  const E = m => errors.push(`${tk}: ${m}`);
  if (!p.zone) continue;                                  // piano non calcolabile: già dichiarato

  if (!(p.zone.high > p.zone.low)) E(`zona rovesciata: alto ${p.zone.high} ≤ basso ${p.zone.low}`);
  if (!(p.zone.high < p.fair)) E(`la zona di acquisto (${p.zone.high.toFixed(2)}) non è sotto il fair value (${p.fair.toFixed(2)})`);
  if (!(p.stop.price < p.zone.low)) E(`stop ${p.stop.price.toFixed(2)} non sotto la tranche più bassa ${p.zone.low.toFixed(2)}`);
  if (!(p.stop.price > 0)) E(`stop negativo o nullo: ${p.stop.price}`);
  if (!(p.targets.t1.price > p.entryRef)) E(`primo target ${p.targets.t1.price.toFixed(2)} non sopra il carico medio ${p.entryRef.toFixed(2)}`);
  if (!(p.targets.t2.price > p.targets.t1.price)) E(`secondo target non sopra il primo`);
  if (!(p.entryRef <= p.zone.high && p.entryRef >= p.zone.low)) E(`carico medio fuori dalla zona`);

  const stopDist = (p.entryRef - p.stop.price) / p.entryRef;
  if (stopDist > Plan.DEFAULTS.maxStopDist + 1e-9) E(`stop al ${(stopDist * 100).toFixed(1)}%, oltre il tetto del ${(Plan.DEFAULTS.maxStopDist * 100)}%`);

  // il rischio effettivo (azioni × distanza dallo stop, riportato in euro)
  // non può superare il budget dichiarato
  const risk = p.size.shares * (p.entryRef - p.stop.price) * p.size.fx;
  if (risk > Plan.DEFAULTS.capital * Plan.DEFAULTS.riskPct * 1.001)
    E(`rischio ${risk.toFixed(0)} oltre il budget ${(Plan.DEFAULTS.capital * Plan.DEFAULTS.riskPct).toFixed(0)}`);
  if (p.size.weight > Plan.DEFAULTS.maxWeight + 1e-9)
    E(`peso ${(p.size.weight * 100).toFixed(1)}% oltre il tetto del ${(Plan.DEFAULTS.maxWeight * 100)}%`);

  const rrCheck = (p.targets.t1.price - p.entryRef) / (p.entryRef - p.stop.price);
  if (Math.abs(rrCheck - p.rr) > 1e-6) E(`rr incoerente coi livelli: ${p.rr} vs ${rrCheck}`);

  if (p.mos < Plan.DEFAULTS.mosMin - 1e-9 || p.mos > Plan.DEFAULTS.mosMax + 1e-9)
    E(`margine di sicurezza fuori scala: ${(p.mos * 100).toFixed(1)}%`);

  // le tranche devono scendere e sommare a 1
  const wsum = p.tranches.reduce((s, t) => s + t.weight, 0);
  if (Math.abs(wsum - 1) > 1e-9) E(`i pesi delle tranche sommano a ${wsum}`);
  for (let i = 1; i < p.tranches.length; i++)
    if (!(p.tranches[i].price < p.tranches[i - 1].price)) E(`tranche ${i + 1} non sotto la ${i}`);
}

// ---------------- riepilogo ----------------
const byStatus = {};
for (const p of plans) byStatus[p.status.key] = (byStatus[p.status.key] || 0) + 1;
console.log("Stati:", Object.entries(byStatus).map(([k, v]) => `${k} ${v}`).join(" · "));
console.log(`Società: ${plans.length} · senza storico prezzi: ${noSeries}`);

const actionable = Plan.sortPlans(plans.filter(p => ["buy", "confirm"].includes(p.status.key)));
if (actionable.length) {
  console.log(`\nPronti o quasi (${actionable.length}):`);
  for (const p of actionable.slice(0, 15)) {
    console.log(`  ${p.ticker.padEnd(10)} r${p.rating.toFixed(1)} · ${p.status.it.padEnd(34)}` +
      ` zona ${p.zone.low.toFixed(1)}-${p.zone.high.toFixed(1)} · px ${p.price.toFixed(1)}` +
      ` · stop ${p.stop.price.toFixed(1)} · T1 ${p.targets.t1.price.toFixed(1)} · rr ${p.rr.toFixed(1)}`);
  }
}
if (verbose) {
  const waiting = Plan.sortPlans(plans.filter(p => p.status.key === "wait" && p.ok));
  console.log(`\nIn attesa che il prezzo scenda nella zona (${waiting.length}), i 10 più vicini:`);
  waiting.sort((a, b) => (b.zone.high / b.price) - (a.zone.high / a.price)).slice(0, 10).forEach(p => {
    console.log(`  ${p.ticker.padEnd(10)} r${p.rating.toFixed(1)} · px ${p.price.toFixed(1)} → zona ${p.zone.high.toFixed(1)} (${((p.zone.high / p.price - 1) * 100).toFixed(1)}%) · rr ${p.rr.toFixed(1)}`);
  });
}

if (errors.length) {
  console.log(`\n✗ ${errors.length} violazioni:`);
  errors.slice(0, 40).forEach(e => console.log("   " + e));
  process.exit(1);
}
console.log("\n✅ Tutte le invarianti rispettate.");
