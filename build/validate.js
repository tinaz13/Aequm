#!/usr/bin/env node
/* ============================================================
   Aequm — Validazione strutturale dell'universo
   ------------------------------------------------------------
   Gira dopo build.py, su tutte le società, e verifica una serie
   di invarianti: cose che, se il modello e i dati sono sani, NON
   possono succedere. Serve a non dover controllare le schede una
   per una — e a non scoprire un difetto solo perché per caso si
   guardava proprio quella società.

   Ogni controllo ha una gravità:
     ERRORE   — impossibile per costruzione. Se compare, il numero
                pubblicato è sbagliato: il build va considerato
                fallito (uscita 1).
     SOSPETTO — possibile ma implausibile. Non blocca, ma va letto:
                è la lista da cui sono usciti quasi tutti i difetti
                trovati finora (azioni di Meta, volatilità di
                Boeing, multipli negativi di JP Morgan, capex di
                Oracle, captive finance di Volkswagen).

   USO:
       node build/validate.js              # report completo
       node build/validate.js --quiet      # solo il riepilogo
   ============================================================ */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const QUIET = process.argv.includes("--quiet");

// ---- caricamento di dati e motore ----
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, "data/companies.json"), "utf8"));
const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "js/data.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "js/engine.js"), "utf8") + "\n;globalThis.__E = Engine;", ctx);
const Engine = ctx.__E;
const COMPANIES = DATA.companies;

// ---- raccolta dei rilievi ----
const rilievi = [];
let controlli = 0;
function verifica(gravita, ticker, regola, condizione, dettaglio) {
  controlli++;
  if (condizione) return true;
  rilievi.push({ gravita, ticker, regola, dettaglio: dettaglio == null ? "" : String(dettaglio) });
  return false;
}
const ERR = (t, r, c, d) => verifica("ERRORE", t, r, c, d);
const SOS = (t, r, c, d) => verifica("SOSPETTO", t, r, c, d);

const num = v => typeof v === "number" && isFinite(v);
const tutti = (a, f) => Array.isArray(a) && a.every(f);
const pct = v => (v * 100).toFixed(1) + "%";
const arr = a => "[" + a.map(x => (num(x) ? Math.round(x) : String(x))).join(", ") + "]";

// ============================================================
// 1 · DATI DI INPUT — quello che arriva dal download
// ============================================================
function controllaInput(t, c) {
  const f = c.fin, i2 = 2;

  ERR(t, "prezzo positivo", num(c.price) && c.price > 0, c.price);
  ERR(t, "numero di azioni positivo", num(c.shares) && c.shares > 0, c.shares);
  ERR(t, "sei esercizi di ricavi positivi", tutti(f.revenues, x => num(x) && x > 0), arr(f.revenues));
  ERR(t, "esercizi consecutivi", c.years[1] === c.years[0] + 1 && c.years[2] === c.years[1] + 1, c.years);
  ERR(t, "stime consecutive all'ultimo consuntivo",
    c.estYears[0] === c.years[2] + 1 && c.estYears[2] === c.years[2] + 3, c.estYears);

  // Il conteggio delle azioni è la fonte di errore più insidiosa: sbagliarlo
  // sposta ogni target price della stessa percentuale, senza che nulla sembri
  // strano. Meta contava le sole azioni di Classe A: −13% su tutto.
  const sh = c.sharesHist && c.sharesHist[2];
  if (num(sh) && sh > 0) {
    const r = c.shares / sh;
    SOS(t, "azioni correnti vicine all'ultimo dato storico", r > 0.80 && r < 1.20,
      `${c.shares.toFixed(0)} vs ${sh.toFixed(0)} (${((r - 1) * 100).toFixed(1)}%)`);
  }
  ERR(t, "serie storica delle azioni coerente",
    !c.sharesHist || c.sharesHist.every(x => num(x) && x > 0 && x / c.shares < 4 && x / c.shares > 0.25),
    arr(c.sharesHist || []));

  // segni delle voci di bilancio
  ERR(t, "capex non positive", tutti(f.capex, x => num(x) && x <= 0), arr(f.capex));
  ERR(t, "dividendi non positivi", tutti(f.dividends, x => num(x) && x <= 0), arr(f.dividends));
  ERR(t, "oneri finanziari non positivi", tutti(f.grossFinExp, x => num(x) && x <= 0), arr(f.grossFinExp));
  ERR(t, "debiti e liquidità non negativi",
    tutti(f.stDebt, x => x >= 0) && tutti(f.ltDebt, x => x >= 0) &&
    tutti(f.cash, x => x >= 0) && tutti(f.stInv, x => x >= 0),
    `ltDebt ${arr(f.ltDebt)}`);

  // gerarchia del conto economico
  for (let i = 0; i < 6; i++) {
    ERR(t, "Ebit non superiore all'Ebitda", f.ebit[i] <= f.ebitda[i] + 1e-6,
      `anno ${i}: ebit ${Math.round(f.ebit[i])} > ebitda ${Math.round(f.ebitda[i])}`);
    SOS(t, "Ebitda non superiore ai ricavi", f.ebitda[i] <= f.revenues[i] * 1.05,
      `anno ${i}: ebitda ${Math.round(f.ebitda[i])} su ricavi ${Math.round(f.revenues[i])}`);
  }

  ERR(t, "cambio in euro disponibile", c.eurRate == null || (num(c.eurRate) && c.eurRate > 0), c.eurRate);
  ERR(t, "multipli storici non negativi",
    Object.values(c.mult5 || {}).every(x => num(x) && x >= 0) &&
    Object.values(c.mult3 || {}).every(x => num(x) && x >= 0));
  ERR(t, "al più sei comparabili", (c.peers || []).length <= 6, (c.peers || []).length);
  ERR(t, "comparabili con crescita finita",
    (c.peers || []).every(p => num(p.revCagr) && num(p.ebitdaCagr) && num(p.epsCagr)));
}

