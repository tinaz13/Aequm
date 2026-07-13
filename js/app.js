/* ============================================================
   TINAZ QUANT — UI
   ============================================================ */

(() => {
  const $ = s => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // ---------- formatters (locale-aware: it-IT / en-US, vedi js/i18n.js) ----------
  const LOC = () => window.TQ_LOCALE || "it-IT";
  const NA = () => window.TQ_LANG === "en" ? "n/a" : "n.d.";
  const fmtN = (v, dec = 0) => !isFinite(v) ? NA() : v.toLocaleString(LOC(), { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const fmtM = v => !isFinite(v) ? NA() : fmtN(v, Math.abs(v) < 100 ? 1 : 0);
  const fmtP = (v, dec = 1) => !isFinite(v) ? NA() : (v * 100).toLocaleString(LOC(), { minimumFractionDigits: dec, maximumFractionDigits: dec }) + "%";
  const fmtX = (v, dec = 1) => !isFinite(v) ? NA() : fmtN(v, dec) + "x";
  const fmtPrice = (v, cur) => !isFinite(v) ? NA() : (cur === "EUR" ? "€ " : "$ ") + fmtN(v, 2);
  const cls = v => !isFinite(v) ? "muted" : v >= 0 ? "pos" : "neg";
  const signP = v => !isFinite(v) ? NA() : (v >= 0 ? "+" : "") + fmtP(v);

  let current = null;
  let boardSort = "rating", featuredDir = "best", allSort = "rating", allQuery = "";
  let allScope = "all";               // "all" | "watchlist" (selettore in Tutte le aziende)
  let _listCache = null;

  // ============================================================
  // Watchlist (preferiti) — persistita in localStorage
  // ============================================================
  const WATCH_KEY = "tq_watchlist";
  let WATCH;
  try { WATCH = new Set(JSON.parse(localStorage.getItem(WATCH_KEY) || "[]")); }
  catch (e) { WATCH = new Set(); }
  const saveWatch = () => {
    try { localStorage.setItem(WATCH_KEY, JSON.stringify([...WATCH])); } catch (e) { /* file:// senza storage */ }
  };
  function toggleWatch(t) {
    WATCH.has(t) ? WATCH.delete(t) : WATCH.add(t);
    saveWatch();
    renderBoard(); renderAll();
    if (current) updateCoWatch();
  }

  // ============================================================
  // Portafoglio simulato — {ticker: peso%}, persistito in localStorage
  // ============================================================
  const PORT_KEY = "tq_portfolio";
  let PORT;
  try { PORT = JSON.parse(localStorage.getItem(PORT_KEY) || "{}") || {}; }
  catch (e) { PORT = {}; }
  const savePort = () => { try { localStorage.setItem(PORT_KEY, JSON.stringify(PORT)); } catch (e) {} };
  function togglePort(t) {
    if (PORT[t] != null) delete PORT[t];
    else PORT[t] = 10;                              // peso di default, poi riequilibrabile
    savePort();
    if (current) updateCoPortfolio();
    if (!$("#portfolio").classList.contains("hidden")) renderPortfolio();
  }

  const getTickers = () => Object.keys(COMPANIES);
  const ratingColorHex = v => v >= 8 ? "#30d158" : v >= 6 ? "#0a84ff" : v >= 4 ? "#ff9f0a" : "#ff453a";

  // ============================================================
  // Override dell'analista (giudizi manuali + test di rilevanza)
  // persistiti in localStorage per società
  // ============================================================
  const OV_KEY = "tq_overrides";
  let OVERRIDES;
  try { OVERRIDES = JSON.parse(localStorage.getItem(OV_KEY) || "{}"); }
  catch (e) { OVERRIDES = {}; }
  const getOv = t => OVERRIDES[t] || {};
  function setOv(t, section, key, val) {
    const ov = OVERRIDES[t] = OVERRIDES[t] || {};
    const sec = ov[section] = ov[section] || {};
    if (val === null || val === undefined) delete sec[key]; else sec[key] = val;
    if (!Object.keys(sec).length) delete ov[section];
    if (!Object.keys(ov).length) delete OVERRIDES[t];
    try { localStorage.setItem(OV_KEY, JSON.stringify(OVERRIDES)); } catch (e) {}
    _listCache = null;                       // i rating in lista vanno ricalcolati
  }
  function clearOvSection(t, section) {
    if (OVERRIDES[t]) { delete OVERRIDES[t][section]; if (!Object.keys(OVERRIDES[t]).length) delete OVERRIDES[t]; }
    try { localStorage.setItem(OV_KEY, JSON.stringify(OVERRIDES)); } catch (e) {}
    _listCache = null;
  }

  const computeList = () => _listCache || (_listCache = getTickers().map(t => ({ t, c: COMPANIES[t], s: Engine.computeAll(COMPANIES[t], getOv(t)).synth })));
  const sortBy = (list, criterion) => {
    const arr = list.slice();
    if (criterion === "upside") arr.sort((a, b) => b.s.avgUp - a.s.avgUp);
    else if (criterion === "az") arr.sort((a, b) => a.c.name.localeCompare(b.c.name));
    else arr.sort((a, b) => b.s.finalScore - a.s.finalScore);
    return arr;
  };
  const cardHTML = (x) => {
    const col = ratingColorHex(x.s.finalScore);
    const inWl = WATCH.has(x.t);
    return `<button class="board-card" data-t="${x.t}">
      <div class="bc-logo" style="background:linear-gradient(135deg,${x.c.color1},${x.c.color2})">${x.t[0]}</div>
      <div class="bc-main"><div class="bc-name">${x.c.name}</div><div class="bc-tag">${x.c.exchange} · ${(x.c.sector || "").split(" — ")[0]}</div></div>
      <div class="bc-rating"><span class="bc-score" style="color:${col};border-color:${col}55;background:${col}22">${x.s.finalLabel}</span><span class="bc-jud">${x.s.giudizio}</span></div>
      <div class="bc-figs">
        <div><span>Prezzo</span><b>${fmtPrice(x.c.price, x.c.currency)}</b></div>
        <div><span>Target</span><b>${fmtPrice(x.s.avgTarget, x.c.currency)}</b></div>
        <div><span>Upside</span><b class="${cls(x.s.avgUp)}">${signP(x.s.avgUp)}</b></div>
      </div>
      <span class="bc-star ${inWl ? "on" : ""}" data-star="${x.t}" role="button" aria-label="${inWl ? "Rimuovi dalla" : "Aggiungi alla"} watchlist" title="Watchlist">${inWl ? "★" : "☆"}</span>
    </button>`;
  };
  const groupTitle = (label, color) =>
    `<div class="board-group-title"><span class="gdot" style="background:${color}"></span>${label}</div>`;

  // ---- Schermata principale: SOLO Migliori 5 + Peggiori 5 ----
  function renderBoard() {
    const grid = $("#boardGrid");
    if (!grid) return;                       // la home non mostra più la board "In evidenza"
    const critLabel = boardSort === "upside" ? "upside" : "rating";
    const sorted = sortBy(computeList(), boardSort);
    const n = sorted.length;
    const bestCount = Math.min(5, n);
    const worstCount = Math.min(5, Math.max(0, n - bestCount));
    const bestList = sorted.slice(0, bestCount);                                 // dal migliore
    const worstList = worstCount ? sorted.slice(n - worstCount).reverse() : [];  // dal peggiore
    const migliori = groupTitle(`Migliori ${bestCount} per ${critLabel}`, "#30d158") + bestList.map(cardHTML).join("");
    const peggiori = worstCount
      ? groupTitle(`Peggiori ${worstCount} per ${critLabel}`, "#ff453a") + worstList.map(cardHTML).join("")
      : "";
    grid.innerHTML = featuredDir === "worst" ? (peggiori + migliori) : (migliori + peggiori);
  }

  // ---- Seconda schermata: TUTTE le aziende, con ricerca e ordinamento ----
  // filtri numerici: {op: "ge"|"le", val: numero | null (inattivo)}
  const numFilt = { rating: { op: "ge", val: null }, upside: { op: "ge", val: null } };
  function renderAll() {
    const grid = $("#allGrid");
    let list = sortBy(computeList(), allSort);
    const q = allQuery.trim().toLowerCase();
    if (q) list = list.filter(x =>
      x.t.toLowerCase().includes(q) || x.c.name.toLowerCase().includes(q) || (x.c.sector || "").toLowerCase().includes(q));
    if (allScope === "watchlist") list = list.filter(x => WATCH.has(x.t));   // solo preferiti ★
    const fr = numFilt.rating, fu = numFilt.upside;
    if (fr.val != null) list = list.filter(x =>
      fr.op === "ge" ? x.s.finalScore >= fr.val : x.s.finalScore <= fr.val);
    if (fu.val != null) list = list.filter(x => isFinite(x.s.avgUp) &&
      (fu.op === "ge" ? x.s.avgUp * 100 >= fu.val : x.s.avgUp * 100 <= fu.val));
    const countEl = $("#allCount");
    if (countEl) countEl.textContent = `${list.length} ${list.length === 1 ? "azienda" : "aziende"}`;
    const noMedal = allSort === "az";
    const emptyMsg = allScope === "watchlist" && !WATCH.size
      ? "La tua watchlist è vuota.<br>Tocca la stella ☆ su un'azienda per salvarla qui."
      : "Nessuna azienda trovata.";
    grid.innerHTML = list.length
      ? list.map((x, i) => cardHTML(x, i + 1, noMedal)).join("")
      : `<div class="empty-note">${emptyMsg}</div>`;
  }

  // ---- News: dalla pipeline dati (endpoint FMP a pagamento) ----
  function renderNews() {
    const box = $("#newsList");
    if (!box) return;
    const NEWS = window.TQ_NEWS || {};
    // 1) recap Bloomberg COMPLETI (letti dalla mail): un articolo per giorno,
    //    l'ultimo aperto e i precedenti ripiegati
    const digests = (NEWS._market || []).filter(d => d && d.subject);
    // 2) news per-ticker (arriveranno col piano FMP a pagamento)
    let items = [];
    for (const [t, arr] of Object.entries(NEWS)) {
      if (t === "_market") continue;
      const c = COMPANIES[t];
      for (const n of (arr || [])) items.push({ ...n, t, cname: c ? c.name : t, c1: c ? c.color1 : "#0a84ff", c2: c ? c.color2 : "#5e5ce6" });
    }
    items.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    items = items.slice(0, 200);
    const countEl = $("#newsCount");
    if (countEl) countEl.textContent = digests.length ? `${digests.length} recap` : (items.length ? `${items.length} notizie` : "");
    if (!digests.length && !items.length) {
      box.innerHTML = `<div class="empty-note">Le news dei titoli su FMP richiedono il piano a pagamento.<br>Quando attiverai il piano, verranno scaricate automaticamente a ogni aggiornamento dati e appariranno qui.</div>`;
      return;
    }

    const dayLabel = ds => {
      const d = new Date((ds || "").slice(0, 10) + "T00:00:00");
      return isFinite(d) ? d.toLocaleDateString(LOC(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ds;
    };
    const h4 = t => `<h4 class="dg-h">${t}</h4>`;
    const ul = arr => `<ul class="dg-ul">${arr.map(x => `<li>${x}</li>`).join("")}</ul>`;
    const digestHTML = (d, open) => {
      // in italiano usa la traduzione fatta in pipeline (d.tr); in inglese l'originale
      const IT = (window.TQ_LANG || "it") === "it";
      const t = (IT && d.tr) ? d.tr : {};
      const pick = k => (t[k] != null && (!Array.isArray(t[k]) || t[k].length)) ? t[k] : d[k];
      const essay = (IT && t.essay) || d.essay;
      const quote = (IT && t.quote) ? { ...d.quote, ...t.quote } : d.quote;
      const number = (IT && t.number) ? { ...d.number, ...t.number } : d.number;
      const H = { five: IT ? "Le cinque cose da sapere" : "Five things you need to know",
                  move: IT ? "Titoli in movimento" : "On the move",
                  reading: IT ? "Cosa stiamo leggendo" : "What we're reading" };
      let b = "";
      if (pick("subtitle")) b += `<p class="dg-sub">${pick("subtitle")}</p>`;
      if (d.snapshot && d.snapshot.length)
        b += `<div class="dg-snap">${d.snapshot.map(s =>
          `<div class="dgs"><span class="dgs-n">${s.name}</span><b>${s.value}</b><span class="${(s.chg || "").startsWith("-") ? "neg" : "pos"}">${s.chg}</span></div>`).join("")}</div>`;
      const five = pick("five"), move = pick("move"), reading = pick("reading");
      if (five && five.length) b += h4(H.five) + ul(five);
      if (essay) b += h4(essay.heading) + essay.paras.map(p => `<p class="dg-p">${p}</p>`).join("");
      if (move && move.length) b += h4(H.move) + ul(move);
      if (quote) b += h4(quote.heading) +
        `<figure class="dg-quote"><blockquote>${quote.quote}</blockquote>${quote.who ? `<figcaption>${quote.who}</figcaption>` : ""}</figure>` +
        (quote.text ? `<p class="dg-p">${quote.text}</p>` : "");
      if (number) {
        const [first, ...rest] = number.paras;
        b += h4(number.heading) + (first && first.length <= 12 ? `<div class="dg-big">${first}</div>` : `<p class="dg-p">${first || ""}</p>`) +
          rest.map(p => `<p class="dg-p">${p}</p>`).join("");
      }
      if (reading && reading.length) b += h4(H.reading) + ul(reading);
      b += `<div class="dg-foot"><a href="${d.url}" target="_blank" rel="noopener noreferrer">Apri l'originale su Bloomberg ↗</a></div>`;
      return `<details class="digest"${open ? " open" : ""}>
        <summary>
          <span class="ni-logo ni-bbg">B</span>
          <span class="dg-head"><span class="dg-kick">Bloomberg · Markets Daily · ${dayLabel(d.date)}</span><span class="dg-title">${pick("title")}</span></span>
          <span class="dg-chev" aria-hidden="true">▾</span>
        </summary>
        <div class="dg-body">${b}</div>
      </details>`;
    };

    let lastDay = null;
    const daySep = n => {
      const day = (n.date || "").slice(0, 10);
      if (!day || day === lastDay) return "";
      lastDay = day;
      return `<div class="news-day">${dayLabel(day)}</div>`;
    };
    box.innerHTML = digests.map((d, i) => digestHTML(d, i === 0)).join("") + items.map(n => daySep(n) + `
      <a class="news-item" href="${n.url}" target="_blank" rel="noopener noreferrer">
        <div class="ni-logo" style="background:linear-gradient(135deg,${n.c1},${n.c2})">${n.t[0]}</div>
        <div class="ni-body">
          <div class="ni-meta"><b>${n.t}</b> · ${n.cname}${n.site ? " · " + n.site : ""}${n.date ? " · " + n.date.replace("T", " ") : ""}</div>
          <div class="ni-title">${n.title}</div>
          ${n.text ? `<div class="ni-text">${n.text}…</div>` : ""}
        </div>
      </a>`).join("");
  }

  // ============================================================
  // Vista MACRO: fase del ciclo (FRED) + indicatori + contesto
  // ============================================================
  const PHASE_NOTES = {
    "Espansione": "Crescita e occupazione tengono: i multipli storici tendono a essere affidabili e le stime degli analisti realistiche. Il rischio principale è pagare troppo: guarda l'upside, non l'entusiasmo.",
    "Picco / rallentamento": "Curva invertita o Fed restrittiva: storicamente i multipli comprimono. Dai più peso al DCF che ai multipli storici e privilegia bilanci solidi (leva bassa, liquidità ampia).",
    "Contrazione": "Utili e stime scendono: i target calcolati su stime vecchie sono ottimisti. L'analisi di liquidità (fonti/impieghi) diventa il criterio più importante del modello.",
    "Ripresa": "La curva si re-irripidisce e la Fed taglia: storicamente i multipli si riespandono e le stime vengono riviste al rialzo. Le occasioni migliori spesso nascono qui, quando i giudizi sono ancora prudenti.",
  };
  // spiegazioni mostrate dal "?" accanto a ogni voce della vista Macro
  const MACRO_INFO = {
    _fase: "L'economia si muove in cicli: espansione (crescita), picco (surriscaldamento e stretta monetaria), contrazione (recessione), ripresa (ripartenza). Nessun indicatore da solo basta: la lancetta combina i segnali qui sotto con regole semplici e dichiarate.",
    "Curva dei tassi (10Y − 3M)": "Differenza tra il rendimento del Treasury a 10 anni e quello a 3 mesi. Normalmente è positiva (prestare a lungo rende di più); quando diventa negativa — curva invertita — storicamente ha anticipato quasi tutte le recessioni USA di 6-18 mesi.",
    "Regola di Sahm (disoccupazione)": "Indicatore di recessione in tempo reale: confronta la media a 3 mesi del tasso di disoccupazione col suo minimo degli ultimi 12 mesi. Quando sale di +0,50 punti, storicamente una recessione è già iniziata.",
    "Inflazione (CPI a/a)": "Variazione dei prezzi al consumo rispetto a un anno fa. Sopra l'obiettivo Fed (2%) e in salita costringe la banca centrale a tenere i tassi alti, e tassi alti comprimono i multipli azionari.",
    "Direzione della Fed": "Il tasso di riferimento della banca centrale USA. In taglio = politica espansiva (sostiene economia e multipli); in rialzo = restrittiva; ferma = attesa dei dati.",
    "Spread creditizio High Yield": "Extra-rendimento che il mercato chiede alle obbligazioni più rischiose rispetto ai Treasury. È il termometro dello stress finanziario: si allarga quando il mercato del credito vede guai, spesso prima dell'azionario.",
    "Probabilità di recessione (USA)": "Stima statistica della probabilità che gli USA siano già in recessione (modello ufficiale della St. Louis Fed). È mensile ed esce in ritardo: conferma il quadro più che anticiparlo.",
    "Treasury 10Y": "Rendimento del titolo di Stato USA a 10 anni: la base del costo del denaro a lungo termine (e il tasso risk-free usato nel WACC del modello).",
    "Treasury 2Y": "Rendimento a 2 anni: riflette le attese sui tassi Fed dei prossimi anni, più che l'economia di lungo periodo.",
    "Spread 10Y−3M": "La pendenza della curva dei tassi in un numero. Positivo = curva normale; negativo = curva invertita.",
    "CPI a/a": "L'inflazione realizzata: quanto sono saliti i prezzi al consumo nell'ultimo anno.",
    "Disoccupazione": "Percentuale di forza lavoro senza impiego: sale quando l'economia rallenta (con ritardo).",
    "Fed funds": "Il tasso di interesse di riferimento fissato dalla Federal Reserve.",
    "VIX": "La volatilità attesa dell'S&P 500 nei prossimi 30 giorni: sotto 15 = calma, sopra 25 = paura.",
    "Petrolio WTI": "Prezzo del greggio americano: pesa su inflazione, costi delle imprese e consumi.",
    _curva: "La curva mostra quanto rende un Treasury a ogni scadenza. Forma normale = sale verso destra. Se si appiattisce o si inverte, il mercato si aspetta tassi più bassi in futuro (rallentamento). Il confronto con 6 mesi fa mostra la direzione: irripidimento o appiattimento.",
    _regime: "Il quadro macro si legge su due assi: la crescita accelera o frena? l'inflazione sale o scende? Le quattro combinazioni sono regimi diversi, e storicamente premiano attivi diversi. Qui crescita = produzione industriale a/a, inflazione = CPI a/a, direzione vs 6 mesi fa.",
    _classi: "Il macro si gioca su quattro tavoli collegati: azioni, tassi, valute e commodity. Ogni storia macro (inflazione, Fed, petrolio…) si riflette in tutti e quattro: guardarli insieme dice se la narrativa è coerente.",
    "Permessi edilizi": "Quante nuove costruzioni sono state autorizzate: l'edilizia è il settore più sensibile ai tassi, quindi reagisce per prima — anticipatore classico.",
    "Sussidi disoccupazione": "Nuove richieste settimanali di sussidio: il termometro più rapido del mercato del lavoro. Se salgono per settimane, il lavoro si sta raffreddando.",
    "Fiducia consumatori": "Sondaggio dell'Università del Michigan: consumatori pessimisti oggi tendono a consumare meno domani.",
    "Produzione industriale": "L'output di fabbriche, miniere e utility: fotografa il ciclo mentre accade (coincidente).",
    "Rame": "Entra ovunque — edilizia, reti, elettronica: la sua domanda riflette l'economia mondiale, per questo lo chiamano \"Dr. Copper\".",
    "Inflazione attesa 10Y": "L'inflazione media che il mercato obbligazionario si aspetta per i prossimi 10 anni (breakeven dei TIPS). Se sale, il lavoro della Fed non è finito.",
    "Azioni · S&P 500": "L'indice azionario guida del mondo: sconta crescita degli utili e livello dei tassi.",
    "Tassi · Treasury 10Y": "Il prezzo del denaro a lungo termine: quando sale comprime i multipli azionari e frena l'edilizia.",
    "Valute · Dollaro (broad)": "Il dollaro pesato sugli scambi: quando è forte le condizioni si stringono per tutto il mondo (materie prime e debito emergente costano di più).",
    "Commodity · Petrolio WTI": "L'energia è il collegamento più diretto tra geopolitica e inflazione.",
  };
  // playbook per regime (regolarità storiche di massima, non consigli)
  const REGIME_NOTES = {
    "Goldilocks": "Crescita senza pressioni sui prezzi: storicamente il regime migliore per le azioni — la banca centrale può stare ferma e i multipli respirano.",
    "Surriscaldamento": "Crescita con inflazione in salita: la banca centrale è costretta alla stretta. Storicamente reggono meglio ciclici e commodity, mentre i multipli si comprimono.",
    "Stagflazione": "Crescita che frena con inflazione alta: il regime peggiore, azioni e obbligazioni soffrono insieme. Storicamente contano energia, pricing power e cassa.",
    "Raffreddamento": "Crescita e inflazione in discesa: spazio per tagli dei tassi. Le obbligazioni ne beneficiano; per le azioni dipende da quanto l'atterraggio è morbido.",
  };
  // Recap dinamico: combina i segnali macro in una "postura" verso le azioni
  // e spiega come regolare le proprie analisi. Si aggiorna coi dati (bilingue).
  function macroPlaybook(M) {
    const IT = (window.TQ_LANG || "it") === "it";
    const T = (it, en) => IT ? it : en;
    const sig = k => (M.signals || []).find(s => s.key === k);
    const state = k => { const s = sig(k); return s ? s.state : null; };
    const sigVal = k => { const s = sig(k); return s ? parseFloat(String(s.value).replace(",", ".").replace(/[^0-9.\-]/g, "")) : null; };
    const indVal = lab => { const i = (M.indicators || []).find(x => x.label === lab); return i ? parseFloat(String(i.value).replace(",", ".").replace(/[^0-9.\-]/g, "")) : null; };
    const assetChg = lab => { const a = (M.assets || []).find(x => x.label === lab); return a ? a.chg : null; };

    let score = 0;
    const drivers = [];
    const add = (pts, it, en) => { score += pts; if (pts !== 0) drivers.push({ pts, txt: T(it, en) }); };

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
    const cpiSt = state("cpi");
    if (cpiSt === "bad") add(-1, "l'inflazione è alta e tiene la Fed sotto pressione", "inflation is high and keeps the Fed under pressure");
    const sh = state("sahm");
    if (sh === "bad") add(-3, "la regola di Sahm è scattata: recessione probabilmente già in corso", "the Sahm rule has triggered: a recession is likely already underway");
    else if (sh === "warn") add(-1, "la disoccupazione ha iniziato a salire", "unemployment has started to rise");
    const vix = indVal("VIX");
    if (vix != null) { if (vix < 15) add(1, "volatilità bassa: mercato calmo", "low volatility: calm market"); else if (vix > 22) add(-1, "volatilità elevata: mercato nervoso", "elevated volatility: nervous market"); }
    const sp = assetChg("Azioni · S&P 500");
    if (sp != null) { if (sp > 3) add(1, "le azioni sono in trend positivo negli ultimi 6 mesi", "equities are in a positive trend over the last 6 months"); else if (sp < -5) add(-1, "le azioni sono in calo negli ultimi 6 mesi", "equities have fallen over the last 6 months"); }

    const level = score >= 4 ? 0 : score >= 1 ? 1 : score >= -3 ? 2 : 3;
    const STANCE = [
      { it: "Favorevole alle azioni", en: "Favorable for equities", color: "green",
        buyIt: "Sì — il contesto macro è di supporto.", buyEn: "Yes — the macro backdrop is supportive.",
        mIt: "Puoi fidarti dei multipli storici e delle stime degli analisti nel modello. Concentrati sull'upside e sui rating alti: è la fase in cui conviene essere esposti.",
        mEn: "You can trust historical multiples and analyst estimates in the model. Focus on upside and high ratings: this is the phase to be exposed." },
      { it: "Costruttivo ma selettivo", en: "Constructive but selective", color: "blue",
        buyIt: "Sì, ma con selettività.", buyEn: "Yes, but be selective.",
        mIt: "Il contesto regge, non è generoso. Preferisci rating alti con upside solido e bada alla qualità (profilo finanziario e liquidità); evita le storie tirate solo dai multipli.",
        mEn: "The backdrop holds but isn't generous. Prefer high ratings with solid upside and mind quality (financial profile and liquidity); avoid stories driven only by multiples." },
      { it: "Cauto", en: "Cautious", color: "orange",
        buyIt: "Con prudenza — meglio alzare l'asticella.", buyEn: "With caution — raise the bar.",
        mIt: "Vento contrario. Nel modello dai più peso al DCF che ai multipli storici (che qui sopravvalutano), privilegia leva bassa e liquidità ampia, e diffida dei target costruiti su stime che potrebbero essere riviste al ribasso.",
        mEn: "Headwinds. In the model weigh the DCF more than historical multiples (which overstate here), favor low leverage and ample liquidity, and distrust targets built on estimates that may be cut." },
      { it: "Difensivo", en: "Defensive", color: "red",
        buyIt: "Meglio di no, o solo su qualità difensiva.", buyEn: "Better not — or only defensive quality.",
        mIt: "Priorità alla difesa. L'analisi di liquidità (fonti/impieghi) diventa il primo filtro; in contrazione le stime scendono e i target invecchiano male. Cassa e bilanci solidi contano più dell'upside.",
        mEn: "Defense first. The liquidity analysis (sources/uses) becomes the top filter; in a contraction estimates fall and targets age badly. Cash and solid balance sheets matter more than upside." },
    ][level];

    const pos = drivers.filter(d => d.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 3);
    const neg = drivers.filter(d => d.pts < 0).sort((a, b) => a.pts - b.pts).slice(0, 3);

    const watch = [];
    if (M.curve) watch.push(T(`Curva 2s10s a ${fmtN(M.curve.s2s10_now, 2)}pp: se scende sotto zero scatta il classico segnale di picco.`, `2s10s curve at ${fmtN(M.curve.s2s10_now, 2)}pp: if it drops below zero the classic peak signal triggers.`));
    const hyv = sigVal("hy");
    if (hyv != null) watch.push(T(`Spread High Yield a ${fmtN(hyv, 2)}pp: sopra 4 il credito si fa nervoso, sopra 5,5 è stress.`, `High Yield spread at ${fmtN(hyv, 2)}pp: above 4 credit gets nervous, above 5.5 it's stress.`));
    const shv = sigVal("sahm");
    if (shv != null) watch.push(T(`Regola di Sahm a ${fmtN(shv, 2)}: a +0,50 dal minimo segnala recessione.`, `Sahm rule at ${fmtN(shv, 2)}: at +0.50 from the low it signals recession.`));
    const cpiv = indVal("CPI a/a");
    if (cpiv != null) watch.push(T(`Inflazione a ${fmtN(cpiv, 1)}%: se riaccelera, la Fed resta ferma (o rialza) più a lungo.`, `Inflation at ${fmtN(cpiv, 1)}%: if it reaccelerates, the Fed stays on hold (or hikes) for longer.`));

    const li = arr => arr.map(d => `<li>${d.txt}</li>`).join("");
    return `<div class="card playbook pb-${STANCE.color}">
      <h3>${T("La lettura di oggi — comprare azioni ora?", "Today's read — buy equities now?")}</h3>
      <div class="pb-head">
        <span class="pb-stance">${T(STANCE.it, STANCE.en)}</span>
        <span class="pb-buy">${T(STANCE.buyIt, STANCE.buyEn)}</span>
      </div>
      <div class="pb-grid">
        <div><div class="pb-lab pb-lab-pos">${T("Spinge a favore", "Tailwinds")}</div>${pos.length ? `<ul class="pb-ul">${li(pos)}</ul>` : `<p class="pb-none">${T("nessun fattore rilevante", "no notable factor")}</p>`}</div>
        <div><div class="pb-lab pb-lab-neg">${T("Frena", "Headwinds")}</div>${neg.length ? `<ul class="pb-ul">${li(neg)}</ul>` : `<p class="pb-none">${T("nessun fattore rilevante", "no notable factor")}</p>`}</div>
      </div>
      <div class="pb-model"><span class="pb-lab">${T("Per le tue analisi su TINAZ QUANT", "For your TINAZ QUANT analyses")}</span><p class="dg-p">${T(STANCE.mIt, STANCE.mEn)}</p></div>
      <div class="pb-watch"><span class="pb-lab">${T("Cosa può cambiare il quadro", "What could change the picture")}</span><ul class="pb-ul">${watch.slice(0, 3).map(w => `<li>${w}</li>`).join("")}</ul></div>
      <p class="pb-note">${T("Lettura educativa, non un consiglio finanziario. Si aggiorna da sola quando cambiano i dati", "Educational read, not financial advice. It updates on its own when the data change")} · ${M.updatedAt || ""}</p>
    </div>`;
  }

  function renderMacro() {
    const box = $("#macroBody");
    if (!box) return;
    const M = window.TQ_MACRO;
    if (!M) {
      box.innerHTML = `<div class="empty-note">Dati macro non ancora scaricati: esegui build/macro.py (o attendi l'aggiornamento automatico).</div>`;
      return;
    }
    const upd = $("#macroUpd");
    if (upd && M.updatedAt) upd.textContent = "FRED · " + M.updatedAt;
    // "?" con spiegazione (hover o tocco)
    const info = key => MACRO_INFO[key]
      ? `<span class="info" tabindex="0">?<span class="info-pop">${MACRO_INFO[key]}</span></span>` : "";
    // sparkline degli ultimi 3 anni (con linea dello zero se la serie la attraversa)
    const sparkSVG = pts => {
      if (!pts || pts.length < 2) return "";
      const min = Math.min(...pts), max = Math.max(...pts), span = (max - min) || 1;
      const W = 200, H = 34;
      const y = v => (H - 4 - (v - min) / span * (H - 8)).toFixed(1);
      const xy = pts.map((v, i) => `${(i / (pts.length - 1) * W).toFixed(1)},${y(v)}`);
      const zero = (min < 0 && max > 0)
        ? `<line x1="0" y1="${y(0)}" x2="${W}" y2="${y(0)}" stroke="rgba(255,255,255,0.18)" stroke-dasharray="3 3"/>` : "";
      return `<div class="spark-wrap"><svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${zero}
        <polyline points="${xy.join(" ")}" fill="none" stroke="var(--blue)" stroke-width="1.8"/>
        <circle cx="${W}" cy="${y(pts[pts.length - 1])}" r="2.5" fill="var(--blue)"/></svg>
        <div class="spark-cap">ultimi 3 anni</div></div>`;
    };
    const track = `<div class="cycle-track">${(M.phases || []).map((p, i) =>
      `<span class="cy-step ${i === M.phaseIdx ? "active" : ""}">${p}</span>`).join('<span class="cy-arrow">→</span>')}</div>`;
    const signals = `<div class="sig-grid">${(M.signals || []).map(s => `
      <div class="sig-card">
        <div class="sig-top"><span class="sig-dot ${s.state}"></span><span class="sig-label">${s.label}</span>${info(s.label)}</div>
        <div class="sig-value">${s.value}</div>
        <div class="sig-note">${s.note}</div>
        ${sparkSVG(s.spark)}
      </div>`).join("")}</div>`;
    // ---- curva dei rendimenti: oggi vs 6 mesi fa ----
    let curveCard = "";
    if (M.curve) {
      const c = M.curve, W = 520, H = 208, pL = 46, pB = 28, pT = 16, pR = 16;
      const all = c.now.concat(c.prev.filter(v => v != null));
      const min = Math.min(...all) - 0.2, max = Math.max(...all) + 0.2, span = (max - min) || 1;
      const X = i => pL + i * (W - pL - pR) / (c.labels.length - 1);
      const Y = v => pT + (H - pT - pB) * (1 - (v - min) / span);
      let grid = "";
      for (let k = 0; k <= 3; k++) { const gv = min + span * k / 3, yy = Y(gv); grid += `<line x1="${pL}" y1="${yy}" x2="${W - pR}" y2="${yy}" stroke="rgba(255,255,255,0.06)"/><text x="${pL - 8}" y="${yy + 4}" text-anchor="end" fill="#6e6e73" font-size="11">${fmtN(gv, 1)}%</text>`; }
      const area = `<polygon points="${X(0)},${Y(min)} ${c.now.map((v, i) => `${X(i)},${Y(v)}`).join(" ")} ${X(c.now.length - 1)},${Y(min)}" fill="url(#curveGrad)"/>`;
      const line = (pts, color, dash) =>
        `<polyline points="${pts.map((v, i) => `${X(i)},${Y(v)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"${dash ? ' stroke-dasharray="5 4"' : ""}/>` +
        pts.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="3.4" fill="${color}"/>`).join("");
      const xlab = c.labels.map((l, i) => `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" fill="#a1a1a6" font-size="12" font-weight="600">${l}</text>`).join("");
      const defs = `<defs><linearGradient id="curveGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a84ff" stop-opacity="0.26"/><stop offset="1" stop-color="#0a84ff" stop-opacity="0"/></linearGradient></defs>`;
      const vClass = c.verdict === "in irripidimento" ? "pos" : (c.verdict === "in appiattimento" ? "neg" : "muted");
      const chgCell = (n, p) => { const d = (n != null && p != null) ? n - p : null; return d == null ? "" : `<span class="${d >= 0 ? "pos" : "neg"}">${d >= 0 ? "+" : ""}${fmtN(d, 2)}</span>`; };
      const rows = c.labels.map((l, i) =>
        `<tr><td>${l}</td><td><b>${c.now[i] != null ? fmtN(c.now[i], 2) + "%" : "—"}</b></td><td>${c.prev[i] != null ? fmtN(c.prev[i], 2) + "%" : "—"}</td><td>${chgCell(c.now[i], c.prev[i])}</td></tr>`).join("");
      curveCard = `<div class="card"><h3>Curva dei rendimenti (USA)${info("_curva")}</h3>
        <div class="card-sub"><span>2s10s oggi:</span> <b>${fmtN(c.s2s10_now, 2)} pp</b>${c.s2s10_prev != null ? ` · <span>6 mesi fa:</span> <b>${fmtN(c.s2s10_prev, 2)}</b>` : ""} · <b class="${vClass}">${c.verdict}</b></div>
        <div class="curve-layout">
          <svg class="curve-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${defs}${grid}${xlab}${area}${line(c.prev, "#8e8e93", true)}${line(c.now, "#0a84ff", false)}</svg>
          <table class="curve-tbl"><thead><tr><th>Scadenza</th><th>oggi</th><th>6 mesi fa</th><th>Δ</th></tr></thead><tbody>${rows}</tbody></table>
        </div>
        <div class="legend"><span class="li"><span class="sw" style="background:#0a84ff"></span><span>oggi</span></span><span class="li"><span class="sw" style="background:#6e6e73"></span><span>6 mesi fa</span></span></div></div>`;
    }
    // ---- regime crescita/inflazione (quadrante) ----
    let regimeCard = "";
    if (M.regime) {
      const r = M.regime;
      const quads = [
        { n: "Goldilocks", sub: "crescita ↑ · inflazione ↓" },
        { n: "Surriscaldamento", sub: "crescita ↑ · inflazione ↑" },
        { n: "Stagflazione", sub: "crescita ↓ · inflazione ↑" },
        { n: "Raffreddamento", sub: "crescita ↓ · inflazione ↓" },
      ];
      const grid = `<div class="quad-grid">${quads.map((q, i) => `
        <div class="quad ${i === r.quad ? "active" : ""}"><div class="quad-n">${q.n}</div><div class="quad-s">${q.sub}</div></div>`).join("")}</div>`;
      const dirWord = d => d === "su" ? "in salita" : (d === "giù" ? "in discesa" : "stabile");
      regimeCard = `<div class="card"><h3>Regime crescita / inflazione${info("_regime")}</h3>
        <div class="card-sub"><span>Produzione industriale a/a:</span> <b>${fmtN(r.growth.yoy, 1)}%</b> (<span>${dirWord(r.growth.dir)}</span>) · <span>CPI a/a:</span> <b>${fmtN(r.inflation.yoy, 1)}%</b> (<span>${dirWord(r.inflation.dir)}</span>)</div>
        ${grid}
        ${REGIME_NOTES[r.name] ? `<p class="dg-p" style="margin-top:14px">${REGIME_NOTES[r.name]}</p>` : ""}</div>`;
    }
    // ---- le quattro classi di attivo ----
    let assetsCard = "";
    if (M.assets && M.assets.length) {
      assetsCard = `<div class="card"><h3>Le quattro classi di attivo${info("_classi")}</h3>
        <div class="card-sub">Azioni, tassi, valute e commodity: la stessa storia macro vista da quattro angoli (variazione su 6 mesi)</div>
        <div class="sig-grid">${M.assets.map(a => {
          const chg = a.chg != null ? (a.chg >= 0 ? "+" : "") + fmtN(a.chg, a.chgPct ? 1 : 2) + (a.chgPct ? "%" : " pp") : "";
          return `<div class="sig-card">
            <div class="sig-top"><span class="sig-label">${a.label}</span>${info(a.label)}</div>
            <div class="sig-value">${fmtN(a.v, a.dec)}${a.unit} ${chg ? `<span class="asset-chg ${a.chg >= 0 ? "pos" : "neg"}">${chg}</span>` : ""}</div>
            ${sparkSVG(a.spark)}
          </div>`;
        }).join("")}</div></div>`;
    }
    const TAGS = { A: "anticipatore", C: "coincidente", R: "ritardatario", M: "mercato / attese" };
    const inds = `<div class="ind-legend">${Object.entries(TAGS).map(([k, v]) =>
        `<span class="li"><span class="ind-tag tag-${k}">${k}</span><span>${v}</span></span>`).join("")}</div>
      <div class="dg-snap macro-inds">${(M.indicators || []).map(i =>
      `<div class="dgs">${i.tag ? `<span class="ind-tag tag-${i.tag}">${i.tag}</span>` : ""}<span class="dgs-n">${i.label}</span><b>${i.value}</b>${info(i.label)}</div>`).join("")}</div>`;
    // contesto del giorno: l'articolo del recap Bloomberg già importato
    // (in italiano usa la traduzione fatta in pipeline, se presente)
    const dig = ((window.TQ_NEWS || {})._market || []).filter(d => d && d.subject)[0];
    let ctx = "";
    if (dig && dig.essay) {
      const IT = (window.TQ_LANG || "it") === "it";
      const title = (IT && dig.tr && dig.tr.title) || dig.title;
      const essay = (IT && dig.tr && dig.tr.essay) || dig.essay;
      ctx = `<div class="card"><h3>Il contesto di oggi — dal Markets Daily</h3>
        <div class="card-sub">${title}</div>
        <h4 class="dg-h">${essay.heading}</h4>
        ${essay.paras.slice(0, 3).map(p => `<p class="dg-p">${p}</p>`).join("")}
        <button class="pill-btn" data-view="news" type="button">Leggi il recap completo →</button></div>`;
    }
    const recap = macroPlaybook(M);
    box.innerHTML = `
      <div class="card"><h3>Fase del ciclo economico (USA)${info("_fase")}</h3>
        <div class="card-sub">${M.why || ""} — classificazione euristica dai segnali qui sotto, non una previsione.</div>
        ${track}${signals}</div>
      ${regimeCard}
      ${curveCard}
      ${assetsCard}
      <div class="card"><h3>Indicatori</h3>
        <div class="card-sub">Fonte FRED (Federal Reserve di St. Louis), aggiornati ogni giorno</div>${inds}</div>
      ${recap}
      ${ctx}
      <p class="macro-credit">Struttura ispirata al framework di <i>Global Macro Trading</i> (G. Gliner, Bloomberg Financial).</p>`;
  }
  const macroEl = document.getElementById("macro");
  if (macroEl) macroEl.addEventListener("click", e => {
    const b = e.target.closest("[data-view]");
    if (b) showView(b.dataset.view);
  });

  // ============================================================
  // Vista PORTAFOGLIO simulato
  // ============================================================
  function setPortWeight(t, w) {
    if (!(w >= 0)) w = 0;
    PORT[t] = Math.round(w * 10) / 10;
    savePort();
    renderPortfolio();
    if (current) updateCoPortfolio();
  }
  function renderPortfolio() {
    const box = $("#portfolioBody");
    if (!box) return;
    const IT = (window.TQ_LANG || "it") === "it";
    const T = (it, en) => IT ? it : en;
    const tickers = Object.keys(PORT).filter(t => COMPANIES[t]);
    const cnt = $("#portHeadCount");
    if (cnt) cnt.textContent = tickers.length ? `${tickers.length} ${tickers.length === 1 ? T("posizione", "position") : T("posizioni", "positions")}` : "";
    const pc = $("#portCount"); if (pc) pc.textContent = tickers.length || "";
    if (!tickers.length) {
      box.innerHTML = `<div class="empty-note">${T("Il portafoglio è vuoto.<br>Apri una società e premi ＋ per aggiungerla, poi torna qui per regolare i pesi.", "The portfolio is empty.<br>Open a company and press ＋ to add it, then come back to adjust the weights.")}</div>`;
      return;
    }
    const rows = tickers.map(t => {
      const c = COMPANIES[t], s = Engine.computeAll(c, getOv(t)).synth;
      return { t, c, w: +PORT[t] || 0, rating: s.finalScore, lab: s.finalLabel, up: s.avgUp, sector: (c.sector || "").split(" — ")[0] };
    }).sort((a, b) => b.w - a.w);
    const totW = rows.reduce((a, r) => a + r.w, 0) || 1;
    const wRating = rows.reduce((a, r) => a + r.w * r.rating, 0) / totW;
    const upRows = rows.filter(r => isFinite(r.up));
    const upW = upRows.reduce((a, r) => a + r.w, 0) || 1;
    const wUp = upRows.reduce((a, r) => a + r.w * r.up, 0) / upW;

    const bySec = {};
    rows.forEach(r => { bySec[r.sector] = (bySec[r.sector] || 0) + r.w; });
    const secBars = Object.entries(bySec).sort((a, b) => b[1] - a[1]).map(([sec, w]) =>
      `<div class="exp-row"><span class="exp-lab">${sec}</span><div class="exp-bar"><span style="width:${(w / totW * 100).toFixed(1)}%"></span></div><span class="exp-pct">${fmtN(w / totW * 100, 0)}%</span></div>`).join("");

    const prof = { cyc: 0, def: 0, rate: 0 };
    rows.forEach(r => { const ks = macroProfile(r.c).map(x => x.k); if (ks.includes("cyc") || ks.includes("grw")) prof.cyc += r.w; if (ks.includes("def")) prof.def += r.w; if (ks.includes("rate")) prof.rate += r.w; });
    const profBar = (lab, w, tone) => `<div class="exp-row"><span class="exp-lab">${lab}</span><div class="exp-bar"><span class="bar-${tone}" style="width:${(w / totW * 100).toFixed(1)}%"></span></div><span class="exp-pct">${fmtN(w / totW * 100, 0)}%</span></div>`;

    const sumWarn = Math.abs(totW - 100) > 0.5;
    const posRows = rows.map(r => {
      const col = ratingColorHex(r.rating);
      return `<tr>
        <td><button class="port-name" data-port-open="${r.t}"><span class="pn-logo" style="background:linear-gradient(135deg,${r.c.color1},${r.c.color2})">${r.t[0]}</span>${r.c.name}</button></td>
        <td class="port-w"><input type="number" min="0" step="0.5" value="${r.w}" data-port-w="${r.t}" aria-label="peso"> <span class="pw-pct">${fmtN(r.w / totW * 100, 0)}%</span></td>
        <td><span class="score-pill" style="background:${col}22;color:${col};border:1px solid ${col}55">${r.lab}</span></td>
        <td class="${cls(r.up)}">${signP(r.up)}</td>
        <td><button class="port-rm" data-port-rm="${r.t}" aria-label="rimuovi">✕</button></td>
      </tr>`;
    }).join("");

    box.innerHTML = `
      <div class="kpi-row port-kpis">
        <div class="kpi"><div class="kpi-label">${T("Rating medio pesato", "Weighted avg. rating")}</div><div class="kpi-value" style="color:${ratingColorHex(wRating)}">${fmtN(wRating, 1)}</div><div class="kpi-sub">${T("su 10", "out of 10")}</div></div>
        <div class="kpi"><div class="kpi-label">${T("Upside medio pesato", "Weighted avg. upside")}</div><div class="kpi-value ${cls(wUp)}">${signP(wUp)}</div><div class="kpi-sub">${upRows.length < rows.length ? T("esclude i target n.d.", "excludes n/a targets") : ""}</div></div>
        <div class="kpi"><div class="kpi-label">${T("Posizioni", "Positions")}</div><div class="kpi-value">${rows.length}</div><div class="kpi-sub ${sumWarn ? "neg" : "pos"}">${T("somma pesi", "weights sum")} ${fmtN(totW, 0)}${sumWarn ? " ⚠︎" : " ✓"}</div></div>
      </div>
      <div class="card">
        <div class="port-head"><h3>${T("Posizioni", "Positions")}</h3>
          <div class="port-tools"><button class="pill-btn" data-port-equal type="button">${T("Equipesa", "Equal weight")}</button><button class="pill-btn" data-port-norm type="button">${T("Normalizza a 100", "Normalize to 100")}</button></div>
        </div>
        <div class="tbl-wrap"><table class="tbl port-tbl"><thead><tr><th>${T("Società", "Company")}</th><th>${T("Peso", "Weight")}</th><th>Rating</th><th>Upside</th><th></th></tr></thead><tbody>${posRows}</tbody></table></div>
      </div>
      <div class="grid-2">
        <div class="card"><h3>${T("Esposizione settoriale", "Sector exposure")}</h3><div class="exp-list">${secBars}</div></div>
        <div class="card"><h3>${T("Profilo macro del portafoglio", "Portfolio macro profile")}</h3>
          <div class="card-sub">${T("Quanto pesano i profili ciclico, difensivo e sensibile ai tassi", "How much cyclical, defensive and rate-sensitive profiles weigh")}</div>
          <div class="exp-list">${profBar(T("Ciclico / growth", "Cyclical / growth"), prof.cyc, "orange")}${profBar(T("Difensivo", "Defensive"), prof.def, "green")}${profBar(T("Sensibile ai tassi", "Rate-sensitive"), prof.rate, "blue")}</div>
        </div>
      </div>`;
  }
  const portBodyEl = $("#portfolioBody");
  if (portBodyEl) {
    portBodyEl.addEventListener("change", e => {
      const w = e.target.closest("[data-port-w]");
      if (w) setPortWeight(w.dataset.portW, parseFloat(w.value));
    });
    portBodyEl.addEventListener("click", e => {
      const open = e.target.closest("[data-port-open]");
      if (open) return selectCompany(open.dataset.portOpen);
      const rm = e.target.closest("[data-port-rm]");
      if (rm) return togglePort(rm.dataset.portRm);
      if (e.target.closest("[data-port-equal]")) {
        const ts = Object.keys(PORT).filter(t => COMPANIES[t]);
        const w = Math.round(1000 / ts.length) / 10;
        ts.forEach(t => PORT[t] = w); savePort(); renderPortfolio(); return;
      }
      if (e.target.closest("[data-port-norm]")) {
        const ts = Object.keys(PORT).filter(t => COMPANIES[t]);
        const tot = ts.reduce((a, t) => a + (+PORT[t] || 0), 0) || 1;
        ts.forEach(t => PORT[t] = Math.round(PORT[t] / tot * 1000) / 10); savePort(); renderPortfolio(); return;
      }
    });
  }

  // ---- Navigazione: sidebar a sinistra ----
  const VIEWS = ["landing", "allstocks", "news", "macro", "portfolio", "dashboard"];
  function showView(name) {
    VIEWS.forEach(v => { const elv = $("#" + v); if (elv) elv.classList.toggle("hidden", v !== name); });
    document.querySelectorAll("#sideNav button").forEach(b =>
      b.classList.toggle("active", b.dataset.view === name));
    if (name === "allstocks") { renderAll(); const s = $("#allSearch"); if (s) s.focus(); }
    if (name === "news") renderNews();
    if (name === "macro") renderMacro();
    if (name === "portfolio") renderPortfolio();
    if (name !== "dashboard") setHash(name === "landing" ? "" : name);   // deep-link
    window.scrollTo({ top: 0 });
  }
  $("#sideNav").addEventListener("click", e => {
    const b = e.target.closest("button[data-view]");
    if (b) showView(b.dataset.view);
  });
  $("#brandHome").addEventListener("click", () => showView("landing"));

  // ---- deep-link: l'URL riflette dove sei (#TICKER o #vista), condivisibile ----
  let suppressHash = false;
  function setHash(h) {
    const nh = "#" + (h || "home");
    if (location.hash === nh) return;
    suppressHash = true;
    location.hash = nh;
  }
  function applyHash() {
    const h = decodeURIComponent((location.hash || "").replace(/^#/, "")).trim();
    const up = h.toUpperCase();
    if (COMPANIES[h]) return selectCompany(h);
    if (COMPANIES[up]) return selectCompany(up);
    if (["allstocks", "news", "macro", "portfolio"].includes(h)) return showView(h);
    showView("landing");
  }
  window.addEventListener("hashchange", () => {
    if (suppressHash) { suppressHash = false; return; }
    applyHash();
  });

  // tasto Indietro della scheda società → torna alla lista di provenienza
  const coBackEl = $("#coBack");
  if (coBackEl) coBackEl.addEventListener("click", () => showView(lastListView));

  // tendina Impostazioni (si apre sotto il bottone; le voci sono in solo testo)
  const settingsToggleEl = $("#settingsToggle");
  if (settingsToggleEl) settingsToggleEl.addEventListener("click", () => {
    const hidden = $("#settingsMenu").classList.toggle("hidden");
    settingsToggleEl.classList.toggle("open", !hidden);
    settingsToggleEl.setAttribute("aria-expanded", String(!hidden));
  });
  // sottovoce "Lingua" → mostra/nasconde le opzioni (testo semplice)
  const langRowEl = $("#langRow");
  if (langRowEl) langRowEl.addEventListener("click", () => {
    const hidden = $("#langSwitch").classList.toggle("hidden");
    langRowEl.classList.toggle("open", !hidden);
    langRowEl.setAttribute("aria-expanded", String(!hidden));
  });

  // barra laterale comprimibile (stato ricordato tra le sessioni)
  const SIDE_KEY = "tq_sidebar";
  try { if (localStorage.getItem(SIDE_KEY) === "collapsed") $("#sidebar").classList.add("collapsed"); } catch (e) {}
  $("#sideToggle").addEventListener("click", () => {
    const collapsed = $("#sidebar").classList.toggle("collapsed");
    try { localStorage.setItem(SIDE_KEY, collapsed ? "collapsed" : "open"); } catch (e) {}
  });

  // click su card (apre la società) e sulla stella (watchlist)
  const gridClick = e => {
    const star = e.target.closest("[data-star]");
    if (star) { e.stopPropagation(); toggleWatch(star.dataset.star); return; }
    const b = e.target.closest(".board-card");
    if (b) selectCompany(b.dataset.t);
  };
  $("#allGrid").addEventListener("click", gridClick);

  // board "In evidenza": rimossa dalla home, ma i controlli restano opzionali
  const boardGridEl = $("#boardGrid");
  if (boardGridEl) boardGridEl.addEventListener("click", gridClick);
  const boardSortEl = $("#boardSort");
  if (boardSortEl) boardSortEl.addEventListener("click", e => {
    const b = e.target.closest("button[data-sort]"); if (!b) return;
    boardSort = b.dataset.sort;
    boardSortEl.querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderBoard();
  });
  const boardDirEl = $("#boardDir");
  if (boardDirEl) boardDirEl.addEventListener("click", e => {
    const b = e.target.closest("button[data-dir]"); if (!b) return;
    featuredDir = b.dataset.dir;
    boardDirEl.querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderBoard();
  });

  // Home esplicativa: CTA "Esplora tutte le aziende" e "Apri un esempio"
  const landingEl = $("#landing");
  if (landingEl) landingEl.addEventListener("click", e => {
    const goto = e.target.closest("[data-view]");
    if (goto) { showView(goto.dataset.view); return; }
    if (e.target.closest("[data-example]")) {
      const top = sortBy(computeList(), "rating")[0];
      if (top) selectCompany(top.t);
    }
  });
  $("#allSort").addEventListener("click", e => {
    const b = e.target.closest("button[data-sort]"); if (!b) return;
    allSort = b.dataset.sort;
    $("#allSort").querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderAll();
  });
  $("#allSearch").addEventListener("input", e => { allQuery = e.target.value; renderAll(); });
  // filtri numerici: il bottone alterna ≥/≤, l'input vuoto disattiva il filtro
  const wireFilt = (opId, valId, key) => {
    const opEl = $(opId), valEl = $(valId);
    if (!opEl || !valEl) return;
    opEl.addEventListener("click", () => {
      numFilt[key].op = numFilt[key].op === "ge" ? "le" : "ge";
      opEl.textContent = numFilt[key].op === "ge" ? "≥" : "≤";
      renderAll();
    });
    valEl.addEventListener("input", () => {
      const v = parseFloat(valEl.value);
      numFilt[key].val = isFinite(v) ? v : null;
      renderAll();
    });
  };
  wireFilt("#fRatingOp", "#fRatingVal", "rating");
  wireFilt("#fUpOp", "#fUpVal", "upside");
  // selettore Tutte / ★ Watchlist dentro "Tutte le aziende"
  const allScopeEl = $("#allScope");
  if (allScopeEl) allScopeEl.addEventListener("click", e => {
    const b = e.target.closest("button[data-scope]"); if (!b) return;
    allScope = b.dataset.scope;
    allScopeEl.querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderAll();
  });

  // stella nell'header della società
  function updateCoWatch() {
    const btn = $("#coWatch");
    if (!btn || !current) return;
    const t = current.company._key || current.company.ticker;
    const on = WATCH.has(t);
    btn.textContent = on ? "★" : "☆";
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-label", on ? "Rimuovi dalla watchlist" : "Aggiungi alla watchlist");
  }
  $("#coWatch").addEventListener("click", () => {
    if (!current) return;
    toggleWatch(current.company._key || current.company.ticker);
  });
  // bottone "aggiungi al portafoglio" nell'header
  function updateCoPortfolio() {
    const btn = $("#coPortfolio");
    if (!btn || !current) return;
    const t = current.company._key || current.company.ticker;
    const on = PORT[t] != null;
    btn.textContent = on ? "✓" : "＋";
    btn.classList.toggle("on", on);
    const b = $("#portCount"); if (b) b.textContent = Object.keys(PORT).length || "";
  }
  const coPortfolioEl = $("#coPortfolio");
  if (coPortfolioEl) coPortfolioEl.addEventListener("click", () => {
    if (current) togglePort(current.company._key || current.company.ticker);
  });
  // link "apri la Macro" nella riga di contesto macro della scheda
  const coMacroEl = $("#coMacro");
  if (coMacroEl) coMacroEl.addEventListener("click", e => {
    if (e.target.closest("[data-view]")) showView("macro");
  });

  // ---- sensitività interattiva del DCF ("E se…") ----
  function updateWhatIf(panel) {
    if (!panel || !current) return;
    const val = k => parseFloat(panel.querySelector(`[data-whatif="${k}"]`).value);
    const wacc = val("wacc"), gRaw = val("g"), exitM = val("exitM");
    const g = Math.min(gRaw, wacc - 0.005);                 // g < WACC (Gordon)
    const cur = current.company.currency;
    const res = Engine.dcfWhatIf(current, { wacc, g, exitM });
    const set = (k, txt, cl) => { const el = panel.querySelector(`[data-wi-out="${k}"]`); if (el) { el.textContent = txt; if (cl != null) el.className = "wi-v " + cl; } };
    set("wacc", fmtP(wacc)); set("g", fmtP(gRaw)); set("exitM", fmtX(exitM, 1));
    set("fair", fmtPrice(res.fair, cur)); set("upside", signP(res.upside), cls(res.upside));
  }
  const sectionsEl = $("#sections");
  if (sectionsEl) {
    sectionsEl.addEventListener("input", e => {
      if (e.target.matches("[data-whatif]")) updateWhatIf(e.target.closest("[data-whatif-panel]"));
    });
    sectionsEl.addEventListener("click", e => {
      if (!e.target.closest("[data-wi-reset]") || !current) return;
      const panel = e.target.closest("[data-whatif-panel]");
      const base = { wacc: current.wacc.wacc, g: current.dcf.g, exitM: current.dcf.exitM };
      panel.querySelector('[data-whatif="wacc"]').value = base.wacc.toFixed(4);
      panel.querySelector('[data-whatif="g"]').value = base.g.toFixed(4);
      panel.querySelector('[data-whatif="exitM"]').value = base.exitM.toFixed(1);
      updateWhatIf(panel);
    });
  }

  // ============================================================
  // SVG chart helpers
  // ============================================================
  // scala "carina": tacche a valori arrotondati (0, 200k, 400k…) invece di frazioni del massimo
  function niceScale(min, max, ticks) {
    if (!(max > min)) max = min + 1;
    const niceNum = (range, round) => {
      const exp = Math.floor(Math.log10(range));
      const f = range / Math.pow(10, exp);
      const nf = round ? (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10)
                       : (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10);
      return nf * Math.pow(10, exp);
    };
    const step = niceNum(niceNum(max - min, false) / ticks, true);
    return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
  }

  function barChart(labels, series, opts = {}) {
    // series: [{name, data, color}]
    const W = 640, H = 248, padL = 58, padB = 28, padT = 14;
    const all = series.flatMap(s => s.data).filter(isFinite);
    const sc = niceScale(Math.min(...all, 0), Math.max(...all, 0), 4);
    const minV = sc.min, maxV = sc.max, span = (maxV - minV) || 1;
    const y = v => padT + (H - padT - padB) * (1 - (v - minV) / span);
    const n = labels.length, groupW = (W - padL - 12) / n;
    const bw = Math.min(30, (groupW - 10) / series.length);
    let bars = "", grid = "", xlab = "";
    // gridlines a valori arrotondati; la linea dello zero è più marcata
    for (let v = minV; v <= maxV + sc.step * 1e-6; v += sc.step) {
      const yy = y(v), zero = Math.abs(v) < sc.step / 2;
      grid += `<line x1="${padL}" y1="${yy}" x2="${W - 6}" y2="${yy}" stroke="rgba(255,255,255,${zero ? 0.16 : 0.06})"/>` +
              `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#6e6e73" font-size="10">${fmtM(v)}</text>`;
    }
    labels.forEach((lb, i) => {
      const cx = padL + groupW * i + groupW / 2;
      series.forEach((s, k) => {
        const v = s.data[i];
        if (!isFinite(v)) return;
        const x = cx - (bw * series.length) / 2 + k * bw;
        const y0 = y(0), y1 = y(v);
        bars += `<rect x="${x}" y="${Math.min(y0, y1)}" width="${bw - 3}" height="${Math.abs(y0 - y1)}" rx="3" fill="${s.color}" opacity="${opts.estFrom != null && i >= opts.estFrom ? 0.55 : 0.95}"><title>${lb} · ${s.name}: ${fmtM(v)}</title></rect>`;
      });
      xlab += `<text x="${cx}" y="${H - 6}" text-anchor="middle" fill="#a1a1a6" font-size="10.5">${lb}</text>`;
    });
    const legend = series.map(s => `<span class="li"><span class="sw" style="background:${s.color}"></span>${s.name}</span>`).join("");
    const estNote = opts.estFrom != null ? `<span class="li"><span class="sw" style="background:rgba(255,255,255,0.35)"></span>${opts.estLabel || "anni di stima (trasparenti)"}</span>` : "";
    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.aria || 'Grafico a barre'}">${grid}${bars}${xlab}</svg><div class="legend">${legend}${estNote}</div></div>`;
  }

  function lineChart(labels, series, opts = {}) {
    const W = 640, H = 220, padL = 54, padB = 26, padT = 12;
    const all = series.flatMap(s => s.data).filter(isFinite);
    const maxV = Math.max(...all), minV = Math.min(...all);
    const span = (maxV - minV) || 1;
    const y = v => padT + (H - padT - padB) * (1 - (v - minV) / span);
    const x = i => padL + (W - padL - 16) * (labels.length === 1 ? 0.5 : i / (labels.length - 1));
    let grid = "", xlab = "";
    for (let i = 0; i <= 4; i++) {
      const v = minV + span * i / 4, yy = y(v);
      grid += `<line x1="${padL}" y1="${yy}" x2="${W - 6}" y2="${yy}" stroke="rgba(255,255,255,0.06)"/>` +
              `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#6e6e73" font-size="10">${opts.pct ? fmtP(v, 0) : fmtM(v)}</text>`;
    }
    labels.forEach((lb, i) => { xlab += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" fill="#a1a1a6" font-size="10.5">${lb}</text>`; });
    const paths = series.map(s => {
      const pts = s.data.map((v, i) => isFinite(v) ? `${x(i)},${y(v)}` : null).filter(Boolean);
      const dots = s.data.map((v, i) => isFinite(v) ? `<circle cx="${x(i)}" cy="${y(v)}" r="3.2" fill="${s.color}"><title>${labels[i]} · ${s.name}: ${opts.pct ? fmtP(v) : fmtM(v)}</title></circle>` : "").join("");
      return `<polyline points="${pts.join(" ")}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round"/>${dots}`;
    }).join("");
    const legend = series.map(s => `<span class="li"><span class="sw" style="background:${s.color}"></span>${s.name}</span>`).join("");
    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.aria || 'Grafico a linee'}">${grid}${paths}${xlab}</svg><div class="legend">${legend}</div></div>`;
  }

  function scatterChart(points, reg, opts = {}) {
    // points: [{x, y, name, main}] · reg: {slope, intercept}
    const W = 640, H = 420, padL = 60, padR = 26, padB = 46, padT = 24;
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    // dominio con margine: niente 0 forzato, così i punti riempiono l'area
    const padDom = (min, max, frac) => {
      const span = (max - min) || Math.abs(max) || 1;
      return [min - span * frac, max + span * frac];
    };
    const [minX, maxX] = padDom(Math.min(...xs), Math.max(...xs), 0.14);
    let [minY, maxY] = padDom(Math.min(...ys), Math.max(...ys), 0.14);
    if (minY < 0 && Math.min(...ys) >= 0) minY = 0;
    const sx = (maxX - minX) || 1, sy = (maxY - minY) || 1;
    const X = v => padL + (W - padL - padR) * (v - minX) / sx;
    const Y = v => padT + (H - padT - padB) * (1 - (v - minY) / sy);
    const x0 = padL, x1 = W - padR, y0 = padT, y1 = H - padT - padB + padT;

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const v = minY + sy * i / 4;
      grid += `<line x1="${x0}" y1="${Y(v)}" x2="${x1}" y2="${Y(v)}" stroke="rgba(255,255,255,0.07)"/>` +
              `<text x="${x0 - 9}" y="${Y(v) + 4}" text-anchor="end" fill="#6e6e73" font-size="11">${fmtN(v, 1)}x</text>`;
      const vx = minX + sx * i / 4;
      grid += `<line x1="${X(vx)}" y1="${y0}" x2="${X(vx)}" y2="${y1}" stroke="rgba(255,255,255,0.04)"/>` +
              `<text x="${X(vx)}" y="${H - 26}" text-anchor="middle" fill="#6e6e73" font-size="11">${fmtP(vx, 0)}</text>`;
    }
    // etichette degli assi
    grid += `<text x="${(x0 + x1) / 2}" y="${H - 7}" text-anchor="middle" fill="#a1a1a6" font-size="11.5" font-weight="600">${opts.xLabel || "Crescita attesa (CAGR)"}</text>`;
    grid += `<text x="14" y="${(y0 + y1) / 2}" text-anchor="middle" fill="#a1a1a6" font-size="11.5" font-weight="600" transform="rotate(-90 14 ${(y0 + y1) / 2})">${opts.yLabel || "Multiplo"}</text>`;

    // retta di regressione confinata nell'area del grafico (clip)
    const clipId = "clip" + Math.random().toString(36).slice(2, 8);
    const line = `<defs><clipPath id="${clipId}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/></clipPath></defs>` +
      `<line clip-path="url(#${clipId})" x1="${X(minX)}" y1="${Y(reg.intercept + reg.slope * minX)}" x2="${X(maxX)}" y2="${Y(reg.intercept + reg.slope * maxX)}" stroke="#5e5ce6" stroke-width="2.2" stroke-dasharray="7 6"/>`;

    // punti: peer grigi con etichetta, società in blu evidenziata
    const dots = points.map(p => {
      const cx = X(p.x), cy = Y(p.y);
      const labelUp = cy > y0 + 26;   // etichetta sopra se c'è spazio, sennò sotto
      const ly = labelUp ? cy - 12 : cy + 20;
      if (p.main) {
        return `<circle cx="${cx}" cy="${cy}" r="10" fill="rgba(10,132,255,0.25)"/>` +
          `<circle cx="${cx}" cy="${cy}" r="6" fill="#0a84ff" stroke="#fff" stroke-width="1.4"><title>${p.name}: ${fmtP(p.x)} · ${fmtN(p.y, 1)}x</title></circle>` +
          `<text x="${cx}" y="${labelUp ? cy - 16 : cy + 24}" text-anchor="middle" fill="#0a84ff" font-size="12" font-weight="700">${p.name}</text>`;
      }
      return `<circle cx="${cx}" cy="${cy}" r="4.5" fill="rgba(255,255,255,0.55)"><title>${p.name}: ${fmtP(p.x)} · ${fmtN(p.y, 1)}x</title></circle>` +
        `<text x="${cx}" y="${ly}" text-anchor="middle" fill="#6e6e73" font-size="10">${p.name}</text>`;
    }).join("");
    const legend = `<div class="legend"><span class="li"><span class="sw" style="background:#0a84ff"></span>${opts.mainLabel || "Società analizzata"}</span><span class="li"><span class="sw" style="background:rgba(255,255,255,0.55)"></span>Peer</span><span class="li"><span class="sw" style="background:#5e5ce6"></span>Retta di regressione</span></div>`;
    return `<div class="chart-box chart-fill"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.aria || 'Regressione'}">${grid}${line}${dots}</svg>${legend}</div>`;
  }

  // ============================================================
  // Table helper
  // ============================================================
  function tbl(head, rows, fixed) {
    // fixed=true: colonne a larghezza fissa uguale (label + N-3 valori + 2 CAGR),
    // così tabelle diverse della stessa sezione allineano perfettamente le colonne
    let colgroup = "", tcls = "tbl";
    if (fixed) {
      tcls = "tbl tbl-fixed";
      colgroup = "<colgroup>" + head.map((_, i) =>
        `<col class="${i === 0 ? "c-lab" : i >= head.length - 2 ? "c-cagr" : "c-num"}">`).join("") + "</colgroup>";
    }
    const thead = `<thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead>`;
    const tbody = `<tbody>${rows.map(r => {
      if (r.section) return `<tr class="row-section"><td colspan="${head.length}">${r.section}</td></tr>`;
      const c = r.cls || "";
      return `<tr class="${c}">${r.cells.map((x, i) => `<td class="${r.cellCls && r.cellCls[i] ? r.cellCls[i] : ""}">${x}</td>`).join("")}</tr>`;
    }).join("")}</tbody>`;
    return `<div class="tbl-wrap"><table class="${tcls}">${colgroup}${thead}${tbody}</table></div>`;
  }

  const scoreColor = (v, max) => {
    const t = v / max;
    return t >= 0.72 ? "rgba(48,209,88,0.18); color:#30d158" : t >= 0.45 ? "rgba(255,214,10,0.15); color:#ffd60a" : "rgba(255,69,58,0.16); color:#ff453a";
  };
  const pill = (txt, v, max) => `<span class="score-pill" style="background:${scoreColor(v, max)}">${txt}</span>`;

  // ============================================================
  // Company rendering
  // ============================================================
  let lastListView = "landing";        // vista da cui si è aperta la società (per il tasto Indietro)
  function selectCompany(t) {
    const c = COMPANIES[t];
    if (!c) return;
    const cur = VIEWS.find(v => v !== "dashboard" && !$("#" + v).classList.contains("hidden"));
    if (cur) lastListView = cur;
    current = Engine.computeAll(c, getOv(t));
    current.company._key = t;          // chiave del dizionario (per watchlist/override)
    window.TQ_TICKER = t;              // per ripristinare la schermata al cambio lingua
    showView("dashboard");
    renderHeader(current);
    updateCoWatch();
    renderSections(current);
    activateSection("sintesi");
    setHash(t);                        // deep-link condivisibile #TICKER
    window.scrollTo({ top: 0 });
  }

  // ricalcola la società corrente dopo una modifica manuale,
  // mantenendo la sezione attiva e la posizione di scroll
  function refreshCompany() {
    if (!current) return;
    const t = current.company._key;
    const active = document.querySelector(".section-nav button.active");
    const sec = active ? active.dataset.sec : "sintesi";
    const y = window.scrollY;
    current = Engine.computeAll(COMPANIES[t], getOv(t));
    current.company._key = t;
    renderHeader(current);
    updateCoWatch();
    renderSections(current);
    activateSection(sec);
    window.scrollTo({ top: y });
    renderBoard();                      // le liste riflettono i nuovi giudizi
  }

  // profilo di sensibilità macro di una società (settore + beta di settore)
  function macroProfile(c) {
    const sec = (c.sector || "").toLowerCase();
    const beta = (c.wacc && c.wacc.sectorBeta) || 1;
    const has = re => re.test(sec);
    const tags = [];
    const IT = (window.TQ_LANG || "it") === "it";
    const T = (it, en) => IT ? it : en;
    if (has(/defensive|healthcare|utilit/)) tags.push({ label: T("Difensiva", "Defensive"), tone: "green", k: "def" });
    if (has(/cyclical|industrial|energy|material|auto|semiconduct/)) tags.push({ label: T("Ciclica", "Cyclical"), tone: "orange", k: "cyc" });
    if (has(/financial|bank|utilit|real estate/)) tags.push({ label: T("Sensibile ai tassi", "Rate-sensitive"), tone: "blue", k: "rate" });
    if (has(/technolog|software|communication|semiconduct/)) tags.push({ label: T("Growth / Tech", "Growth / Tech"), tone: "indigo", k: "grw" });
    if (beta >= 1.25) tags.push({ label: T("Alto beta", "High beta"), tone: "red", k: "cyc" });
    else if (beta <= 0.85) tags.push({ label: T("Basso beta", "Low beta"), tone: "teal", k: "def" });
    // dedup per etichetta, max 3
    const seen = new Set();
    return tags.filter(t => !seen.has(t.label) && seen.add(t.label)).slice(0, 3);
  }
  // frase che collega il profilo della società al regime macro corrente
  function macroLink(c) {
    const M = window.TQ_MACRO;
    if (!M || M.regime == null) return "";
    const IT = (window.TQ_LANG || "it") === "it";
    const T = (it, en) => IT ? it : en;
    const ks = macroProfile(c).map(t => t.k);
    const lean = ks.includes("cyc") || ks.includes("grw") ? 1 : (ks.includes("def") ? -1 : 0);   // 1=ciclica, -1=difensiva
    const quad = M.regime.quad;   // 0 Goldilocks, 1 Surriscaldamento, 2 Stagflazione, 3 Raffreddamento
    // quanto il regime "premia" i ciclici (+) o le difensive (−)
    const favCyc = [1, 0, -1, 0][quad];
    const regName = T(["Goldilocks", "Surriscaldamento", "Stagflazione", "Raffreddamento"][quad], ["Goldilocks", "Overheating", "Stagflation", "Cooling"][quad]);
    let verdict;
    if (lean === 0) verdict = T("profilo neutro rispetto al ciclo.", "neutral profile versus the cycle.");
    else if (lean * favCyc > 0) verdict = lean > 0 ? T("il regime attuale tende a premiare i profili ciclici come questo.", "the current regime tends to reward cyclical profiles like this one.") : T("il regime attuale tende a favorire i profili difensivi come questo.", "the current regime tends to favor defensive profiles like this one.");
    else if (lean * favCyc < 0) verdict = lean > 0 ? T("in questo regime i profili ciclici come questo tendono a soffrire.", "in this regime cyclical profiles like this one tend to struggle.") : T("in questo regime le difensive contano meno, il rischio è essere troppo prudenti.", "in this regime defensives matter less; the risk is being too cautious.");
    else verdict = T("regime misto per questo profilo.", "mixed regime for this profile.");
    return `${T("Contesto macro", "Macro context")}: <b>${regName}</b> — ${verdict} <button class="pill-link" data-view="macro" type="button">${T("apri la Macro →", "open Macro →")}</button>`;
  }

  function renderHeader(D) {
    const c = D.company;
    const logo = $("#coLogo");
    logo.textContent = c.ticker[0];
    logo.style.background = `linear-gradient(135deg, ${c.color1}, ${c.color2})`;
    $("#coName").textContent = c.name;
    $("#coMeta").textContent = `${c.ticker} · ${c.exchange} · ${c.sector} · ${c.country}`;
    const tagsEl = $("#coTags");
    if (tagsEl) tagsEl.innerHTML = macroProfile(c).map(t => `<span class="co-tag tag-${t.tone}">${t.label}</span>`).join("");
    const macroEl2 = $("#coMacro");
    if (macroEl2) macroEl2.innerHTML = macroLink(c);
    updateCoPortfolio();
    const s = D.synth;
    $("#coKpis").innerHTML = `
      <div class="kpi"><div class="kpi-label">Prezzo</div><div class="kpi-value">${fmtPrice(c.price, c.currency)}</div><div class="kpi-sub">attuale</div></div>
      <div class="kpi"><div class="kpi-label">Target medio</div><div class="kpi-value">${fmtPrice(s.avgTarget, c.currency)}</div><div class="kpi-sub ${cls(s.avgUp)}">${signP(s.avgUp)}</div></div>
      <div class="kpi"><div class="kpi-label">Rating</div><div class="kpi-value">${s.finalLabel}</div><div class="kpi-sub">${s.giudizio}</div></div>
      <div class="kpi"><div class="kpi-label">WACC</div><div class="kpi-value">${fmtP(D.wacc.wacc)}</div><div class="kpi-sub">ke ${fmtP(D.wacc.ke)} · kd ${fmtP(D.wacc.kd)}</div></div>`;
  }

  // ---------- sections ----------
  function renderSections(D) {
    const box = $("#sections");
    box.innerHTML = "";
    const add = (id, html) => { const s = el("section", "sec", html); s.id = "sec-" + id; box.appendChild(s); };

    add("sintesi", secSintesi(D));
    add("riclassifiche", secRiclassifiche(D));
    add("business", secBusiness(D));
    add("finanziario", secFinanziario(D));
    add("rating", secRating(D));
    add("liquidita", secLiquidita(D));
    add("qualitativo", secQualitativo(D));
    add("multipli", secMultipli(D));
    add("peer", secPeer(D));
    add("wacc", secWacc(D));
    add("dcf", secDcf(D));
  }

  function activateSection(id) {
    document.querySelectorAll(".sec").forEach(s => s.classList.toggle("visible", s.id === "sec-" + id));
    document.querySelectorAll(".section-nav button").forEach(b => b.classList.toggle("active", b.dataset.sec === id));
  }
  $("#sectionNav").addEventListener("click", e => {
    const b = e.target.closest("button[data-sec]");
    if (b) { activateSection(b.dataset.sec); window.scrollTo({ top: 0, behavior: "smooth" }); }
  });

  // ---- controlli dell'analista dentro le sezioni ----
  $("#sections").addEventListener("click", e => {
    if (!current) return;
    const t = current.company._key;
    // test di rilevanza: Auto (rimuove override) / SI (true) / NO (false)
    const relBtn = e.target.closest(".seg[data-rel] button");
    if (relBtn) {
      const method = relBtn.closest(".seg").dataset.rel;
      const v = relBtn.dataset.val;
      setOv(t, "relevance", method, v === "auto" ? null : v === "1");
      refreshCompany();
      return;
    }
    // ripristino giudizi automatici
    const reset = e.target.closest(".ov-reset");
    if (reset) {
      clearOvSection(t, reset.dataset.ovSec);
      refreshCompany();
    }
  });
  $("#sections").addEventListener("change", e => {
    if (!current) return;
    const sel = e.target.closest(".ov-select");
    if (!sel) return;
    const t = current.company._key;
    const section = sel.dataset.ovSec;
    const key = section === "qualitative" ? sel.dataset.ovKey : sel.dataset.ovKey;
    const val = parseInt(sel.value, 10);
    // se il valore scelto coincide con quello automatico, rimuove l'override
    const auto = section === "business" ? current.company.business[key]
               : current.company.qualitative[parseInt(key, 10)];
    setOv(t, section, key, val === auto ? null : val);
    refreshCompany();
  });

  // ============================================================
  // 11. SINTESI
  // ============================================================
  function secSintesi(D) {
    const c = D.company, s = D.synth, cur = c.currency;
    // test di rilevanza: automatico (regole delle slide) + forzatura manuale
    const tpCards = s.targets.map(t => {
      const reason = t.mode === "manual"
        ? (t.relevant ? "Forzato manualmente su SI" : "Forzato manualmente su NO")
        : (t.relevant ? "Auto: metodo applicabile" : "Auto: escluso — " + t.reason);
      return `
      <div class="tp-card ${t.relevant ? "" : "tp-excluded"}">
        <div class="t">${t.label}</div>
        <div class="p">${fmtPrice(t.tp, cur)}</div>
        <div class="d ${cls(t.up)}">${signP(t.up)} vs prezzo</div>
        <div class="rel-row">
          <span class="rel-label">Rilevante</span>
          <div class="seg seg-mini" data-rel="${t.key}">
            <button data-val="auto" class="${t.mode === "auto" ? "active" : ""}">Auto</button>
            <button data-val="1" class="${t.mode === "manual" && t.relevant ? "active" : ""}">SI</button>
            <button data-val="0" class="${t.mode === "manual" && !t.relevant ? "active" : ""}">NO</button>
          </div>
        </div>
        <div class="rel-reason ${t.relevant ? "" : "rel-reason-off"}">${reason}</div>
      </div>`;
    }).join("");
    const notches = [
      ["Score della rating matrix", `${s.matrixCell} (${fmtN(s.matrixScore, 2)})`],
      ["Impatto della valutazione sulla liquidità (in notch)", (s.liqNotch >= 0 ? "+" : "") + s.liqNotch],
      ["Impatto della valutazione qualitativa di mercato (in notch)", (s.qualNotch >= 0 ? "+" : "") + fmtN(s.qualNotch, 2)],
      ["Impatto della valutazione quantitativa di mercato (in notch)", (s.quantNotch >= 0 ? "+" : "") + s.quantNotch],
    ];
    return `
      <div class="verdict">
        <div class="verdict-score" style="color:${s.color === "green" ? "#30d158" : s.color === "red" ? "#ff453a" : s.color === "orange" ? "#ff9f0a" : "#0a84ff"}">${s.finalLabel}</div>
        <div class="verdict-body">
          <div class="verdict-title">Giudizio finale: ${s.giudizio}</div>
          <div class="verdict-sub">Score complessivo ${fmtN(s.finalScore, 2)}/10 — combina la matrice del rating (business × finanziario) con gli aggiustamenti in notch di liquidità, valutazione qualitativa e quantitativa di mercato.</div>
          <div class="verdict-kpis">
            <div class="vk"><div class="l">Prezzo attuale</div><div class="v">${fmtPrice(c.price, cur)}</div></div>
            <div class="vk"><div class="l">Valore target medio</div><div class="v">${fmtPrice(s.avgTarget, cur)}</div></div>
            <div class="vk"><div class="l">Upside/Downside</div><div class="v ${cls(s.avgUp)}">${signP(s.avgUp)}</div></div>
          </div>
        </div>
      </div>
      <div class="card">
        <h3>Valutazione di mercato — prospetto di sintesi</h3>
        <div class="card-sub">Media dei tre metodi di valutazione (dati in milioni di ${cur})</div>
        <div class="tp-cards">${tpCards}
          <div class="tp-card" style="border-color:var(--border-strong)">
            <div class="t">Valore target medio dell'azione</div>
            <div class="p">${fmtPrice(s.avgTarget, cur)}</div>
            <div class="d ${cls(s.avgUp)}">${signP(s.avgUp)} vs prezzo</div>
          </div>
        </div>
      </div>
      <div class="grid-2">
        <div class="card">
          <h3>Composizione dello score</h3>
          <div class="card-sub">Notch applicati allo score della rating matrix (1 notch = ⅓ di punto)</div>
          ${tbl(["Componente", "Valore"], notches.map(n => ({ cells: n })))}
          <p class="note">Valutazione quantitativa: se il target price è &lt; −10% del prezzo: −2 · tra −10% e 0: −1 · tra 0 e +20%: 0 · tra +20% e +35%: +1 · &gt; +35%: +2.</p>
        </div>
        <div class="card">
          <h3>Ricavi ed Ebitda</h3>
          <div class="card-sub">Consuntivi e stime (in milioni)</div>
          ${barChart(D.r.years.map(String), [
            { name: "Ricavi", data: c.fin.revenues, color: "#0a84ff" },
            { name: "Ebitda", data: c.fin.ebitda, color: "#5e5ce6" },
          ], { estFrom: 3, aria: "Ricavi ed Ebitda per anno" })}
        </div>
      </div>`;
  }

  // ============================================================
  // 1. RICLASSIFICHE
  // ============================================================
  function secRiclassifiche(D) {
    const c = D.company, f = c.fin, r = D.r;
    const Y = r.years;
    const head = ["Eur/USD mln", ...Y.map((y, i) => i >= 3 ? y + "E" : y), "CAGR 17-19", "CAGR stime"];
    const rtbl = rows => tbl(head, rows, true);   // colonne fisse allineate tra le tabelle
    const rowN = (label, arr, fmt = fmtM, extra = ["", ""]) => ({
      cells: [label, ...arr.map((v, i) => fmt(v)), ...extra],
      cellCls: ["row-head", "", "", "", "est", "est", "est", "", ""],
    });
    const rowP = (label, arr, colored = false) => ({
      cells: [label, ...arr.map(v => fmtP(v)), "", ""],
      cls: "row-sub",
      cellCls: ["", ...arr.map(v => colored ? cls(v) : ""), "", ""],
    });

    const ce = rtbl([
      { section: "Conto Economico" },
      rowN("Ricavi", f.revenues, fmtM, [fmtP(r.cagrRev), fmtP(r.cagrRevFwd)]),
      rowP("variaz. a/a %", r.revGrowth, true),
      rowN("Ebitda", f.ebitda, fmtM, [fmtP(r.cagrEbitda), ""]),
      rowP("Ebitda margin %", r.ebitdaMargin),
      rowP("variaz. %", r.ebitdaGrowth, true),
      rowN("Ebit", f.ebit),
      rowP("Ebit margin %", r.ebitMargin),
      rowP("variaz. %", r.ebitGrowth, true),
      rowN("Oneri finanziari lordi", f.grossFinExp),
      rowP("% su debito", r.costOfDebtPct),
      rowN("Utile degli azionisti della Capogruppo", f.netIncome),
      rowP("% su ricavi", r.niMargin),
    ]);

    const sp = rtbl([
      { section: "Stato Patrimoniale" },
      rowN("Patrimonio Netto di Gruppo", f.equity),
      { cells: ["   vs Capitalizzazione di mercato", ...r.mktCap.map(fmtM), "n.d.", "n.d.", "n.d.", "", ""], cls: "row-sub" },
      { cells: ["   Mkt value/Book value", ...r.mktToBook.map(v => fmtX(v)), "", ""], cls: "row-sub" },
      rowN("Patrimonio di Terzi", f.minorities),
      rowN("Posizione Finanziaria Netta (PFN)", r.pfn),
      { cells: ["   di cui Cassa", ...f.cash.map(fmtM), "", ""], cls: "row-sub" },
      { cells: ["   di cui Crediti finanziari a breve", ...f.stInv.map(fmtM), "", ""], cls: "row-sub" },
      { cells: ["   di cui Debiti Finanziari Lordi a breve", ...f.stDebt.map(fmtM), "", ""], cls: "row-sub" },
      { cells: ["   di cui Debiti Finanziari Lordi a m.l. termine", ...f.ltDebt.map(fmtM), "", ""], cls: "row-sub" },
      ...(f.rab ? [rowN("Regulated Asset Base", f.rab)] : []),
      { cells: ["Capitale Investito Netto (Totale Fonti)", ...r.cin.map(fmtM), "", ""], cls: "row-total" },
    ]);

    const rf = rtbl([
      { section: "Rendiconto Finanziario" },
      rowN("Funds from Operations (FFO)", f.ffo),
      rowN("Variazione del Capitale Circolante", f.deltaWC),
      { cells: ["Cash Flow Operativo (CFO)", ...r.cfo.map(fmtM), "", ""], cls: "row-total" },
      rowN("Capex", f.capex),
      { cells: ["Free Cash Flow (FCF)", ...r.fcf.map(fmtM), "", ""], cls: "row-total", cellCls: ["", ...r.fcf.map(cls), "", ""] },
      rowN("Dividendi ed acqu. azioni proprie", f.dividends),
      rowP("Dividend pay-out %", r.payout),
      { cells: ["Variazione Posizione Finanziaria Netta", ...r.deltaPfn.map(fmtM), "", ""], cls: "row-total" },
    ]);

    const cred = rtbl([
      { section: "Indici di credito" },
      { cells: ["Return on Assets (ROA = Ebit/CIN)", ...r.roa.map(v => fmtP(v)), "", ""] },
      { cells: ["Ebitda/Oneri Fin. Lordi (Coverage)", ...r.coverage.map(v => fmtX(v)), "", ""] },
      { cells: ["PFN/Ebitda (Leverage)", ...r.leverage.map(v => fmtX(v, 2)), "", ""] },
      { cells: ["Debiti Fin. Lordi/Ebitda (Gross Leverage)", ...r.grossLeverage.map(v => fmtX(v, 2)), "", ""] },
      ...(r.pfnRab ? [{ cells: ["PFN/RAB", ...r.pfnRab.map(v => fmtP(v)), "", ""] }] : []),
      { cells: ["FFO/Debiti Fin. Lordi (Payback ratio 1)", ...r.ffoDebt.map(v => fmtP(v)), "", ""] },
      { cells: ["FCF/Debiti Fin. Lordi (Payback ratio)", ...r.fcfDebt.map(v => fmtP(v)), "", ""] },
      { cells: ["PFN/Capitale Investito Netto", ...r.pfnCin.map(v => fmtP(v)), "", ""] },
    ]);

    const mkt = rtbl([
      { section: "Indici di mercato" },
      { cells: ["Enterprise Value/Ebitda", ...r.evEbitda.map(v => fmtX(v)), "", ""] },
      { cells: ["Utile per azione (EPS)", ...r.eps.map(v => fmtN(v, 2)), "", ""] },
      { cells: ["Return on Equity (ROE)", ...r.roe.map(v => fmtP(v)), "", ""] },
      { cells: ["Dividend Yield (incl. buyback)", ...r.divYield.map(v => fmtP(v)), "", ""] },
      { cells: ["Price/FCF", ...r.priceFcf.map(v => fmtX(v)), "", ""] },
      { cells: ["Price/Earnings", ...r.pe.map(v => fmtX(v)), "", ""] },
    ]);

    return `
      <div class="card"><h3>Riclassifiche di bilancio</h3>
        <div class="card-sub">Conto economico, stato patrimoniale e rendiconto riclassificati — consuntivi e stime (colonne "E" = stime, in ${c.currency} mln)</div>
        ${ce}${sp}${rf}${cred}${mkt}
      </div>
      <div class="grid-2">
        <div class="card"><h3>Free Cash Flow</h3>${barChart(Y.map(String), [{ name: "FCF", data: r.fcf, color: "#30d158" }], { estFrom: 3 })}</div>
        <div class="card"><h3>Margini</h3>${lineChart(Y.map(String), [
          { name: "Ebitda margin", data: r.ebitdaMargin, color: "#5e5ce6" },
          { name: "Ebit margin", data: r.ebitMargin, color: "#0a84ff" },
          { name: "Net margin", data: r.niMargin, color: "#30d158" },
        ], { pct: true })}</div>
      </div>`;
  }

  // ============================================================
  // 2. PROFILO DI BUSINESS
  // ============================================================
  function secBusiness(D) {
    const bp = D.bp;
    const anyManual = bp.scores.some(s => s.manual);
    const meters = bp.scores.map(s => {
      const opts = Array.from({ length: s.max + 1 }, (_, v) =>
        `<option value="${v}" ${v === s.score ? "selected" : ""}>${v}</option>`).join("");
      return `
      <div class="meter">
        <div class="m-label"><b style="color:var(--text)">${s.label}</b>${s.manual ? ' <span class="ov-tag">manuale</span>' : ""}<br><span style="font-size:12px">${s.desc}</span></div>
        <div class="m-bar"><div class="m-fill" style="width:${(s.score / s.max) * 100}%"></div></div>
        <select class="ov-select" data-ov-sec="business" data-ov-key="${s.key}" aria-label="Giudizio ${s.label}">${opts}</select>
        <div class="m-val">/${s.max}</div>
      </div>`;
    }).join("");
    return `
      <div class="card">
        <h3>Profilo di business</h3>
        <div class="card-sub">Dieci criteri qualitativi: i valori proposti sono stimati automaticamente dai dati — <b>modificali con i menu</b> per inserire il tuo giudizio (scala 0-7, situazione competitiva e barriere 0-11)${anyManual ? ' · <button class="ov-reset" data-ov-sec="business">ripristina automatici</button>' : ""}</div>
        ${meters}
        <div class="verdict" style="margin-top:22px; padding:22px 26px">
          <div class="verdict-score" style="width:84px;height:84px;font-size:30px;border-radius:20px">${fmtN(bp.media, 1)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">Media ribilanciata: ${fmtN(bp.media, 2)} — ${bp.giudizio}</div>
            <div class="verdict-sub">Media dei punteggi × 6/7, come nel modello. Determina la riga della matrice del rating.</div>
          </div>
        </div>
        <p class="note">Volatilità storica calcolata: ricavi ${fmtP(D.r.volIndexRev)} · Ebitda ${fmtP(D.r.volIndexEbitda)} (deviazione standard / media, ultimi 3 esercizi).</p>
      </div>`;
  }

  // ============================================================
  // 3. PROFILO FINANZIARIO
  // ============================================================
  function secFinanziario(D) {
    const fp = D.fp;
    const fmtVal = m => m.fmt === "pct" ? fmtP(m.value) : m.fmt === "x" ? fmtX(m.value) : fmtM(m.value);
    const rows = fp.metrics.map(m => ({
      cells: [m.label, fmtVal(m), pill(fmtN(m.score, 1), m.score, 6)],
      cellCls: ["row-head", "", ""],
    }));
    const bandTable = tbl(["Fascia", "Ricavi (EUR)", "Ebitda Margin", "ROA", "Coverage", "Leverage", "FCF/PFN", "PFN/CIN"], [
      { cells: ["Eccellente (6-5)", "> 10 mld", "≥ 50%", "≥ 20%", "≥ 15x", "≤ 1,5x*", "≥ 18%*", "≤ 25%*"] },
      { cells: ["Ottimo (5-4)", "5-10 mld", "33-50%", "16-20%", "10-15x", "1,5-2,5x", "11-18%", "25-50%"] },
      { cells: ["Buono (4-3)", "1,5-5 mld", "20-33%", "12-16%", "5-10x", "2,5-3,5x", "6,5-11%", "50-70%"] },
      { cells: ["Sufficiente (3-2)", "0,5-1,5 mld", "12-20%", "8-12%", "2,5-5x", "3,5-4,5x", "2,5-6,5%", "70-80%"] },
      { cells: ["Insufficiente (2-1)", "0,25-0,5 mld", "5-12%", "4-8%", "1,5-2,5x", "4,5-5,5x", "-2-2,5%", "80-90%"] },
      { cells: ["Grav. insuff. (1-0)", "< 0,25 mld", "< 5%", "< 4%", "< 1,5x", "> 5,5x", "< -2%", "> 90%"] },
    ]);
    return `
      <div class="card">
        <h3>Profilo finanziario</h3>
        <div class="card-sub">Sette metriche quantitative (media dei tre esercizi consuntivi) valutate sulle soglie del modello · score 0-6${fp.netCash ? " · <b style='color:var(--green)'>posizione di cassa netta</b>: leverage, FCF leverage e PFN/CIN in fascia Eccellente" : ""}</div>
        ${tbl(["Metrica", "Valore medio 3 anni", "Score"], rows)}
        <div class="verdict" style="margin-top:22px; padding:22px 26px">
          <div class="verdict-score" style="width:84px;height:84px;font-size:30px;border-radius:20px">${fmtN(fp.media, 1)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">Media: ${fmtN(fp.media, 2)} — ${fp.giudizio}</div>
            <div class="verdict-sub">Determina la colonna della matrice del rating.</div>
          </div>
        </div>
      </div>
      <div class="card">
        <h3>Soglie di valutazione</h3>
        <div class="card-sub">La griglia del foglio "Profilo finanziario" (* = o posizione di cassa netta)</div>
        ${bandTable}
      </div>`;
  }

  // ============================================================
  // 4. MATRICE DEL RATING
  // ============================================================
  function secRating(D) {
    const m = D.matrix, bp = D.bp, fp = D.fp;
    const header = `<thead><tr><th>Profilo di business ↓ · Profilo finanziario →</th>${m.cols.map((c, j) =>
      `<th${j === m.colIdx ? ' style="color:#0a84ff"' : ""}>${c}</th>`).join("")}</tr></thead>`;
    const body = `<tbody>${m.matrix.map((row, i) =>
      `<tr><th${i === m.rowIdx ? ' style="color:#0a84ff"' : ""}>${row.label}${row.min > -Infinity ? ` (da ${row.min},0${row.min === 6 ? " in su" : ` a ${row.min}.9`.replace(".", ",")})` : " (da 1,9 in giù)"}</th>${row.cells.map((cell, j) =>
        `<td class="${i === m.rowIdx && j === m.colIdx ? "cell-active" : ""}">${cell}</td>`).join("")}</tr>`).join("")}</tbody>`;
    return `
      <div class="card">
        <h3>Matrice del rating</h3>
        <div class="card-sub">Incrocio tra profilo di business (${fmtN(bp.media, 2)} — ${bp.giudizio}) e profilo finanziario (${fmtN(fp.media, 2)} — ${fp.giudizio})</div>
        <div class="tbl-wrap"><table class="matrix">${header}${body}</table></div>
        <div class="verdict" style="margin-top:22px; padding:22px 26px">
          <div class="verdict-score" style="min-width:84px;height:84px;padding:0 18px;font-size:24px;white-space:nowrap;border-radius:20px">${m.cell}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">Score della rating matrix: ${m.cell} (${fmtN(m.score, 2)})</div>
            <div class="verdict-sub">Su questo score si applicano i notch di liquidità, qualitativo e quantitativo per il giudizio finale. Scala 10 → 0 (1 = fallimento entro 6 mesi, 0 = società fallita).</div>
          </div>
        </div>
      </div>`;
  }

  // ============================================================
  // 5. ANALISI DI LIQUIDITÀ
  // ============================================================
  function secLiquidita(D) {
    const L = D.liq, cur = D.company.currency;
    const fontiRows = L.fonti.map(x => ({ cells: [x.label, fmtM(x.v)] }));
    const impRows = L.impieghi.map(x => ({ cells: [x.label, fmtM(x.v)] }));
    // pareggia il numero di righe così i due "Totale" restano allineati
    // (lo spazio unificatore mantiene l'altezza-riga uguale a quella normale)
    while (fontiRows.length < impRows.length) fontiRows.push({ cells: ["&nbsp;", "&nbsp;"] });
    while (impRows.length < fontiRows.length) impRows.push({ cells: ["&nbsp;", "&nbsp;"] });
    fontiRows.push({ cells: ["Totale fonti", fmtM(L.totFonti)], cls: "row-total" });
    impRows.push({ cells: ["Totale impieghi", fmtM(L.totImpieghi)], cls: "row-total" });
    const scale = [
      ["≥ 1,40x", "Eccellente", "+1"],
      ["1,20x – 1,39x", "Soddisfacente", "0"],
      ["1,10x – 1,19x", "Sufficiente", "0"],
      ["0,80x – 1,09x", "Insufficiente", "−1"],
      ["< 0,80x", "Critica", "Evitare l'investimento"],
    ];
    const scaleHtml = scale.map(s => `<div class="js-row ${s[1] === L.giudizio ? "active" : ""}"><span>${s[0]}</span><span>${s[1]}</span><span>${s[2]}</span></div>`).join("");
    return `
      <div class="grid-2">
        <div class="card"><h3>Fonti</h3><div class="card-sub">Prossimi 12-18 mesi (${cur} mln)</div>${tbl(["Voce", "Valore"], fontiRows)}</div>
        <div class="card"><h3>Impieghi</h3><div class="card-sub">Prossimi 12-18 mesi (${cur} mln)</div>${tbl(["Voce", "Valore"], impRows)}</div>
      </div>
      <div class="card">
        <h3>Indice di liquidità</h3>
        <div class="card-sub">Totale fonti / Totale impieghi</div>
        <div class="verdict" style="padding:22px 26px">
          <div class="verdict-score" style="width:84px;height:84px;font-size:26px;border-radius:20px">${fmtX(L.index, 2)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">${L.giudizio} — upgrade sullo score: ${L.notch >= 0 ? "+" + L.notch : L.notch} notch</div>
            <div class="verdict-sub">${L.avoid ? "⚠︎ Liquidità critica: il modello raccomanda di evitare l'investimento." : "L'indice misura la capacità di coprire gli impegni di breve con le fonti disponibili."}</div>
          </div>
        </div>
        <div class="judgment-scale" style="margin-top:16px">${scaleHtml}</div>
      </div>`;
  }

  // ============================================================
  // 6. PROFILO DI MKT QUALITATIVO
  // ============================================================
  function secQualitativo(D) {
    const q = D.qual;
    const anyManual = q.items.some(it => it.manual);
    const rows = q.items.map(it => {
      const vals = it.values || [1, 0, -1];
      const opts = vals.map(v =>
        `<option value="${v}" ${v === it.value ? "selected" : ""}>${v > 0 ? "+" + v : v}</option>`).join("");
      return `
      <div class="q-row">
        <div class="q-text"><b>${it.q}</b>${it.manual ? ' <span class="ov-tag">manuale</span>' : ""}<br><span class="muted">${it.range}</span></div>
        <select class="ov-select" data-ov-sec="qualitative" data-ov-key="${it.idx}" aria-label="Risposta domanda ${it.idx + 1}">${opts}</select>
      </div>`;
    }).join("");
    return `
      <div class="card">
        <h3>Profilo di mercato — valutazione qualitativa</h3>
        <div class="card-sub">Dodici domande sul titolo (Σ risposte ÷ 3 = notch sul rating): le risposte proposte sono automatiche — <b>modificale con i menu</b> per inserire il tuo giudizio${anyManual ? ' · <button class="ov-reset" data-ov-sec="qualitative">ripristina automatiche</button>' : ""}</div>
        ${rows}
        <div class="verdict" style="margin-top:22px; padding:22px 26px">
          <div class="verdict-score" style="width:84px;height:84px;font-size:26px;border-radius:20px">${(q.notch >= 0 ? "+" : "") + fmtN(q.notch, 2)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">Totale ${q.total >= 0 ? "+" + q.total : q.total} → ${(q.notch >= 0 ? "+" : "") + fmtN(q.notch, 2)} notch</div>
            <div class="verdict-sub">Score di mercato qualitativo (Σ risposte ÷ 3) applicato al giudizio finale.</div>
          </div>
        </div>
      </div>`;
  }

  // ============================================================
  // 7. MULTIPLI STORICI
  // ============================================================
  function secMultipli(D) {
    const M = D.mult, cur = D.company.currency;
    const rows = M.rows.map(x => ({
      cells: [x.label,
        x.m5 ? fmtX(x.m5) : "n.d.", isFinite(x.tp5) ? fmtPrice(x.tp5, cur) : "n.d.", signP(x.up5),
        x.m3 ? fmtX(x.m3) : "n.d.", isFinite(x.tp3) ? fmtPrice(x.tp3, cur) : "n.d.", signP(x.up3)],
      cellCls: ["row-head", "", "", cls(x.up5), "", "", cls(x.up3)],
    }));
    rows.push({
      cells: ["Target price medio", "", fmtPrice(M.tp5avg, cur), signP(M.up5), "", fmtPrice(M.tp3avg, cur), signP(M.up3)],
      cls: "row-total", cellCls: ["", "", "", cls(M.up5), "", "", cls(M.up3)],
    });
    return `
      <div class="card">
        <h3>Valutazione con il metodo dei multipli storici</h3>
        <div class="card-sub">Multipli medi a 5 e 3 anni applicati alle metriche prospettiche (NTM → anno +3, LTM → anno +2), con passaggio da EV a equity tramite la PFN</div>
        ${tbl(["Multiplo", "Media 5y", "Target 5y", "Δ vs prezzo", "Media 3y", "Target 3y", "Δ vs prezzo"], rows)}
        <div class="tp-cards" style="margin-top:20px">
          <div class="tp-card"><div class="t">Target medio (multipli 5y)</div><div class="p">${fmtPrice(M.tp5avg, cur)}</div><div class="d ${cls(M.up5)}">${signP(M.up5)}</div></div>
          <div class="tp-card"><div class="t">Target medio (multipli 3y)</div><div class="p">${fmtPrice(M.tp3avg, cur)}</div><div class="d ${cls(M.up3)}">${signP(M.up3)}</div></div>
          <div class="tp-card" style="border-color:var(--border-strong)"><div class="t">Target price medio</div><div class="p">${fmtPrice(M.target, cur)}</div><div class="d ${cls(M.upside)}">${signP(M.upside)}</div></div>
        </div>
      </div>`;
  }

  // ============================================================
  // 8. PEER ANALYSIS
  // ============================================================
  function secPeer(D) {
    const P = D.peer, c = D.company, cur = c.currency;
    const peerRows = c.peers.map(p => ({
      cells: [p.name, fmtP(p.revCagr), fmtX(p.evRev), fmtP(p.ebitdaCagr), fmtX(p.evEbitda), fmtP(p.epsCagr), fmtX(p.pe)],
      cellCls: ["row-head", "", "", "", "", "", ""],
    }));
    peerRows.push({
      cells: [c.ticker + " (target)", fmtP(P.coCagr.rev), fmtX(P.regRev.targetMult), fmtP(P.coCagr.ebitda), fmtX(P.regEbitda.targetMult), fmtP(P.coCagr.eps), fmtX(P.regPe.targetMult)],
      cls: "row-total",
    });
    const regTable = tbl(["", "NTM EV/Revenues", "NTM EV/Ebitda", "NTM P/E"], [
      { cells: ["Pendenza della regressione", fmtN(P.regRev.slope, 2), fmtN(P.regEbitda.slope, 2), fmtN(P.regPe.slope, 2)] },
      { cells: ["Intercetta della regressione", fmtN(P.regRev.intercept, 2), fmtN(P.regEbitda.intercept, 2), fmtN(P.regPe.intercept, 2)] },
      { cells: ["Multiplo target", fmtX(P.regRev.targetMult, 2), fmtX(P.regEbitda.targetMult, 2), fmtX(P.regPe.targetMult, 2)], cls: "row-head" },
      { cells: ["EV implicito", fmtM(P.evRev), fmtM(P.evEbitda), "—"] },
      { cells: ["− Posizione Finanziaria Netta", fmtM(P.pfnRef), fmtM(P.pfnRef), "—"] },
      { cells: ["Target Price", fmtPrice(P.tpRev, cur), fmtPrice(P.tpEbitda, cur), fmtPrice(P.tpPe, cur)], cls: "row-total" },
    ]);
    const scatter = scatterChart(
      [...c.peers.map(p => ({ x: p.ebitdaCagr, y: p.evEbitda, name: p.name })),
       { x: P.coCagr.ebitda, y: P.regEbitda.targetMult, name: c.ticker, main: true }],
      P.regEbitda, {
        aria: "Regressione EV/Ebitda vs crescita Ebitda",
        xLabel: "CAGR Ebitda atteso", yLabel: "NTM EV/Ebitda", mainLabel: c.ticker + " (multiplo target)",
      });
    return `
      <div class="card">
        <h3>Peer analysis</h3>
        <div class="card-sub">Regressione tra multipli prospettici e crescita attesa dei peer: il multiplo target della società deriva dalla retta (pendenza × CAGR + intercetta)</div>
        ${tbl(["Peer", "CAGR Ricavi", "EV/Rev", "CAGR Ebitda", "EV/Ebitda", "CAGR EPS", "P/E"], peerRows)}
      </div>
      <div class="grid-2">
        <div class="card card-flex"><h3>Retta di regressione — EV/Ebitda vs crescita</h3>${scatter}</div>
        <div class="card"><h3>Dai multipli target al prezzo</h3>${regTable}
          <div class="tp-cards" style="margin-top:18px">
            <div class="tp-card" style="border-color:var(--border-strong)"><div class="t">Target price medio (peer)</div><div class="p">${fmtPrice(P.target, cur)}</div><div class="d ${cls(P.upside)}">${signP(P.upside)}</div></div>
          </div>
        </div>
      </div>`;
  }

  // ============================================================
  // 9. WACC
  // ============================================================
  function secWacc(D) {
    const W = D.wacc, c = D.company, w = c.wacc;
    const beta = tbl(["Beta", "Valore"], [
      { cells: ["Beta (raw) di settore", fmtN(w.sectorBeta, 2)] },
      { cells: ["D/E di settore", fmtP(w.sectorDE)] },
      { cells: ["Tax rate di settore", fmtP(w.sectorTax)] },
      { cells: ["Unlevered Beta", fmtN(W.unleveredBeta, 3)], cls: "row-head" },
      { cells: ["D/E della società (debito lordo / mkt cap)", fmtP(W.de)] },
      { cells: ["Re-levered Beta", fmtN(W.releveredBeta, 3)] },
      { cells: ["Re-levered Beta adj. (formula di Blume ⅔β + ⅓)", fmtN(W.blumeBeta, 3)], cls: "row-total" },
    ]);
    const ke = tbl(["ke (CAPM)", "Valore"], [
      { cells: ["Equity risk premium (Damodaran)", fmtP(w.erp)] },
      { cells: ["Country risk premium", fmtP(w.crp)] },
      { cells: ["Risk free rate (US Treasury 10y)", fmtP(w.rf)] },
      { cells: ["Altri aggiustamenti per rischi specifici", fmtP(w.extra)] },
      { cells: ["ke = (ERP + CRP) × β + rf + extra", fmtP(W.ke)], cls: "row-total" },
    ]);
    const kd = tbl(["kd e tax", "Valore"], [
      { cells: ["Oneri finanziari lordi (ultimo esercizio)", fmtM(-c.fin.grossFinExp[2])] },
      { cells: ["Debiti finanziari lordi medi", fmtM(W.grossDebtNow)] },
      { cells: ["kd = oneri / debiti medi", fmtP(W.kd)], cls: "row-head" },
      { cells: ["Tax rate implicito nelle stime", fmtP(W.impliedTax)] },
      { cells: ["Tax rate utilizzato", fmtP(W.tax)], cls: "row-total" },
    ]);
    const pesi = tbl(["Struttura finanziaria", "Valore"], [
      { cells: ["Market cap (E)", fmtM(W.mktCapNow)] },
      { cells: ["Debiti finanziari lordi (D)", fmtM(W.grossDebtNow)] },
      { cells: ["E/(D+E)", fmtP(W.eW)] },
      { cells: ["D/(D+E)", fmtP(W.dW)] },
    ]);
    return `
      <div class="card">
        <h3>Calcolo del WACC</h3>
        <div class="card-sub">WACC = E/(D+E) × ke + D/(D+E) × kd × (1 − tax)</div>
        <div class="verdict" style="padding:22px 26px">
          <div class="verdict-score" style="width:96px;height:84px;font-size:24px;border-radius:20px">${fmtP(W.wacc)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">WACC = ${fmtP(W.eW, 0)} × ${fmtP(W.ke)} + ${fmtP(W.dW, 0)} × ${fmtP(W.kd)} × (1 − ${fmtP(W.tax, 0)})</div>
            <div class="verdict-sub">Tasso di sconto applicato ai flussi di cassa del DCF.</div>
          </div>
        </div>
      </div>
      <div class="grid-2">
        <div class="card"><h3>Beta (bottom-up)</h3>${beta}</div>
        <div class="card"><h3>Costo dei mezzi propri</h3>${ke}</div>
        <div class="card"><h3>Costo del debito e tassazione</h3>${kd}</div>
        <div class="card"><h3>Pesi della struttura finanziaria</h3>${pesi}</div>
      </div>`;
  }

  // ============================================================
  // 10. DCF
  // ============================================================
  function secDcf(D) {
    const d = D.dcf, c = D.company, cur = c.currency, W = D.wacc;
    const yl = d.years.map(String);
    const head = ["", ...yl];
    const row = (label, arr, fmt = fmtM, hl = false) => ({
      cells: [label, ...arr.map(v => fmt(v))],
      cls: hl ? "row-total" : "", cellCls: ["row-head"],
    });
    const proj = tbl(head, [
      row("Ricavi", d.rev),
      { cells: ["var. % a/a", ...d.rev.map((v, i) => i === 0 ? "n.d." : fmtP(v / d.rev[i - 1] - 1))], cls: "row-sub" },
      row("Ebitda", d.ebitda),
      { cells: ["Ebitda margin %", ...d.ebitda.map((v, i) => fmtP(v / d.rev[i]))], cls: "row-sub" },
      row("Ammortamenti (−)", d.da.map(v => -v)),
      row("Ebit", d.ebit),
      row("Imposte sul reddito", d.taxes),
      row("NOPAT", d.nopat, fmtM, true),
      row("Risomma ammortamenti (+)", d.da),
      row("Variazione CCN", d.dWC),
      row("Capex (−)", d.capex),
      row("Free Cash Flow to the Firm (FCFF)", d.fcff, fmtM, true),
    ]);
    const gordon = tbl(["Terminal Value — formula di Gordon", "Valore"], [
      { cells: ["Tasso di crescita perpetua (g)", fmtP(d.g, 2)] },
      { cells: ["NOPAT per Terminal Value", fmtM(d.nopatTV)] },
      { cells: ["Terminal ROE", fmtP(d.terminalROE)] },
      { cells: ["Tasso di reinvestimento implicito (g/ROE)", fmtP(d.reinvestment)] },
      { cells: ["Terminal FCFF", fmtM(d.terminalFCFF)] },
      { cells: ["Terminal Value (perpetuity)", fmtM(d.tvGordon)] },
      { cells: ["Valore attuale del Terminal Value", fmtM(d.pvTvGordon)], cls: "row-head" },
      { cells: ["+ DCF dei flussi 1-10", fmtM(d.dcfValue)] },
      { cells: ["Valore attuale dell'EV", fmtM(d.evGordon)], cls: "row-head" },
      { cells: ["− PFN (cassa, investimenti, debiti)", fmtM(d.bridge)] },
      { cells: ["Valore intrinseco dell'Equity", fmtM(d.eqGordon)], cls: "row-total" },
      { cells: ["Valore intrinseco dell'azione", fmtPrice(d.fairGordon, cur) + ` <span class="${cls(d.upGordon)}">(${signP(d.upGordon)})</span>`], cls: "row-total" },
    ]);
    const exit = tbl(["Terminal Value — exit a 10 anni", "Valore"], [
      { cells: ["Ebitda atteso a fine periodo", fmtM(d.ebitda[9])] },
      { cells: ["Multiplo EV/Ebitda di uscita", fmtX(d.exitM)] },
      { cells: ["Valore attuale del Terminal Value", fmtM(d.pvTvExit)], cls: "row-head" },
      { cells: ["+ DCF dei flussi 1-10", fmtM(d.dcfValue)] },
      { cells: ["Valore attuale dell'EV", fmtM(d.evExit)], cls: "row-head" },
      { cells: ["− PFN (cassa, investimenti, debiti)", fmtM(d.bridge)] },
      { cells: ["Valore intrinseco dell'Equity", fmtM(d.eqExit)], cls: "row-total" },
      { cells: ["Valore intrinseco dell'azione", fmtPrice(d.fairExit, cur) + ` <span class="${cls(d.upExit)}">(${signP(d.upExit)})</span>`], cls: "row-total" },
    ]);
    const heat = (rows, colHead, colFmt, rowHead) => {
      const flat = rows.flat().filter(isFinite);
      const mn = Math.min(...flat), mx = Math.max(...flat);
      const color = v => {
        const t = (v - mn) / ((mx - mn) || 1);
        return `rgba(${Math.round(255 - t * 207)}, ${Math.round(69 + t * 140)}, ${Math.round(58 + t * 30)}, 0.22)`;
      };
      const header = `<thead><tr><th>${rowHead}</th>${colHead.map(h => `<th>${colFmt(h)}</th>`).join("")}</tr></thead>`;
      const body = `<tbody>${rows.map((r, i) =>
        `<tr><th>${fmtP(d.wRange[i], 2)}</th>${r.map(v =>
          `<td class="hv" style="background:${color(v)}">${fmtN(v, 1)}</td>`).join("")}</tr>`).join("")}</tbody>`;
      return `<div class="tbl-wrap"><table class="matrix heat">${header}${body}</table></div>`;
    };
    return `
      <div class="card">
        <h3>Discounted Cash Flow</h3>
        <div class="card-sub">Proiezione FCFF a 10 anni scontata al WACC (${fmtP(W.wacc)}) — 3 anni di stima analitica + 7 anni a ipotesi di modello (${cur} mln)</div>
        ${proj}
        ${barChart(yl, [{ name: "FCFF (stima analitica)", data: d.fcff, color: "#0a84ff" }], { estFrom: 3, estLabel: "ipotesi di modello (anni 4-10)", aria: "FCFF per anno" })}
      </div>
      <div class="grid-2">
        <div class="card"><h3>Metodo 1 — Gordon</h3>${gordon}</div>
        <div class="card"><h3>Metodo 2 — Exit multiple</h3>${exit}</div>
      </div>
      <div class="card">
        <h3>Fair value DCF</h3>
        <div class="tp-cards">
          <div class="tp-card"><div class="t">Gordon growth</div><div class="p">${fmtPrice(d.fairGordon, cur)}</div><div class="d ${cls(d.upGordon)}">${signP(d.upGordon)}</div></div>
          <div class="tp-card"><div class="t">Exit multiple</div><div class="p">${fmtPrice(d.fairExit, cur)}</div><div class="d ${cls(d.upExit)}">${signP(d.upExit)}</div></div>
          <div class="tp-card" style="border-color:var(--border-strong)"><div class="t">Fair value medio</div><div class="p">${fmtPrice(d.fair, cur)}</div><div class="d ${cls(d.upside)}">${signP(d.upside)}</div></div>
        </div>
      </div>
      <div class="card whatif" data-whatif-panel>
        <h3>E se… — sensitività interattiva</h3>
        <div class="card-sub">Muovi le ipotesi e osserva come cambiano fair value e upside. I valori di partenza sono quelli del modello.</div>
        <div class="wi-grid">
          <label class="wi-row"><span class="wi-lab">WACC <b data-wi-out="wacc">${fmtP(W.wacc)}</b></span>
            <input type="range" data-whatif="wacc" min="${Math.max(0.02, W.wacc - 0.03).toFixed(4)}" max="${(W.wacc + 0.03).toFixed(4)}" step="0.0005" value="${W.wacc.toFixed(4)}"></label>
          <label class="wi-row"><span class="wi-lab">Crescita perpetua (g) <b data-wi-out="g">${fmtP(d.g)}</b></span>
            <input type="range" data-whatif="g" min="0" max="${Math.min(W.wacc - 0.005, 0.06).toFixed(4)}" step="0.0025" value="${d.g.toFixed(4)}"></label>
          <label class="wi-row"><span class="wi-lab">Exit multiple EV/Ebitda <b data-wi-out="exitM">${fmtX(d.exitM, 1)}</b></span>
            <input type="range" data-whatif="exitM" min="3" max="35" step="0.5" value="${d.exitM.toFixed(1)}"></label>
        </div>
        <div class="wi-result">
          <div class="wi-cell"><span class="wi-k">Fair value</span><span class="wi-v" data-wi-out="fair">${fmtPrice(d.fair, cur)}</span></div>
          <div class="wi-cell"><span class="wi-k">Upside</span><span class="wi-v ${cls(d.upside)}" data-wi-out="upside">${signP(d.upside)}</span></div>
          <button class="wi-reset" type="button" data-wi-reset>Ripristina</button>
        </div>
      </div>
      <div class="grid-2">
        <div class="card"><h3>Sensitivity — WACC × g (Gordon)</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e crescita perpetua (colonne)</div>${heat(d.sensGordon, d.gRange, v => fmtP(v, 2), "WACC \\ g")}</div>
        <div class="card"><h3>Sensitivity — WACC × multiplo di uscita</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e EV/Ebitda di uscita (colonne)</div>${heat(d.sensExit, d.mRange, v => fmtX(v, 0), "WACC \\ EV/Ebitda")}</div>
      </div>`;
  }

  // ============================================================
  // Esposto al boot loader: chiamato dopo il caricamento di data/companies.json
  window.TQ_init = () => {
    saveWatch(); renderBoard();
    // sezione da ripristinare dopo un cambio lingua (l'URL gestisce società/vista)
    let restoreSec = null;
    try {
      const raw = sessionStorage.getItem("tq_restore");
      if (raw) { sessionStorage.removeItem("tq_restore"); restoreSec = JSON.parse(raw).sec; }
    } catch (e) {}
    applyHash();                       // apre la società/vista dall'URL (deep-link + persiste al cambio lingua)
    if (restoreSec && current) activateSection(restoreSec);
  };
})();
