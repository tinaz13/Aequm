#!/usr/bin/env node
/* ============================================================
   Aequm — Test del portafoglio automatico (build/portfolio.js)
   ------------------------------------------------------------
   Il portafoglio opera da solo, senza che nessuno confermi le sue
   decisioni: le regole di uscita devono quindi essere verificate
   PRIMA, non scoperte a posteriori guardando una perdita.

   Il test lavora su una COPIA dei dati reali in una cartella
   temporanea (AEQ_DATA_DIR) e muove i prezzi a mano per costringere
   il motore a incontrare ogni caso: stop rotto, primo target,
   secondo target, tranche successiva, rating crollato. Il codice
   testato è quello vero del repo, non una sua imitazione.

   Uso:  node build/test_portfolio.js
   ============================================================ */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "aequm-portfolio-"));
const rj = p => JSON.parse(fs.readFileSync(p, "utf8"));
const wj = (p, o) => fs.writeFileSync(p, JSON.stringify(o), "utf8");

let failures = 0;
const ok = (cond, msg, extra) => {
  console.log(`  ${cond ? "✓" : "✗"} ${msg}${extra != null ? "  → " + extra : ""}`);
  if (!cond) failures++;
};

// ---- copia dei dati reali nella sandbox ----
for (const f of ["companies.json", "prices.json", "macro.json", "track.json"]) {
  const src = path.join(ROOT, "data", f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(TMP, f));
}
const CO = path.join(TMP, "companies.json");
const PF = path.join(TMP, "portfolio.json");

function run(date, extra) {
  const out = execFileSync("node", [path.join(ROOT, "build", "portfolio.js"), "--date", date, ...(extra || [])], {
    env: Object.assign({}, process.env, { AEQ_DATA_DIR: TMP }),
    encoding: "utf8",
  });
  return out;
}
const state = () => (fs.existsSync(PF) ? rj(PF) : null);
// muove il prezzo di un titolo di una percentuale (i prezzi vivono in
// companies.json: è da lì che il motore legge la quotazione di oggi)
function movePrice(ticker, mult) {
  const doc = rj(CO);
  doc.companies[ticker].price = doc.companies[ticker].price * mult;
  wj(CO, doc);
}
function setPrice(ticker, px) {
  const doc = rj(CO);
  doc.companies[ticker].price = px;
  wj(CO, doc);
}

console.log(`sandbox: ${TMP}\n`);

// ============================================================
console.log("[1] primo giorno: apre posizioni e registra la giornata");
run("2026-01-05");
let S = state();
const names = Object.keys(S.positions);
ok(!!S, "il file di stato viene scritto");
ok(names.length > 0, "apre almeno una posizione", names.length + " posizioni");
ok(S.equity.length === 1, "un solo punto di equity");
ok(Math.abs(S.cash + S.equity[0].invested - S.equity[0].nav) < 0.01, "liquidità + investito = valore");
ok(S.cash < S.capital0, "la liquidità è scesa");
ok(S.trades.every(t => t.fee >= S.setup.feeMin - 1e-9), "ogni operazione paga la commissione minima");
ok(names.every(t => S.positions[t].plan && isFinite(S.positions[t].plan.stop)),
   "ogni posizione ha i livelli congelati all'ingresso");
ok(S.trades.length === names.length, "una tranche per posizione aperta");

// ============================================================
console.log("\n[2] stessa giornata rilanciata: non deve fare nulla");
const before = JSON.stringify(state());
const out2 = run("2026-01-05");
ok(/già stato eseguito/.test(out2), "dichiara che la giornata era già stata eseguita");
ok(JSON.stringify(state()) === before, "lo stato non cambia di una virgola");

// ============================================================
console.log("\n[3] stop rotto: chiude la posizione");
const victim = names[0];
S = state();
const stopLevel = S.positions[victim].plan.stop;
setPrice(victim, stopLevel * 0.98);
run("2026-01-06");
S = state();
ok(!S.positions[victim], `${victim} è uscito dal portafoglio`);
const stopTrade = S.trades.find(t => t.d === "2026-01-06" && t.t === victim && t.side === "sell");
ok(!!stopTrade, "c'è l'operazione di vendita");
ok(stopTrade && stopTrade.tag === "stop", "motivata come stop", stopTrade && stopTrade.tag);
ok(Array.isArray(S.closed) && S.closed.some(c => c.t === victim), "finisce nello storico delle chiuse");
ok(S.coolOff && S.coolOff[victim] === "2026-01-06", "va in quarantena");
// il giro dei candidati non deve poterlo ricomprare lo stesso giorno: sarebbe
// come non avere lo stop
ok(!S.trades.some(t => t.d === "2026-01-06" && t.t === victim && t.side === "buy"),
   "non viene ricomprato nella stessa giornata");

// ============================================================
console.log("\n[4] primo target: alleggerisce, non chiude");
const winner = names[1];
S = state();
const shBefore = S.positions[winner].shares;
setPrice(winner, S.positions[winner].plan.t1 * 1.01);
run("2026-01-07");
S = state();
ok(!!S.positions[winner], `${winner} è ancora in portafoglio`);
ok(S.positions[winner] && S.positions[winner].trimmed, "risulta alleggerito");
ok(S.positions[winner] && Math.abs(S.positions[winner].shares - shBefore * 0.5) < 1e-6,
   "restano metà delle azioni", S.positions[winner] && S.positions[winner].shares.toFixed(3));