// ============================================================
// 2 · PROFILI E RATING — le scale del metodo
// ============================================================
function controllaProfili(t, R) {
  for (const s of R.bp.scores) {
    ERR(t, `driver «${s.key}» dentro la sua scala`,
      s.excluded || (Number.isInteger(s.score) && s.score >= 0 && s.score <= s.max), s.score);
  }
  // slide 38: la media ribilanciata sta fra 0 e 6,7
  ERR(t, "media del profilo di business fra 0 e 6,7",
    num(R.bp.media) && R.bp.media >= 0 && R.bp.media <= 6.7, R.bp.media);
  ERR(t, "almeno cinque driver di business valorizzati",
    R.bp.scores.filter(s => !s.excluded).length >= 5);

  for (const m of R.fp.metrics) {
    ERR(t, `metrica «${m.label}» fra 0 e 6`,
      num(m.score) && m.score >= 0 && m.score <= 6, m.score);
  }
  // slide 61: la media del profilo finanziario sta fra 0 e 6
  ERR(t, "media del profilo finanziario fra 0 e 6",
    num(R.fp.media) && R.fp.media >= 0 && R.fp.media <= 6, R.fp.media);

  ERR(t, "cella della matrice del rating esistente", !!R.matrix.cell, R.matrix.cell);
  ERR(t, "score della matrice fra 0 e 10",
    num(R.matrix.score) && R.matrix.score >= 0 && R.matrix.score <= 10, R.matrix.score);
  ERR(t, "rating finale fra 0 e 10",
    num(R.synth.finalScore) && R.synth.finalScore >= 0 && R.synth.finalScore <= 10, R.synth.finalScore);

  // qualitativo: ogni risposta deve stare fra quelle ammesse
  for (const it of R.qual.items) {
    ERR(t, `risposta qualitativa ${it.idx + 1} ammessa`,
      (it.values || []).includes(it.value), it.value);
  }
  ERR(t, "notch qualitativo = somma ÷ 3",
    Math.abs(R.qual.notch - R.qual.total / 3) < 1e-9);
}

// ============================================================
// 3 · LIQUIDITÀ
// ============================================================
function controllaLiquidita(t, R) {
  const L = R.liq;
  ERR(t, "fonti di liquidità non negative", L.fonti.every(x => num(x.v) && x.v >= 0),
    L.fonti.filter(x => x.v < 0).map(x => x.label).join(", "));
  ERR(t, "impieghi di liquidità non negativi", L.impieghi.every(x => num(x.v) && x.v >= 0),
    L.impieghi.filter(x => x.v < 0).map(x => x.label).join(", "));
  ERR(t, "notch di liquidità fra −1 e +1", [-1, 0, 1].includes(L.notch), L.notch);
  ERR(t, "indice di liquidità calcolabile o dichiarato",
    L.totImpieghi <= 0 || num(L.index), L.index);
}

