#!/usr/bin/env node
/* ============================================================
   Aequm — Prova a freddo del report PDF
   ------------------------------------------------------------
   Genera il PDF di OGNI società senza aprire il browser, e dice
   quali falliscono e perché.

   Serve perché `node --check` non basta: verifica la sintassi, non
   l'esecuzione. Una variabile rimasta senza definizione dentro un
   ramo che si percorre solo su certe società passa il check e poi
   lancia a runtime — e in app.js il clic sul PDF è dentro un
   try/catch, quindi l'errore finisce in console e il pulsante
   sembra semplicemente morto. È esattamente così che è passato
   inosservato un `s.matrixScore` con `s` mai dichiarato.

   Gira su tutte le società proprio perché i rami che contano sono
   quelli rari: la società in cassa netta, quella senza debito a
   breve, quella con un driver escluso, quella per cui nessun
   metodo di valutazione sopravvive al test di rilevanza.

   USO:
       node build/test_report.js              # tutte, solo il verdetto
       node build/test_report.js AAPL         # una, e scrive il PDF
       node build/test_report.js AAPL out.pdf # una, in un file scelto
   ============================================================ */
"use strict";

const fs = require("fs");
const vm = require("vm");
const path = require("path");

const ROOT = path.join(__dirname, "..");

// ---------- DOM finto ----------
// Il report non tocca il DOM, ma i18n.js sì: gli si dà abbastanza
// superficie da caricarsi senza esplodere, e nulla di più.
const stub = () => ({
  className: "", innerHTML: "", textContent: "", style: {}, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  appendChild() {}, remove() {}, setAttribute() {}, getAttribute: () => null,
  addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
});
const win = {
  TQ_LOCALE: "en-GB", TQ_LANG: "en",
  addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  location: { hash: "", href: "http://localhost/", search: "" },
  history: { replaceState() {} },
  navigator: { language: "en-GB" },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
  requestAnimationFrame() {},
};
win.window = win;
win.document = {
  documentElement: stub(), body: stub(), head: stub(),
  createElement: stub, createTextNode: stub,
  querySelector: () => null, querySelectorAll: () => [],
  getElementById: () => null, addEventListener() {},
  readyState: "complete",
};

const ctx = vm.createContext(win);
ctx.globalThis = ctx;
ctx.console = console;

function load(rel, optional) {
  const file = path.join(ROOT, rel);
  try {
    vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: rel });
  } catch (e) {
    if (optional) { console.warn("  (" + rel + " non caricato: " + e.message + ")"); return; }
    console.error("✗ " + rel + " non si carica: " + e.message);
    process.exit(1);
  }
}

load("js/i18n.js", true);          // solo per le etichette tradotte
load("js/data.js");
load("js/companies-data.js");
load("js/pdf.js");
load("js/engine.js");
load("js/report.js");

// Il lavoro va fatto DENTRO il contesto: `const COMPANIES` di data.js
// vive nell'ambiente lessicale globale del contesto e non diventa una
// proprietà dell'oggetto, quindi da fuori non si vede.
vm.runInContext(`
  if (window.TQ_DATA && window.TQ_DATA.companies) {
    Object.keys(COMPANIES).forEach(k => delete COMPANIES[k]);
    Object.assign(COMPANIES, window.TQ_DATA.companies);
  }
  window.__tickers = Object.keys(COMPANIES);
  window.__run = function (t) {
    const D = Engine.computeAll(COMPANIES[t], {});
    return window.TQ_reportDoc(D).bytes();
  };
`, ctx);

if (typeof ctx.window.TQ_reportDoc !== "function") {
  console.error("✗ js/report.js non espone TQ_reportDoc: il pulsante PDF non può funzionare.");
  process.exit(1);
}

const only = process.argv[2];
const outArg = process.argv[3];
const tickers = only ? [only] : ctx.window.__tickers;

if (only && !ctx.window.__tickers.includes(only)) {
  console.error("✗ ticker sconosciuto: " + only);
  process.exit(1);
}

let ok = 0;
const bad = [];
let sample = null, sampleT = null;

for (const t of tickers) {
  try {
    const bytes = ctx.window.__run(t);
    if (!bytes || !bytes.length) throw new Error("PDF vuoto");
    ok++;
    if (!sample) { sample = bytes; sampleT = t; }
  } catch (e) {
    bad.push({ t, msg: (e && e.message) || String(e) });
  }
}

// Un PDF su disco quando se ne chiede una sola: serve per guardarlo.
if (only && sample) {
  const out = outArg || path.join(ROOT, "Aequm-" + sampleT + "-test.pdf");
  fs.writeFileSync(out, Buffer.from(sample));
  console.log("PDF scritto: " + out + " (" + Math.round(sample.length / 1024) + " KB)");
}

console.log("");
console.log("Report generati: " + ok + " su " + tickers.length);
if (bad.length) {
  console.log("");
  console.log("FALLITI (" + bad.length + "):");
  // stessi errori raggruppati: di solito è un difetto solo che colpisce
  // tutte le società che passano per quel ramo
  const byMsg = {};
  for (const b of bad) (byMsg[b.msg] = byMsg[b.msg] || []).push(b.t);
  for (const msg of Object.keys(byMsg)) {
    const who = byMsg[msg];
    console.log("  " + msg);
    console.log("    " + who.slice(0, 12).join(", ") + (who.length > 12 ? " … (" + who.length + ")" : ""));
  }
  process.exit(1);
}
console.log("Nessun errore.");