const trimTrade = S.trades.find(t => t.d === "2026-01-07" && t.t === winner);
ok(trimTrade && trimTrade.tag === "target 1", "motivata come primo target", trimTrade && trimTrade.tag);

// ============================================================
console.log("\n[5] secondo target: chiude il resto");
S = state();
setPrice(winner, S.positions[winner].plan.t2 * 1.01);
run("2026-01-08");
S = state();
ok(!S.positions[winner], `${winner} è stato chiuso del tutto`);
ok(S.trades.some(t => t.d === "2026-01-08" && t.t === winner && t.tag === "target 2"),
   "motivata come secondo target");

// ============================================================
console.log("\n[6] prezzo sceso sulla tranche 2: aggiunge");
S = state();
// serve una posizione non alleggerita, con esattamente una tranche eseguita e
// almeno un'altra prevista: sceglierla a indice fisso rendeva il test
// dipendente dai prezzi del giorno
const adder = Object.keys(S.positions).find(t => {
  const p = S.positions[t];
  return !p.trimmed && p.tranches.length === 1 && p.plan.tranches.length > 1;
});
ok(!!adder, "esiste una posizione con una tranche ancora da eseguire", adder);
const tr2 = S.positions[adder].plan.tranches[1];
const shBefore2 = S.positions[adder].shares;
setPrice(adder, tr2.price * 0.99);
run("2026-01-09");
S = state();
const added = S.positions[adder];
ok(added && added.shares > shBefore2, `${adder} ha più azioni di prima`,
   added && `${shBefore2.toFixed(2)} → ${added.shares.toFixed(2)}`);
ok(added && added.tranches.length === 2, "la seconda tranche è registrata");
ok(S.trades.some(t => t.d === "2026-01-09" && t.t === adder && t.tag === "tranche 2"),
   "l'operazione è etichettata tranche 2");

// ============================================================
console.log("\n[7] invalidazioni fondamentali: si esce anche col prezzo a posto");
S = state();
const sick = Object.keys(S.positions).find(t => S.positions[t].shares > 0);
{
  // Liquidità critica: si gonfiano gli "altri impieghi" finché l'indice
  // fonti/impieghi scende sotto 0,80, la soglia oltre la quale il modello
  // scrive «evitare l'investimento». È l'unica invalidazione che si può
  // provocare con certezza su QUALSIASI società: azzerare l'Ebitda non basta,
  // su un titolo con un profilo di business eccellente il rating resta a 9.
  const doc = rj(CO);
  doc.companies[sick].liquidity.otherUses = 1e9;
  wj(CO, doc);
}
run("2026-01-12");
S = state();
const liqTrade = S.trades.find(t => t.d === "2026-01-12" && t.t === sick && t.side === "sell");
ok(!!liqTrade && liqTrade.tag === "liquidità", `${sick} esce per liquidità critica`, liqTrade && liqTrade.tag);
ok(!S.positions[sick], `${sick} non è più in portafoglio`);

// Soglia di rating: si alza a 9,9 dal file di configurazione, così la regola
// scatta a prescindere dalla società. Verifica insieme la regola di uscita e
// il fatto che build/portfolio.config.json venga davvero letto.
fs.writeFileSync(path.join(TMP, "portfolio.config.json"),
  JSON.stringify({ prefs: { exitRating: 9.9 } }), "utf8");
const beforeRating = Object.keys(state().positions);
run("2026-01-13");
S = state();
const ratingExits = S.trades.filter(t => t.d === "2026-01-13" && t.tag === "rating");
ok(ratingExits.length > 0, "alzando la soglia a 9,9 le posizioni escono per rating", ratingExits.length);
ok(beforeRating.every(t => !S.positions[t] || (S.positions[t].plan.rating >= 9.9)),
   "resta solo chi supera la nuova soglia");
fs.rmSync(path.join(TMP, "portfolio.config.json"));

// ============================================================
console.log("\n[8] coerenza contabile su tutta la storia");
S = state();
let cash = S.capital0;
for (const t of S.trades) cash += (t.side === "buy" ? -t.eur : t.eur) - t.fee;
ok(Math.abs(cash - S.cash) < 0.02, "la liquidità è la somma esatta di tutte le operazioni",
   `${cash.toFixed(2)} vs ${S.cash.toFixed(2)}`);
ok(S.equity.length === new Set(S.equity.map(e => e.d)).size && S.equity.length >= 6,
   "un punto di equity per giornata eseguita", S.equity.length);
ok(S.equity.every(e => e.nav > 0), "il valore non va mai a zero o sotto");
ok(new Set(S.equity.map(e => e.d)).size === S.equity.length, "nessuna giornata duplicata");
const negShares = Object.values(S.positions).some(p => p.shares <= 0);
ok(!negShares, "nessuna posizione con quantità nulla o negativa");

// ============================================================
console.log("\n[9] --reset riparte da zero");
run("2026-01-13", ["--reset"]);
S = state();
ok(S.startedAt === "2026-01-13", "la data di partenza è quella nuova");
ok(S.equity.length === 1, "un solo punto di equity");
ok(Math.abs(S.capital0 - S.setup.capital) < 1e-9, "riparte dal capitale dichiarato");

fs.rmSync(TMP, { recursive: true, force: true });
console.log(failures ? `\n✗ ${failures} verifiche fallite` : "\nTutte le verifiche superate");
process.exit(failures ? 1 : 0);