// ============================================================
// 4 · WACC
// ============================================================
function controllaWacc(t, c, R) {
  const W = R.wacc, w = c.wacc;
  ERR(t, "beta positivo", num(W.blumeBeta) && W.blumeBeta > 0, W.blumeBeta);
  ERR(t, "costo dell'equity sopra il tasso privo di rischio", W.ke > w.rf, `ke ${pct(W.ke)} vs rf ${pct(w.rf)}`);
  ERR(t, "pesi di equity e debito che sommano a uno", Math.abs(W.eW + W.dW - 1) < 1e-9);
  ERR(t, "WACC positivo", num(W.wacc) && W.wacc > 0, W.wacc);
  ERR(t, "aliquota fiscale fra 0 e 60%", W.tax >= 0 && W.tax <= 0.60, pct(W.tax));
  // Un WACC sotto il risk-free è possibile (debito vecchio a cedola bassa: la
  // slide 31 mostra J&J allo 0,5%), ma non deve mai finire in un target price.
  ERR(t, "WACC sotto il risk-free mai in un target pubblicato",
    W.wacc >= w.rf || !num(R.synth.avgTarget),
    `wacc ${pct(W.wacc)} < rf ${pct(w.rf)} e pubblica ${R.synth.avgTarget}`);
}

// ============================================================
// 5 · DCF — la parte dove i difetti non si vedono a occhio
// ============================================================
function controllaDcf(t, c, R) {
  const d = R.dcf;
  if (!num(d.fair)) return;                       // già escluso a monte
  const Y = 10;

  ERR(t, "crescita perpetua sotto il tasso di sconto", d.g < R.wacc.wacc, `g ${pct(d.g)} vs wacc ${pct(R.wacc.wacc)}`);
  ERR(t, "tasso di reinvestimento fra 0 e 1",
    num(d.reinvestment) && d.reinvestment >= 0 && d.reinvestment < 1, d.reinvestment);
  ERR(t, "capex dell'ultimo anno non inferiori agli ammortamenti",
    -d.capex[Y - 1] >= d.da[Y - 1] - 1e-6,
    `capex ${Math.round(-d.capex[Y - 1])} vs D&A ${Math.round(d.da[Y - 1])}`);

  // LA VERIFICA CHIAVE, quella che il caso Oracle ha reso necessaria.
  // Il valore terminale presuppone che la società sia arrivata a regime: il
  // flusso dell'anno 11 deve essere quello dell'anno 10 cresciuto di g. Se fra
  // i due c'è un salto, le due fasi del modello stanno descrivendo due aziende
  // diverse, e il valore intrinseco non significa niente. Oracle passava da
  // −17.031 a +97.426.
  if (Math.abs(d.fcff[Y - 1]) > 1e-6) {
    const atteso = d.fcff[Y - 1] * (1 + d.g);
    const scarto = Math.abs(d.terminalFCFF - atteso) / Math.abs(atteso);
    ERR(t, "continuità fra l'ultimo flusso di piano e quello terminale", scarto <= 0.25,
      `FCFF anno 10 ${Math.round(d.fcff[Y - 1])} → terminale ${Math.round(d.terminalFCFF)} (atteso ${Math.round(atteso)})`);
  }

  // Se il valore terminale supera il 100% del totale, la prima fase vale meno
  // di zero: si sta pagando per dieci anni di distruzione di cassa e sperando
  // nell'undicesimo.
  const totale = d.pvTvGordon + d.dcfValue;
  if (num(totale) && totale !== 0) {
    SOS(t, "valore terminale non oltre il totale",
      d.pvTvGordon / totale <= 1.0, `${(d.pvTvGordon / totale * 100).toFixed(0)}% del valore`);
  }

  ERR(t, "fair value positivo se pubblicato",
    d.fair > 0 || !R.synth.targets.some(x => x.key === "dcf" && x.relevant), d.fair);
}

