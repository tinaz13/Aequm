#!/usr/bin/env node
/* ============================================================
   Aequm — Track record: istantanea giornaliera del modello
   ------------------------------------------------------------
   Registra, ogni giorno, che cosa il modello STAVA dicendo:
   per ogni società prezzo, rating e target price. Confrontando
   un'istantanea con quelle successive si misura, a posteriori,
   quanto l'analisi ci prende (vedi js/track.js per le statistiche).

   PERCHÉ IN NODE E NON IN PYTHON: le formule del modello vivono
   in js/engine.js e girano nel browser. Riusarle qui — invece di
   riscriverle in Python — garantisce che il rating registrato sia
   ESATTAMENTE quello mostrato dal sito, oggi e fra un anno.

   Il rating registrato è sempre quello AUTOMATICO del modello:
   gli override manuali dell'analista (localStorage del browser)
   non entrano nello storico, altrimenti non sarebbe riproducibile.

   Uso:
       node build/track.js              # aggiunge l'istantanea di oggi
       node build/track.js --date 2026-07-28
       node build/track.js --dry-run    # calcola e stampa, non scrive
   ============================================================ */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "data", "companies.json");
// data.js definisce le costanti del metodo (BUSINESS_CRITERIA, QUALITATIVE_QUESTIONS…)
// che engine.js usa: vanno caricate insieme, vedi loadEngine().
const ENGINE_SRC = [path.join(ROOT, "js", "data.js"), path.join(ROOT, "js", "engine.js")];
const OUT = path.join(ROOT, "data", "track.json");
const OUT_JS = path.join(ROOT, "js", "track-data.js");

// ------------------------------------------------------------
// Carica il motore del sito in un contesto isolato.
// I file vanno concatenati in UN solo script: i `const` di primo
// livello (BUSINESS_CRITERIA in data.js, Engine in engine.js) non
// diventano proprietà del contesto e non sarebbero visibili fra
// script separati. In coda si esporta Engine esplicitamente.
// ------------------------------------------------------------
function loadEngine() {
  const src = ENGINE_SRC.map(f => fs.readFileSync(f, "utf8")).join("\n;\n") +
    "\n;globalThis.__Engine = Engine;\n";
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: "engine-bundle.js" });
  if (!ctx.__Engine || typeof ctx.__Engine.computeAll !== "function") {
    throw new Error("js/engine.js caricato ma Engine.computeAll non trovato");
  }
  return ctx.__Engine;
}

const num = (v, d) => (typeof v === "number" && isFinite(v) ? Number(v.toFixed(d)) : null);

// Impronta del motore: se le formule cambiano, le istantanee prima e dopo
// non sono più confrontabili fra loro. Registrarla rende la cosa visibile
// invece che silenziosa — un track record che mescola due modelli diversi
// non misura niente.
function engineFingerprint() {
  const src = ENGINE_SRC.map(f => fs.readFileSync(f, "utf8")).join("");
  return require("crypto").createHash("sha256").update(src).digest("hex").slice(0, 12);
}

function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const dIdx = args.indexOf("--date");
  const today = dIdx >= 0 && args[dIdx + 1] ? args[dIdx + 1] : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error(`Data non valida: ${today}`);

  if (!fs.existsSync(DATA)) throw new Error(`Manca ${DATA}: esegui prima build/build.py`);
  const companies = JSON.parse(fs.readFileSync(DATA, "utf8")).companies || {};
  const Engine = loadEngine();

  // ---- istantanea di oggi ----
  const rows = {};
  let ok = 0, ko = 0;
  for (const [t, c] of Object.entries(companies)) {
    try {
      const s = Engine.computeAll(c, {}).synth;       // {} = nessun override manuale
      const price = c.price;
      if (!isFinite(price) || price <= 0 || !isFinite(s.finalScore)) { ko++; continue; }
      // [prezzo, rating 0-10, target price medio]  ·  target null se nessun metodo è rilevante
      rows[t] = [num(price, 4), num(s.finalScore, 2), num(s.avgTarget, 4)];
      ok++;
    } catch (e) {
      ko++;
    }
  }
  if (!ok) throw new Error("Nessuna società calcolata: istantanea non scritta");

  // ---- storico esistente ----
  let track = { schema: 1, startedAt: today, updatedAt: null, currency: {}, snapshots: [] };
  if (fs.existsSync(OUT)) {
    try {
      const prev = JSON.parse(fs.readFileSync(OUT, "utf8"));
      if (prev && Array.isArray(prev.snapshots)) track = prev;
    } catch (e) {
      // file corrotto: NON si sovrascrive lo storico alla cieca
      throw new Error(`${OUT} illeggibile — mettilo da parte a mano prima di rigenerarlo`);
    }
  }

  // valuta per ticker: serve al sito per etichettare i prezzi anche se
  // una società esce dall'universo e sparisce da companies.json
  for (const [t, c] of Object.entries(companies)) if (c.currency) track.currency[t] = c.currency;

  // idempotente: rilanciarlo nello stesso giorno sostituisce l'istantanea
  const model = engineFingerprint();
  const prevModel = track.snapshots.length
    ? track.snapshots[track.snapshots.length - 1].m : model;
  if (prevModel && prevModel !== model) {
    console.log(`⚠  Il motore è cambiato (${prevModel} → ${model}).`);
    console.log("   Le istantanee precedenti restano, ma sono state calcolate con");
    console.log("   formule diverse: per un track record pulito conviene ripartire");
    console.log("   da zero (rimuovi data/track.json) invece di mescolare i modelli.");
  }
  const i = track.snapshots.findIndex(s => s.d === today);
  const snap = { d: today, m: model, rows };
  if (i >= 0) track.snapshots[i] = snap; else track.snapshots.push(snap);
  track.snapshots.sort((a, b) => a.d.localeCompare(b.d));
  track.startedAt = track.snapshots[0].d;
  track.updatedAt = new Date().toISOString();
  track.schema = 1;

  const span = Math.round(
    (Date.parse(track.snapshots[track.snapshots.length - 1].d) - Date.parse(track.startedAt)) / 86400000);
  console.log(`Istantanea ${today}: ${ok} società registrate${ko ? ` · ${ko} scartate` : ""}`);
  console.log(`Storico: ${track.snapshots.length} istantanee su ${span} giorni (dal ${track.startedAt})`);

  if (dry) { console.log("(--dry-run: nessun file scritto)"); return; }

  fs.writeFileSync(OUT, JSON.stringify(track), "utf8");
  // versione incorporabile via <script>, come companies-data.js (per file://)
  fs.writeFileSync(OUT_JS,
    "/* Generato da build/track.js — storico del modello (per file://). Non modificare a mano. */\n" +
    "window.TQ_TRACK = " + JSON.stringify(track) + ";\n", "utf8");
  console.log(`✅ Scritto ${OUT}`);
  console.log(`   e ${OUT_JS}`);
}

try {
  main();
} catch (e) {
  console.error(`✗ track.js: ${e.message}`);
  process.exit(1);
}