// ============================================================
// 6 · VALUTAZIONI E SINTESI
// ============================================================
function controllaValutazione(t, c, R) {
  const s = R.synth;

  for (const row of R.mult.rows) {
    ERR(t, `riga «${row.label}» con target positivo o assente`,
      (!num(row.tp5) || row.tp5 > 0) && (!num(row.tp3) || row.tp3 > 0),
      `5y ${row.tp5} · 3y ${row.tp3}`);
  }
  for (const k of ["regRev", "regEbitda", "regPe"]) {
    const reg = R.peer[k];
    ERR(t, `regressione «${k}» con multiplo target finito o dichiarato`,
      !num(reg.targetMult) || reg.targetMult > -1e6, reg.targetMult);
  }

  for (const x of s.targets) {
    ERR(t, `metodo «${x.key}» mai pubblicato con target non positivo`,
      !x.relevant || !num(x.tp) || x.tp > 0, x.tp);
    ERR(t, `metodo «${x.key}» escluso con una motivazione`,
      x.relevant || x.mode === "manual" || !!x.reason, "escluso senza motivo");
  }

  if (num(s.avgTarget)) {
    ERR(t, "target price medio positivo", s.avgTarget > 0, s.avgTarget);
    ERR(t, "upside dentro una banda leggibile", s.avgUp > -0.95 && s.avgUp < 3.0, pct(s.avgUp));
    SOS(t, "upside oltre il ±100%", Math.abs(s.avgUp) <= 1.0, pct(s.avgUp));
    ERR(t, "almeno un metodo alle spalle del target",
      s.targets.some(x => x.relevant && num(x.tp)));
  }
  ERR(t, "notch quantitativo fra −2 e +2", [-2, -1, 0, 1, 2].includes(s.quantNotch), s.quantNotch);
  ERR(t, "verdetto «evitare» solo con liquidità critica",
    !s.avoid || R.liq.avoid);
}

// ============================================================
// esecuzione
// ============================================================
const tickers = Object.keys(COMPANIES);
let esplosi = 0;
for (const t of tickers) {
  const c = COMPANIES[t];
  let R;
  try {
    R = Engine.computeAll(c, {});
  } catch (e) {
    rilievi.push({ gravita: "ERRORE", ticker: t, regola: "il motore completa il calcolo", dettaglio: e.message });
    esplosi++;
    continue;
  }
  try {
    controllaInput(t, c);
    controllaProfili(t, R);
    controllaLiquidita(t, R);
    controllaWacc(t, c, R);
    controllaDcf(t, c, R);
    controllaValutazione(t, c, R);
  } catch (e) {
    rilievi.push({ gravita: "ERRORE", ticker: t, regola: "i controlli girano fino in fondo", dettaglio: e.message });
  }
}

// ---- report ----
const errori = rilievi.filter(r => r.gravita === "ERRORE");
const sospetti = rilievi.filter(r => r.gravita === "SOSPETTO");

function stampa(lista, titolo) {
  if (!lista.length) return;
  console.log(`\n${titolo} (${lista.length})`);
  const perRegola = {};
  for (const r of lista) (perRegola[r.regola] = perRegola[r.regola] || []).push(r);
  for (const regola of Object.keys(perRegola).sort((a, b) => perRegola[b].length - perRegola[a].length)) {
    const g = perRegola[regola];
    console.log(`\n  ✗ ${regola}  —  ${g.length} società`);
    for (const r of g.slice(0, QUIET ? 3 : 12)) {
      console.log(`      ${r.ticker.padEnd(10)} ${r.dettaglio}`);
    }
    if (g.length > (QUIET ? 3 : 12)) console.log(`      … e altre ${g.length - (QUIET ? 3 : 12)}`);
  }
}

console.log(`Validazione di ${tickers.length} società · ${controlli.toLocaleString("it-IT")} controlli`);
stampa(errori, "ERRORI — numeri strutturalmente impossibili, il build è da considerare fallito");
stampa(sospetti, "SOSPETTI — plausibili ma da leggere");

if (!errori.length && !sospetti.length) {
  console.log("\n✅ nessun rilievo: tutte le invarianti rispettate.");
} else {
  console.log(`\n${errori.length ? "❌" : "✅"} errori: ${errori.length}  ·  ⚠️  sospetti: ${sospetti.length}`);
}
process.exit(errori.length ? 1 : 0);
