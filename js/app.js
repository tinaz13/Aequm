/* ============================================================
   Aequm — UI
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
  // le società europee pubblicano i bilanci anche in sterline, franchi e corone
  const CUR_SYM = { USD: "$", EUR: "€", GBP: "£", CHF: "CHF", SEK: "kr", NOK: "kr", DKK: "kr", JPY: "¥" };
  const fmtPrice = (v, cur) => !isFinite(v) ? NA() : (CUR_SYM[cur] || cur || "$") + " " + fmtN(v, 2);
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

  const getTickers = () => Object.keys(COMPANIES);

  // ============================================================
  // Logo societario: immagine reale se disponibile (assets/logos/),
  // altrimenti il riquadro con l'iniziale. Lo sfondo della piastrella
  // dipende dal tono del logo (js/logos-data.js): uno scuro sparirebbe
  // sul nero, uno bianco sparirebbe sul bianco.
  // ============================================================
  const letterTile = (t, c, cls) =>
    `<div class="${cls}" style="background:linear-gradient(135deg,${c.color1},${c.color2})">${t[0]}</div>`;
  function logoTile(t, c, cls) {
    const tone = (window.TQ_LOGOS || {})[t];
    if (!tone) return letterTile(t, c, cls);
    return `<div class="${cls} logo-tile tone-${tone}" data-logo-for="${t}">
      <img src="assets/logos/${encodeURIComponent(t)}.png" alt="" loading="lazy" decoding="async">
    </div>`;
  }
  // se l'immagine non si carica (file mancante, offline) si torna all'iniziale.
  // L'evento "error" delle immagini non risale: si intercetta in fase di cattura.
  document.addEventListener("error", e => {
    const img = e.target;
    if (!img || img.tagName !== "IMG") return;
    const tile = img.closest("[data-logo-for]");
    if (!tile) return;
    const t = tile.dataset.logoFor, c = COMPANIES[t];
    if (!c) return;
    tile.classList.remove("logo-tile", "tone-dark", "tone-light", "tone-mid");
    tile.removeAttribute("data-logo-for");
    tile.style.background = `linear-gradient(135deg, ${c.color1}, ${c.color2})`;
    tile.textContent = t[0];
  }, true);
  const ratingColorHex = v => v >= 8 ? "#2c5f4f" : v >= 6 ? "#2c5f4f" : v >= 4 ? "#8a5d16" : "#b3352b";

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
      ${logoTile(x.t, x.c, "bc-logo")}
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
    const migliori = groupTitle(`Migliori ${bestCount} per ${critLabel}`, "#2c5f4f") + bestList.map(cardHTML).join("");
    const peggiori = worstCount
      ? groupTitle(`Peggiori ${worstCount} per ${critLabel}`, "#b3352b") + worstList.map(cardHTML).join("")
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
      <div class="pb-model"><span class="pb-lab">${T("Per le tue analisi su Aequm", "For your Aequm analyses")}</span><p class="dg-p">${T(STANCE.mIt, STANCE.mEn)}</p></div>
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
    // sparkline degli ultimi 3 anni (linea coerente su tutte le card)
    const sparkSVG = pts => {
      if (!pts || pts.length < 2) return "";
      const min = Math.min(...pts), max = Math.max(...pts), span = (max - min) || 1;
      const W = 200, H = 34;
      const y = v => (H - 4 - (v - min) / span * (H - 8)).toFixed(1);
      const xy = pts.map((v, i) => `${(i / (pts.length - 1) * W).toFixed(1)},${y(v)}`);
      return `<div class="spark-wrap"><svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <polyline points="${xy.join(" ")}" fill="none" stroke="var(--blue)" stroke-width="1.8"/>
        <circle cx="${W}" cy="${y(pts[pts.length - 1])}" r="2.5" fill="var(--blue)"/></svg>
        <div class="spark-cap">ultimi 3 anni</div></div>`;
    };
    const track = `<div class="cycle-track">${(M.phases || []).map((p, i) =>
      `<span class="cy-step ${i === M.phaseIdx ? "active" : ""}">${p}</span>`).join('<span class="cy-arrow">→</span>')}</div>`;
    const signals = `<div class="sig-grid">${(M.signals || []).map(s => `
      <div class="sig-card st-${s.state}">
        <div class="sig-top"><span class="sig-dot ${s.state}"></span><span class="sig-label">${s.label}</span>${info(s.label)}</div>
        <div class="sig-value">${s.value}</div>
        <div class="sig-note">${s.note}</div>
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
      for (let k = 0; k <= 3; k++) { const gv = min + span * k / 3, yy = Y(gv); grid += `<line x1="${pL}" y1="${yy}" x2="${W - pR}" y2="${yy}" stroke="rgba(31,35,39,0.14)"/><text x="${pL - 8}" y="${yy + 4}" text-anchor="end" fill="#5f676d" font-size="11">${fmtN(gv, 1)}%</text>`; }
      const area = `<polygon points="${X(0)},${Y(min)} ${c.now.map((v, i) => `${X(i)},${Y(v)}`).join(" ")} ${X(c.now.length - 1)},${Y(min)}" fill="url(#curveGrad)"/>`;
      const line = (pts, color, dash) =>
        `<polyline points="${pts.map((v, i) => `${X(i)},${Y(v)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"${dash ? ' stroke-dasharray="5 4"' : ""}/>` +
        pts.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="3.4" fill="${color}"/>`).join("");
      const xlab = c.labels.map((l, i) => `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" fill="#4a5158" font-size="12" font-weight="600">${l}</text>`).join("");
      const defs = `<defs><linearGradient id="curveGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c5f4f" stop-opacity="0.26"/><stop offset="1" stop-color="#2c5f4f" stop-opacity="0"/></linearGradient></defs>`;
      const vClass = c.verdict === "in irripidimento" ? "pos" : (c.verdict === "in appiattimento" ? "neg" : "muted");
      const chgCell = (n, p) => { const d = (n != null && p != null) ? n - p : null; return d == null ? "" : `<span class="${d >= 0 ? "pos" : "neg"}">${d >= 0 ? "+" : ""}${fmtN(d, 2)}</span>`; };
      const rows = c.labels.map((l, i) =>
        `<tr><td>${l}</td><td><b>${c.now[i] != null ? fmtN(c.now[i], 2) + "%" : "—"}</b></td><td>${c.prev[i] != null ? fmtN(c.prev[i], 2) + "%" : "—"}</td><td>${chgCell(c.now[i], c.prev[i])}</td></tr>`).join("");
      curveCard = `<div class="card"><h3>Curva dei rendimenti (USA)${info("_curva")}</h3>
        <div class="card-sub"><span>2s10s oggi:</span> <b>${fmtN(c.s2s10_now, 2)} pp</b>${c.s2s10_prev != null ? ` · <span>6 mesi fa:</span> <b>${fmtN(c.s2s10_prev, 2)}</b>` : ""} · <b class="${vClass}">${c.verdict}</b></div>
        <div class="curve-layout">
          <svg class="curve-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${defs}${grid}${xlab}${area}${line(c.prev, "#8e8e93", true)}${line(c.now, "#2c5f4f", false)}</svg>
          <table class="curve-tbl"><thead><tr><th>Scadenza</th><th>oggi</th><th>6 mesi fa</th><th>Δ</th></tr></thead><tbody>${rows}</tbody></table>
        </div>
        <div class="legend"><span class="li"><span class="sw" style="background:#2c5f4f"></span><span>oggi</span></span><span class="li"><span class="sw" style="background:#6e6e73"></span><span>6 mesi fa</span></span></div></div>`;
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
    const recap = macroPlaybook(M);
    box.innerHTML = `
      <div class="card macro-hero"><div class="mh-glow" aria-hidden="true"></div>
        <h3>Fase del ciclo economico (USA)${info("_fase")}</h3>
        <div class="card-sub">${M.why || ""} — classificazione euristica dai segnali qui sotto, non una previsione.</div>
        ${track}${signals}</div>
      ${regimeCard}
      ${curveCard}
      ${assetsCard}
      <div class="card"><h3>Indicatori</h3>
        <div class="card-sub">Fonte FRED (Federal Reserve di St. Louis), aggiornati ogni giorno</div>${inds}</div>
      ${recap}
      <p class="macro-credit">Struttura ispirata al framework di <i>Global Macro Trading</i> (G. Gliner, Bloomberg Financial).</p>`;
  }

  // ============================================================
  // Vista TRACK RECORD — quanto ci prende il modello, a posteriori
  // ------------------------------------------------------------
  // Lo storico lo produce build/track.js, una istantanea al giorno.
  // Le statistiche stanno in js/track.js (verificate da
  // build/test_track.js). Qui c'è solo la presentazione.
  // ============================================================
  let trackHorizon = "3m";

  const fmtDay = d => d
    ? new Date(d + "T00:00:00").toLocaleDateString(LOC(), { day: "numeric", month: "short", year: "numeric" })
    : "—";

  // curva di equity: si assottiglia a ~44 punti e si etichettano solo 6 date,
  // altrimenti con un anno di istantanee l'asse x diventa illeggibile
  function curveChart(pts) {
    if (!pts || pts.length < 3) return "";
    const step = Math.max(1, Math.ceil(pts.length / 44));
    const s = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const every = Math.max(1, Math.round(s.length / 6));
    const labels = s.map((p, i) => (i % every === 0 || i === s.length - 1) ? fmtDay(p.d).replace(/ \d{4}$/, "") : "");
    return lineChart(labels, [
      { name: "Model — rating 8 and above", data: s.map(p => p.model - 1), color: "#2c5f4f" },
      { name: "Universe — equal weight", data: s.map(p => p.bench - 1), color: "#8e8e93" },
    ], { pct: true, aria: "Cumulative return of the model portfolio versus the equal-weight universe" });
  }

  function renderTrack() {
    const box = $("#trackBody");
    if (!box) return;
    const T = window.Track;
    const A = T && window.TQ_TRACK ? T.analyse(window.TQ_TRACK) : null;
    const spanEl = $("#trackSpan");

    if (!A || !A.snapshots) {
      if (spanEl) spanEl.textContent = "";
      box.innerHTML = `<div class="empty-note">No history recorded yet.<br>Run <code>node build/track.js</code> — it stores one snapshot per day and the measurements below start from there.</div>`;
      return;
    }
    if (spanEl) spanEl.textContent = `${A.snapshots} snapshot${A.snapshots === 1 ? "" : "s"} · ${A.spanDays} day${A.spanDays === 1 ? "" : "s"}`;

    // ---- riga di stato: da quando si registra, quanto manca a ogni orizzonte ----
    const unlockRow = A.horizons.map(h => {
      if (h.available) return `<div class="tr-unlock on"><span class="tru-h">${h.label}</span><span class="tru-s">measured</span></div>`;
      const left = h.unlocksOn ? T.days(A.last, h.unlocksOn) : null;
      return `<div class="tr-unlock"><span class="tru-h">${h.label}</span><span class="tru-s">${
        left != null && left > 0 ? `in ${left} day${left === 1 ? "" : "s"} · ${fmtDay(h.unlocksOn)}` : "not yet"
      }</span></div>`;
    }).join("");

    const header = `
      <div class="card tr-hero">
        <div class="tr-hero-glow" aria-hidden="true"></div>
        <h3>Does the model actually get it right?</h3>
        <div class="card-sub">Every day the model's own verdict is recorded for all ${A.universe} companies — price, rating and target price. Comparing a snapshot with later ones measures, after the fact, how much the analysis was worth. Recording started on ${fmtDay(A.first)}; there is no backfill.</div>
        <div class="tr-unlocks">${unlockRow}</div>
      </div>`;

    // curva dal primo giorno: è l'unica misura che non ha bisogno di un
    // orizzonte chiuso, quindi si può mostrare subito — purché sia detto
    // chiaramente che non è ancora significativa
    const last = A.curve[A.curve.length - 1];
    const liveCurve = A.curve.length > 2 ? `
      <div class="card">
        <div class="tr-head"><h3>Since inception</h3><span class="tr-badge">not yet significant</span></div>
        <div class="card-sub">Equal-weight portfolio of every company rated 8 or above, rebalanced at each snapshot, against the equal-weight universe — ${A.spanDays} day${A.spanDays === 1 ? "" : "s"} of history</div>
        <div class="co-kpis tr-kpis">
          <div class="kpi"><div class="kpi-label">Model</div><div class="kpi-value ${cls(last.model - 1)}">${signP(last.model - 1)}</div><div class="kpi-sub">rating 8 and above</div></div>
          <div class="kpi"><div class="kpi-label">Universe</div><div class="kpi-value ${cls(last.bench - 1)}">${signP(last.bench - 1)}</div><div class="kpi-sub">equal weight</div></div>
          <div class="kpi"><div class="kpi-label">Difference</div><div class="kpi-value ${cls(last.model - last.bench)}">${signP(last.model - last.bench)}</div><div class="kpi-sub">selection effect</div></div>
        </div>
        ${curveChart(A.curve)}
        <p class="tr-note">A few weeks of one portfolio is noise, not evidence: this panel is here to show the measurement running, not to make a claim. The statistics that can actually support a claim appear as the horizons above close.</p>
      </div>` : "";

    if (!A.ready) {
      const next = A.horizons.find(h => h.unlocksOn);
      box.innerHTML = header + `
        <div class="card">
          <h3>Measurements are accumulating</h3>
          <div class="card-sub">The first horizon closes on ${fmtDay(next && next.unlocksOn)}. Until a snapshot has a matching one far enough ahead, there is nothing honest to report.</div>
          <p class="tr-note">A track record could be manufactured instantly by re-running today's model on past prices — and it would be worthless: today's financials and estimates were not knowable back then, so the result would be look-ahead bias, not skill. What follows is measured forward only.</p>
        </div>` + liveCurve + methodologyCard();
      return;
    }

    // ---- orizzonte selezionato ----
    const avail = A.horizons.filter(h => h.available);
    if (!avail.some(h => h.key === trackHorizon)) trackHorizon = avail[avail.length - 1].key;
    const h = avail.find(x => x.key === trackHorizon);
    const seg = `<div class="seg seg-mini" id="trackHoriz" role="group" aria-label="Horizon">${
      A.horizons.map(x => `<button data-h="${x.key}" class="${x.key === trackHorizon ? "active" : ""}"${x.available ? "" : " disabled"}>${x.label}</button>`).join("")}</div>`;

    // verdetto in una riga, basato sulla significatività, non sul valore grezzo
    const ic = h.icRating;
    let verdict, vcls;
    if (!isFinite(ic.t)) { verdict = "Not enough independent windows to judge yet."; vcls = "muted"; }
    else if (ic.mean > 0.02 && ic.t > 2) { verdict = "The rating ranks future winners better than chance, and the result survives the overlap correction."; vcls = "pos"; }
    else if (ic.mean > 0.02) { verdict = "The rating ranks in the right direction, but with too few independent windows to call it skill yet."; vcls = "warn"; }
    else if (ic.mean < -0.02 && ic.t < -2) { verdict = "The rating ranks future winners backwards: higher ratings have underperformed."; vcls = "neg"; }
    else { verdict = "No measurable ranking ability at this horizon so far."; vcls = "muted"; }

    const kpis = `
      <div class="co-kpis tr-kpis">
        <div class="kpi"><div class="kpi-label">Information coefficient</div><div class="kpi-value ${cls(ic.mean)}">${fmtN(ic.mean, 3)}</div><div class="kpi-sub">rank correlation rating ↔ excess return</div></div>
        <div class="kpi"><div class="kpi-label">t-statistic</div><div class="kpi-value">${fmtN(ic.t, 2)}</div><div class="kpi-sub">on ${fmtN(ic.nEff, 0)} independent window${ic.nEff === 1 ? "" : "s"}</div></div>
        <div class="kpi"><div class="kpi-label">Directional hit rate</div><div class="kpi-value">${fmtP(h.hit.p)}</div><div class="kpi-sub">95% CI ${fmtP(h.hit.lo)} – ${fmtP(h.hit.hi)}</div></div>
        <div class="kpi"><div class="kpi-label">Top − bottom quintile</div><div class="kpi-value ${cls(h.spread.mean)}">${signP(h.spread.mean)}</div><div class="kpi-sub">by upside, excess return</div></div>
        <div class="kpi"><div class="kpi-label">Observations</div><div class="kpi-value">${fmtN(h.n, 0)}</div><div class="kpi-sub">over ${fmtN(h.nDates, 0)} overlapping dates</div></div>
      </div>`;

    // ---- extra-rendimento per fascia di rating ----
    const bTbl = tbl(["Rating band", "Observations", "Avg. excess return", "Share positive"],
      h.buckets.map(b => ({
        cells: [
          b.label,
          b.n ? fmtN(b.n, 0) : "—",
          b.n ? `<span class="${cls(b.excess)}">${signP(b.excess)}</span>` : "—",
          b.n ? fmtP(b.hit) : "—",
        ],
      })));

    const calib = h.calib;
    const calibCard = `
      <div class="card">
        <h3>Target price calibration</h3>
        <div class="card-sub">How far the realised price ended from the target the model had published ${h.label.toLowerCase()} earlier</div>
        <div class="tp-cards">
          <div class="tp-card"><div class="t">Median absolute error</div><div class="p">${fmtP(calib.medErr)}</div><div class="d muted">on ${fmtN(calib.n, 0)} targets</div></div>
          <div class="tp-card"><div class="t">Targets actually reached</div><div class="p">${fmtP(calib.reached)}</div><div class="d muted">price crossed the target</div></div>
          <div class="tp-card"><div class="t">Systematic bias</div><div class="p ${cls(-calib.bias)}">${signP(calib.bias)}</div><div class="d muted">${calib.bias > 0 ? "targets set too high" : "targets set too low"}</div></div>
        </div>
      </div>`;

    box.innerHTML = header + `
      <div class="card">
        <div class="tr-head"><h3>Signal quality</h3>${seg}</div>
        <div class="card-sub">Measured at ${h.label.toLowerCase()}, against the equal-weight average of the same universe — so market direction is stripped out and only selection is judged.</div>
        <p class="tr-verdict ${vcls}">${verdict}</p>
        ${kpis}
      </div>
      <div class="grid-2">
        <div class="card"><h3>Excess return by rating band</h3>
          <div class="card-sub">If the model ranks well, this column falls from top to bottom</div>${bTbl}</div>
        ${calibCard}
      </div>
      ${liveCurve}
      ` + methodologyCard();
  }

  // nota metodologica: sta sotto la vista sia quando ci sono numeri sia quando
  // non ce ne sono ancora, perché è la parte che rende leggibile il resto
  function methodologyCard() {
    return `<div class="card">
      <h3>How this is measured</h3>
      <ul class="tr-meth">
        <li><b>Benchmark.</b> Every return is compared with the equal-weight average of the same universe on the same dates. A stock up 21% while the universe is up 20% counts as +1, not +21: this isolates selection from market direction.</li>
        <li><b>Overlapping windows.</b> Each day is a possible starting point, so observations are not independent. Significance uses the number of independent windows (days of history ÷ horizon), not the number of observations — without this correction every t-statistic would look far stronger than it is.</li>
        <li><b>Information coefficient.</b> Spearman rank correlation between the rating and the subsequent excess return, computed across companies on each date and then averaged. In equity research an IC of 0.03–0.05 is already considered a useful signal.</li>
        <li><b>Hit rate.</b> Share of cases where the sign of the published upside matched the sign of the realised excess return, with a Wilson 95% interval — which stays honest when observations are few.</li>
        <li><b>Ratings are the automatic ones.</b> Manual analyst overrides never enter the history, otherwise the record would not be reproducible.</li>
        <li><b>Returns are in local currency</b>, excluding FX, and exclude dividends: they measure the price call, not total return.</li>
        <li><b>No backfill.</b> History starts at the first snapshot. Recomputing past ratings from today's financials would be look-ahead bias, not a track record.</li>
      </ul>
    </div>`;
  }

  // ============================================================
  // Vista METODO — che cosa calcola il modello, con quali dati e
  // con quali approssimazioni. È la pagina che rende verificabile
  // tutto il resto: i limiti sono dichiarati, non nascosti.
  // ============================================================
  function renderMethod() {
    const box = $("#methodBody");
    if (!box) return;
    const upd = $("#methodUpd");
    const gen = window.TQ_DATA && window.TQ_DATA.generatedAt ? new Date(window.TQ_DATA.generatedAt) : null;
    if (upd) upd.textContent = gen ? "data updated " + gen.toLocaleDateString(LOC()) : "";

    const src = tbl(["Input", "Source", "Refresh"], [
      { cells: ["Financial statements, prices, shares outstanding", "Yahoo Finance (<code>build/yahoo.py</code>)", "every day, 08:30"] },
      { cells: ["Risk-free rate (10Y Treasury)", "FRED — St. Louis Fed", "every day"] },
      { cells: ["Macro indicators and cycle phase", "FRED — St. Louis Fed (<code>build/macro.py</code>)", "every day"] },
      { cells: ["Sector betas, ERP, country risk premium", "Damodaran, stored in <code>build/market_params.json</code>", "manual, when Damodaran publishes"] },
      { cells: ["Company logos", "Wikidata (<code>build/wikilogos.py</code>)", "only for new companies"] },
      { cells: ["Model track record", "the model itself (<code>build/track.js</code>)", "one snapshot per day"] },
    ]);

    const approx = tbl(["Model input", "What the method calls for", "What is actually used"], [
      { cells: ["Historical NTM multiples", "Forward multiple averages (Tikr)", "EV(t) over realised metric (t+1)"] },
      { cells: ["Sector beta, D/E, tax rate", "Damodaran, Betas by Industry", "company beta and its own D/E"] },
      { cells: ["Equity and country risk premium", "Damodaran, monthly", "constants: ERP 4.6%, CRP by country"] },
      { cells: ["Sector EV/Ebitda for the exit multiple", "Damodaran", "peer average within the dataset"] },
      { cells: ["Discretionary qualitative drivers", "Analyst judgement", "heuristics on the data, or a neutral score"] },
      { cells: ["Main division weight, seasonality", "Segment reporting", "neutral value (4–5)"] },
      { cells: ["Committed lines, announced M&A and dividends", "Company press releases", "30% of cash; year-1 expected dividends"] },
      { cells: ["Relevance of each valuation method", "A <i>Relevant? yes/no</i> switch the analyst sets by hand", "the same switch, decided by declared rules — and still overridable by hand on every company page"] },
    ]);

    box.innerHTML = `
      <div class="card">
        <h3>What this model is</h3>
        <div class="card-sub">And, just as importantly, what it is not</div>
        <p class="me-p">Aequm reproduces, step by step, a standard fundamental analysis and equity valuation process: financial statements are restated, the business and financial profiles are scored and crossed into a rating matrix, liquidity and market quality adjust that rating in notches, and three independent valuation methods — historical multiples, peer regression and DCF — produce three target prices whose average drives the final verdict on a 0–10 scale.</p>
        <p class="me-p">The formulas are those of the source workbook, cell for cell — the rating thresholds, the WACC build-up, the peer regression, the two terminal values and the way the three target prices are averaged. What the workbook leaves to the analyst is a <i>Relevant? yes/no</i> switch on each method; here that switch is decided by declared rules, and can still be overridden by hand on any company page.</p>
        <p class="me-p">Where the methods contradict each other badly enough that averaging them would be meaningless, the model says so instead of publishing a number: ${(() => {
          let bad = 0, tot = 0;
          for (const t of Object.keys(COMPANIES)) {
            tot++;
            try { if (!isFinite(Engine.computeAll(COMPANIES[t], {}).synth.avgTarget)) bad++; } catch (e) { bad++; }
          }
          return `${bad} of the ${tot} companies currently carry no target price for that reason`;
        })()}.</p>
        <p class="me-p">It is a <b>rules-based model, not a recommendation</b>. Every number below comes from a published formula applied to public data. Where the method calls for an input that is not machine-readable, an approximation is used — and every one of them is listed on this page rather than buried in the code.</p>
      </div>

      <div class="card">
        <h3>Data and refresh cadence</h3>
        <div class="card-sub">The site recomputes itself from source data every morning; nothing on it is entered by hand</div>
        ${src}
        <p class="me-note">Yahoo Finance is not an official API. When a company fails to download, the pipeline <b>keeps the previous values</b> instead of deleting them: in the worst case a company is stale, never blank or invented.</p>
      </div>

      <div class="card">
        <h3>Declared approximations</h3>
        <div class="card-sub">Where the model departs from the textbook method, and why</div>
        ${approx}
      </div>

      <div class="card">
        <h3>Known limitations</h3>
        <ul class="tr-meth">
          <li><b>Estimates are mechanical.</b> The three forecast years are extrapolated from the model's own assumptions, not from analyst consensus. For companies at a turning point they will be wrong.</li>
          <li><b>Financials are as currently reported.</b> Restatements and reclassifications are not point-in-time, so historical multiples can differ from what was observable at the time.</li>
          <li><b>Peer groups are sector-based</b>, built inside the covered universe. For conglomerates and unusual business models the comparables are weak, and the peer regression is excluded automatically when there are too few of them. The fitted line is read wherever the company falls, including outside the cloud of peers — as in the workbook — so when the result stops making sense it is the relevance test that drops it, not a correction to the formula.</li>
          <li><b>A method that disagrees is dropped, not averaged.</b> With three methods, any target more than 75% away from the median is excluded. With two, the DCF is the reference — it is the absolute method, while multiples and peers depend on comparisons that break more easily — and a relative method more than three times away from it is dropped. If what survives is worth more than three times the market price, or less than a third of it, the valuation is declared unreliable rather than published.</li>
          <li><b>The DCF is dropped when its two terminal values disagree</b> by more than a factor of three. Gordon growth and an exit multiple should bracket the same number from two sides; when they do not, their average is a midpoint between two unrelated figures.</li>
          <li><b>Financials and utilities</b> do not fit an EV/Ebitda and FCFF framework well; their ratings lean more on the qualitative and liquidity blocks. For banks in particular the DCF still produces a number — deposits are not operating debt, so the enterprise-to-equity bridge is not meaningful — and it should be read as the weakest of the three methods rather than as a fair value.</li>
          <li><b>Currency.</b> Statements are converted where needed, but returns and target prices are expressed in the listing currency, with no FX hedging assumption.</li>
          <li><b>No dividends in the returns.</b> The track record measures price calls, not total return.</li>
          <li><b>Coverage is ${Object.keys(COMPANIES).length} companies</b>, mostly US large caps plus European blue chips: results do not generalise to small caps or emerging markets.</li>
        </ul>
      </div>

      <div class="card">
        <h3>How performance is judged</h3>
        <div class="card-sub">The model grades itself in public, on the Track record page</div>
        <p class="me-p">The rating and target price of every company are recorded daily and compared with what actually happened, against the equal-weight average of the same universe. The measurement corrects for overlapping windows, reports confidence intervals rather than point estimates alone, and contains no backfilled history.</p>
        <button class="me-link" type="button" data-goto="track">Open the track record →</button>
      </div>

      <p class="macro-credit">Method based on the fundamental analysis and equity valuation process taught in equity research · Not investment advice.</p>`;
  }

  // ============================================================
  // La scala maestra: il volto dello strumento.
  // Ogni società è una tacca dove cade il suo rating; il cursore
  // rosso segna la mediana. Non calcola niente di nuovo — legge i
  // rating che il motore ha già prodotto.
  // ============================================================
  function renderMasterScale() {
    const host = $("#masterScale");
    if (!host) return;
    const list = computeList();
    const scores = list.map(x => x.s.finalScore).filter(isFinite).sort((a, b) => a - b);
    if (!scores.length) return;
    const median = scores[Math.floor(scores.length / 2)];

    // istogramma a passo 0,25 lungo la scala: la densità è il disegno
    const STEP = 0.25, bins = new Array(Math.ceil(10 / STEP) + 1).fill(0);
    scores.forEach(v => { bins[Math.round(v / STEP)]++; });
    const peak = Math.max(...bins);
    const marks = bins.map((n, i) => n
      ? `<span class="ms-tick" style="left:${(i * STEP / 10) * 100}%;height:${18 + (n / peak) * 46}px;opacity:${0.28 + (n / peak) * 0.62}"></span>`
      : "").join("");

    // tacche intere con il numero inciso sotto
    const ticks = Array.from({ length: 11 }, (_, i) =>
      `<span class="ms-major" style="left:${i * 10}%"><i></i><b>${i}</b></span>`).join("");

    const BANDS = [[0, 3, "Critical"], [3, 6, "Weak"], [6, 8, "Solid"], [8, 10, "Excellent"]];
    const bands = BANDS.map(([a, b, label]) =>
      `<span class="ms-band" style="left:${a * 10}%;width:${(b - a) * 10}%">${label}</span>`).join("");

    const withheld = list.filter(x => !isFinite(x.s.avgTarget)).length;
    const nt = $("#statNoTarget");
    if (nt) nt.textContent = String(withheld);

    host.innerHTML = `
      <div class="ms-readout">
        <span class="ms-value">${fmtN(median, 1)}</span>
        <span class="ms-caption">median reading<br>of ${scores.length} companies</span>
      </div>
      <div class="ms-axis">
        <div class="ms-bands">${bands}</div>
        <div class="ms-field">${marks}<span class="ms-cursor" style="left:${(median / 10) * 100}%"></span></div>
        <div class="ms-rule">${ticks}</div>
      </div>`;
  }

  // ---- Navigazione: sidebar a sinistra ----
  const VIEWS = ["landing", "allstocks", "track", "method", "macro", "dashboard"];
  function showView(name) {
    VIEWS.forEach(v => { const elv = $("#" + v); if (elv) elv.classList.toggle("hidden", v !== name); });
    document.querySelectorAll("#sideNav button").forEach(b =>
      b.classList.toggle("active", b.dataset.view === name));
    if (name === "allstocks") { renderAll(); const s = $("#allSearch"); if (s) s.focus(); }
    if (name === "track") renderTrack();
    if (name === "method") renderMethod();
    if (name === "macro") renderMacro();
    if (name !== "dashboard") setHash(name === "landing" ? "" : name);   // deep-link
    window.scrollTo({ top: 0 });
  }
  $("#sideNav").addEventListener("click", e => {
    const b = e.target.closest("button[data-view]");
    if (b) showView(b.dataset.view);
  });
  // selettore dell'orizzonte nella vista Track record
  const trackBodyEl = $("#trackBody");
  if (trackBodyEl) trackBodyEl.addEventListener("click", e => {
    const b = e.target.closest("#trackHoriz button[data-h]");
    if (!b || b.disabled) return;
    trackHorizon = b.dataset.h;
    renderTrack();
  });
  // rimando dalla pagina Metodo al Track record
  const methodBodyEl = $("#methodBody");
  if (methodBodyEl) methodBodyEl.addEventListener("click", e => {
    const b = e.target.closest("[data-goto]");
    if (b) showView(b.dataset.goto);
  });
  $("#brandHome").addEventListener("click", () => showView("landing"));
  // i pulsanti della home portano alle viste: stanno fuori dalla sidebar,
  // quindi servono di un gestore proprio
  const landingEl = $("#landing");
  if (landingEl) landingEl.addEventListener("click", e => {
    const b = e.target.closest("button[data-view]");
    if (b) showView(b.dataset.view);
  });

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
    if (["allstocks", "track", "method", "macro"].includes(h)) return showView(h);
    showView("landing");
  }
  window.addEventListener("hashchange", () => {
    if (suppressHash) { suppressHash = false; return; }
    applyHash();
  });

  // tasto Indietro della scheda società → torna alla lista di provenienza
  const coBackEl = $("#coBack");
  if (coBackEl) coBackEl.addEventListener("click", () => showView(lastListView));

  // ---- Reveal on scroll (home): le sezioni si svelano scendendo ----
  (function () {
    const els = [...document.querySelectorAll("#landing .home-intro, #landing .home-sec-head, #landing .an-step, #landing .cov, #landing .home-verdict, #landing .home-cta")];
    if (!els.length) return;
    els.forEach(el => el.classList.add("reveal"));
    // le celle della griglia di copertura entrano scaglionate per riga
    document.querySelectorAll("#landing .cov").forEach((el, i) => { el.style.transitionDelay = ((i % 4) * 60) + "ms"; });
    const pending = new Set(els);
    const settle = el => {                    // a reveal finito si torna alle transizioni normali (hover)
      el.classList.remove("reveal", "in");
      el.style.transitionDelay = "";
    };
    const revealEl = el => {
      if (!pending.has(el)) return;
      pending.delete(el);
      if (io) io.unobserve(el);
      el.classList.add("in");
      const delay = parseFloat(el.style.transitionDelay) || 0;
      setTimeout(() => settle(el), 950 + delay);
    };
    let io = null;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(entries => {
        entries.forEach(en => { if (en.isIntersecting) revealEl(en.target); });
      }, { rootMargin: "0px 0px -10% 0px", threshold: 0.05 });
      els.forEach(el => io.observe(el));
    }
    // fallback su scroll: garantisce il reveal anche dove l'observer non scatta
    const sweep = () => {
      if (!pending.size) { window.removeEventListener("scroll", sweep); return; }
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      const lim = vh * 0.92;
      pending.forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.top < lim && r.bottom > 0) revealEl(el);
      });
    };
    window.addEventListener("scroll", sweep, { passive: true });
    sweep();                                  // quel che è già in vista appare subito
  })();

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
  const coPdfEl = $("#coPdf");
  if (coPdfEl) coPdfEl.addEventListener("click", downloadReport);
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
              `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#5f676d" font-size="10">${fmtM(v)}</text>`;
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
      xlab += `<text x="${cx}" y="${H - 6}" text-anchor="middle" fill="#4a5158" font-size="10.5">${lb}</text>`;
    });
    const legend = series.map(s => `<span class="li"><span class="sw" style="background:${s.color}"></span>${s.name}</span>`).join("");
    const estNote = opts.estFrom != null ? `<span class="li"><span class="sw" style="background:rgba(31,35,39,0.28)"></span>${opts.estLabel || "estimate years (translucent)"}</span>` : "";
    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.aria || 'Bar chart'}">${grid}${bars}${xlab}</svg><div class="legend">${legend}${estNote}</div></div>`;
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
      grid += `<line x1="${padL}" y1="${yy}" x2="${W - 6}" y2="${yy}" stroke="rgba(31,35,39,0.14)"/>` +
              `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#5f676d" font-size="10">${opts.pct ? fmtP(v, 0) : fmtM(v)}</text>`;
    }
    labels.forEach((lb, i) => { xlab += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" fill="#4a5158" font-size="10.5">${lb}</text>`; });
    const paths = series.map(s => {
      const pts = s.data.map((v, i) => isFinite(v) ? `${x(i)},${y(v)}` : null).filter(Boolean);
      const dots = s.data.map((v, i) => isFinite(v) ? `<circle cx="${x(i)}" cy="${y(v)}" r="3.2" fill="${s.color}"><title>${labels[i]} · ${s.name}: ${opts.pct ? fmtP(v) : fmtM(v)}</title></circle>` : "").join("");
      return `<polyline points="${pts.join(" ")}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round"/>${dots}`;
    }).join("");
    const legend = series.map(s => `<span class="li"><span class="sw" style="background:${s.color}"></span>${s.name}</span>`).join("");
    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.aria || 'Line chart'}">${grid}${paths}${xlab}</svg><div class="legend">${legend}</div></div>`;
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
      grid += `<line x1="${x0}" y1="${Y(v)}" x2="${x1}" y2="${Y(v)}" stroke="rgba(31,35,39,0.12)"/>` +
              `<text x="${x0 - 9}" y="${Y(v) + 4}" text-anchor="end" fill="#5f676d" font-size="11">${fmtN(v, 1)}x</text>`;
      const vx = minX + sx * i / 4;
      grid += `<line x1="${X(vx)}" y1="${y0}" x2="${X(vx)}" y2="${y1}" stroke="rgba(31,35,39,0.08)"/>` +
              `<text x="${X(vx)}" y="${H - 26}" text-anchor="middle" fill="#5f676d" font-size="11">${fmtP(vx, 0)}</text>`;
    }
    // etichette degli assi
    grid += `<text x="${(x0 + x1) / 2}" y="${H - 7}" text-anchor="middle" fill="#4a5158" font-size="11.5" font-weight="600">${opts.xLabel || "Crescita attesa (CAGR)"}</text>`;
    grid += `<text x="14" y="${(y0 + y1) / 2}" text-anchor="middle" fill="#4a5158" font-size="11.5" font-weight="600" transform="rotate(-90 14 ${(y0 + y1) / 2})">${opts.yLabel || "Multiplo"}</text>`;

    // retta di regressione confinata nell'area del grafico (clip)
    const clipId = "clip" + Math.random().toString(36).slice(2, 8);
    const line = `<defs><clipPath id="${clipId}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/></clipPath></defs>` +
      `<line clip-path="url(#${clipId})" x1="${X(minX)}" y1="${Y(reg.intercept + reg.slope * minX)}" x2="${X(maxX)}" y2="${Y(reg.intercept + reg.slope * maxX)}" stroke="#8a5d16" stroke-width="2.2" stroke-dasharray="7 6"/>`;

    // punti: peer grigi con etichetta, società in blu evidenziata
    const dots = points.map(p => {
      const cx = X(p.x), cy = Y(p.y);
      const labelUp = cy > y0 + 26;   // etichetta sopra se c'è spazio, sennò sotto
      const ly = labelUp ? cy - 12 : cy + 20;
      if (p.main) {
        return `<circle cx="${cx}" cy="${cy}" r="10" fill="rgba(10,132,255,0.25)"/>` +
          `<circle cx="${cx}" cy="${cy}" r="6" fill="#2c5f4f" stroke="#fff" stroke-width="1.4"><title>${p.name}: ${fmtP(p.x)} · ${fmtN(p.y, 1)}x</title></circle>` +
          `<text x="${cx}" y="${labelUp ? cy - 16 : cy + 24}" text-anchor="middle" fill="#2c5f4f" font-size="12" font-weight="700">${p.name}</text>`;
      }
      return `<circle cx="${cx}" cy="${cy}" r="4.5" fill="rgba(31,35,39,0.55)"><title>${p.name}: ${fmtP(p.x)} · ${fmtN(p.y, 1)}x</title></circle>` +
        `<text x="${cx}" y="${ly}" text-anchor="middle" fill="#5f676d" font-size="10">${p.name}</text>`;
    }).join("");
    const legend = `<div class="legend"><span class="li"><span class="sw" style="background:#2c5f4f"></span>${opts.mainLabel || "Società analizzata"}</span><span class="li"><span class="sw" style="background:rgba(31,35,39,0.55)"></span>Peer</span><span class="li"><span class="sw" style="background:#8a5d16"></span>Retta di regressione</span></div>`;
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
    return t >= 0.72 ? "rgba(48,209,88,0.18); color:#2c5f4f" : t >= 0.45 ? "rgba(255,214,10,0.15); color:#8a5d16" : "rgba(255,69,58,0.16); color:#b3352b";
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

  function renderHeader(D) {
    const c = D.company;
    const logo = $("#coLogo");
    const key = c._key || c.ticker;
    const tone = (window.TQ_LOGOS || {})[key];
    logo.classList.remove("logo-tile", "tone-dark", "tone-light", "tone-mid");
    if (tone) {
      logo.textContent = "";
      logo.style.background = "";
      logo.classList.add("logo-tile", "tone-" + tone);
      logo.dataset.logoFor = key;
      logo.innerHTML = `<img src="assets/logos/${encodeURIComponent(key)}.png" alt="" decoding="async">`;
    } else {
      delete logo.dataset.logoFor;
      logo.textContent = c.ticker[0];
      logo.style.background = `linear-gradient(135deg, ${c.color1}, ${c.color2})`;
    }
    $("#coName").textContent = c.name;
    $("#coMeta").textContent = `${c.ticker} · ${c.exchange} · ${c.sector} · ${c.country}`;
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
  // ============================================================
  // Tesi d'investimento generata dai punteggi del modello
  // ------------------------------------------------------------
  // Non è testo libero: ogni frase cita il driver e il numero da cui
  // nasce, così la tesi resta verificabile riga per riga nelle sezioni
  // successive. Se un punteggio cambia, cambia la frase.
  // ============================================================
  const FIN_EN = [
    { name: "revenue scale", fmt: v => fmtM(v) + " mln" },
    { name: "Ebitda margin", fmt: v => fmtP(v) },
    { name: "return on capital employed", fmt: v => fmtP(v) },
    { name: "interest coverage", fmt: v => fmtX(v) },
    { name: "leverage", fmt: v => fmtX(v) + " net debt/Ebitda" },
    { name: "cash generation on debt", fmt: v => fmtP(v) },
    { name: "debt on capital employed", fmt: v => fmtP(v) },
  ];
  const BUS_EN = {
    paese: "country exposure", crescita: "sector growth", volatilita: "earnings stability",
    stagionalita: "seasonality", concentrazione: "competitive position",
    barriere: "barriers to entry", tecnologia: "technology risk",
    management: "management quality", azionariato: "ownership and access to capital",
    diversificazione: "business diversification",
  };

  // giudizi del motore (italiani) → aggettivi inglesi per la prosa
  // Le stesse parole che il vocabolario i18n usa nel resto del sito, in
  // minuscolo perché nella prosa stanno dentro la frase: un report che
  // dice "adequate" dove la scheda dice "Sufficient" sembra un altro giudizio.
  const GIU_EN = {
    // profilo finanziario / liquidità / giudizio finale
    "Eccellente": "excellent", "Ottimo": "great", "Buono": "good",
    "Sufficiente": "sufficient", "Insufficiente": "insufficient",
    "Gravemente insufficiente": "severely insufficient",
    "Soddisfacente": "satisfactory", "Critica": "critical", "Molto buono": "very good",
    "Discreto": "fair", "Debole": "weak", "Rischioso": "risky", "Critico": "critical",
    // profilo di business (scala propria: da "molto solido" a "pericolante")
    "Molto solido": "very solid", "Solido": "solid", "Stabile": "stable",
    "Poco stabile": "shaky", "Logoro": "worn", "Pericolante": "precarious",
    // verdetto speciale quando la liquidità è sotto 0,80x
    "Evitare l'investimento (liquidità critica)": "avoid — liquidity is critical",
  };
  const gEn = g => GIU_EN[g] || (g || "").toLowerCase();
  // "a", "a and b", "a, b and c"
  const joinEn = a => a.length <= 1 ? (a[0] || "")
    : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];

  // ============================================================
  // Narrativa completa della società — il testo del report PDF.
  // Ogni frase nasce da un numero del modello: se il numero cambia,
  // cambia la frase. Nessun testo scritto a mano per singola società.
  // ============================================================
  function narrative(D) {
    const c = D.company, s = D.synth, r = D.r, cur = c.currency, P = c.price;
    const f = c.fin;
    const out = [];
    const M = n => fmtM(n) + " " + cur + " mln";

    // ---------- 1. il verdetto e da dove nasce ----------
    const drivers = [];
    if (s.liqNotch) drivers.push(`${s.liqNotch > 0 ? "+" : ""}${s.liqNotch} for liquidity`);
    if (s.qualNotch) drivers.push(`${s.qualNotch > 0 ? "+" : ""}${fmtN(s.qualNotch, 2)} for market quality`);
    if (s.quantNotch) drivers.push(`${s.quantNotch > 0 ? "+" : ""}${s.quantNotch} for valuation`);
    out.push({ title: "Verdict", paras: [
      // nel caso "evitare" il giudizio lo porta il paragrafo successivo:
      // ripeterlo qui produrrebbe un doppio inciso illeggibile
      `${c.name} (${c.ticker}, ${c.exchange}) is rated <b>${s.finalLabel}</b>${s.avoid ? "" : ` — <b>${gEn(s.giudizio)}</b>`}, a final score of ${fmtN(s.finalScore, 2)} out of 10. The score starts from the rating matrix, which crosses a business profile of ${fmtN(D.bp.media, 2)} with a financial profile of ${fmtN(D.fp.media, 2)} and lands on cell <b>${s.matrixCell}</b> (${fmtN(s.matrixScore, 2)}).` +
        (drivers.length ? ` Three notch adjustments follow — ${joinEn(drivers)} — each worth a third of a point.` : ` No notch adjustment applies.`),
      `At ${fmtPrice(P, cur)} the shares trade ${isFinite(s.avgUp) ? `${signP(s.avgUp)} against an average target of ${fmtPrice(s.avgTarget, cur)}` : "with no computable target"}, derived from ${["none of the three", "one of the three", "two of the three", "all three"][s.targets.filter(t => t.relevant).length]} valuation methods.` +
        (D.liq.avoid ? ` <b>The liquidity analysis flags this company as one to avoid</b>: sources of cash do not cover the commitments falling due over the next 12–18 months.` : ""),
    ] });

    // ---------- 2. profilo di business ----------
    const bs = D.bp.scores.filter(b => BUS_EN[b.key]).map(b => ({ ...b, ratio: b.score / b.max }));
    const bTop = bs.slice().sort((a, b) => b.ratio - a.ratio).slice(0, 3);
    const bBot = bs.slice().sort((a, b) => a.ratio - b.ratio).slice(0, 3);
    out.push({ title: "Business profile", paras: [
      `Ten qualitative drivers describe how solid the business is in itself, independently of the share price. The rebalanced average is ${fmtN(D.bp.media, 2)}, which the method reads as <b>${gEn(D.bp.giudizio)}</b>.`,
      `The strongest drivers are ${joinEn(bTop.map(b => `${BUS_EN[b.key]} (${b.score}/${b.max})`))}. The weakest are ${joinEn(bBot.map(b => `${BUS_EN[b.key]} (${b.score}/${b.max})`))} — these are where the business profile loses ground, and therefore where the rating matrix row could improve.`,
    ] });

    // ---------- 3. profilo finanziario ----------
    const m = D.fp.metrics;
    const rev3 = f.revenues[2], revCagr = r.cagrRev, revFwd = r.cagrRevFwd;
    const em = r.ebitdaMargin[2], emEst = r.ebitdaMargin[5];
    const finTop = m.map((x, i) => ({ x, i })).filter(x => FIN_EN[x.i]).sort((a, b) => b.x.score - a.x.score).slice(0, 2);
    const finBot = m.map((x, i) => ({ x, i })).filter(x => FIN_EN[x.i]).sort((a, b) => a.x.score - b.x.score).slice(0, 2);
    const fpParas = [
      `Revenue over the last reported year is ${M(rev3)}, having grown at ${fmtP(revCagr)} a year over the last two, and the model's estimates imply ${fmtP(revFwd)} a year over the next three. The Ebitda margin stands at ${fmtP(em)} and is projected at ${fmtP(emEst)} by ${c.estYears[2]}; the Ebit margin is ${fmtP(r.ebitMargin[2])} and the net margin ${fmtP(r.niMargin[2])}.`,
      `Seven quantitative metrics, each scored 0 to 6 on the model's own thresholds, average ${fmtN(D.fp.media, 2)} — <b>${gEn(D.fp.giudizio)}</b>. The strongest are ${joinEn(finTop.map(t => `${FIN_EN[t.i].name} (${t.x.score}/6)`))}; the weakest are ${joinEn(finBot.map(t => `${FIN_EN[t.i].name} (${t.x.score}/6)`))}.`,
    ];
    // struttura finanziaria: cassa netta o debito, con i numeri
    if (D.fp.netCash) {
      fpParas.push(`The company sits in a <b>net cash position</b> of ${M(-r.pfn[2])}, so leverage, cash generation on debt and debt on capital employed all score the maximum by construction. Interest coverage is ${isFinite(r.coverage[2]) ? fmtX(r.coverage[2]) : "not meaningful, financial charges being immaterial"}.`);
    } else {
      // la copertura degli oneri non è calcolabile quando gli oneri finanziari
      // sono nulli o irrilevanti: dirlo, invece di stampare "n/a"
      const cov = isFinite(r.coverage[2])
        ? `with interest coverage at ${fmtX(r.coverage[2])}`
        : `with financial charges too small for interest coverage to be meaningful`;
      fpParas.push(`Net debt is ${M(r.pfn[2])}, equal to ${fmtX(r.leverage[2])} Ebitda and ${fmtP(r.pfnCin[2])} of capital employed, ${cov}. Free cash flow in the last reported year was ${M(r.fcf[2])}.`);
    }
    out.push({ title: "Financial profile", paras: fpParas });

    // ---------- 4. liquidità ----------
    out.push({ title: "Liquidity", paras: [
      `Over the next 12–18 months the company can call on ${M(D.liq.totFonti)} of sources — cash on hand, expected free cash flow, undrawn committed lines and any announced disposals — against ${M(D.liq.totImpieghi)} of uses, chiefly short-term debt and announced dividends. The ratio is <b>${fmtX(D.liq.index)}</b>, which the method reads as ${gEn(D.liq.giudizio)}${D.liq.notch ? ` and which moves the rating by ${s.liqNotch > 0 ? "+" : ""}${s.liqNotch} notch${Math.abs(s.liqNotch) === 1 ? "" : "es"}` : ", leaving the rating unchanged"}.`,
      D.liq.avoid
        ? `Below 0.80x the method's verdict is unambiguous: the investment is to be avoided until the funding gap is closed, regardless of how attractive the valuation looks.`
        : `The thresholds are explicit: 1.40x and above is excellent, 1.20x satisfactory, 1.10x adequate, below 0.80x means the investment should be avoided.`,
    ] });

    // ---------- 5. qualità di mercato ----------
    const qPos = D.qual.items.filter(q => q.value > 0).length;
    const qNeg = D.qual.items.filter(q => q.value < 0).length;
    out.push({ title: "Market quality", paras: [
      `Twelve questions about the stock as an investment — growth, brand durability, concentration, beta, short interest, self-funding, cash conversion, founder ownership, ROE, ESG, shareholder return and disclosure quality — sum to ${fmtN(D.qual.total, 0)}, which divided by three gives ${signP ? "" : ""}${fmtN(D.qual.notch, 2)} notches. ${qPos} answer${qPos === 1 ? "" : "s"} score${qPos === 1 ? "s" : ""} positively and ${qNeg} negatively.`,
    ] });

    // ---------- 6. valutazione ----------
    const METH2 = { mult: "Historical multiples", peer: "Peer regression", dcf: "DCF" };
    const tr = txt => (window.TQ_tp ? window.TQ_tp(txt) : txt);
    const vParas = [
      `Three independent methods are attempted. ${s.targets.map(t => {
        const base = `<b>${METH2[t.key]}</b> ${isFinite(t.tp) ? `values the share at ${fmtPrice(t.tp, cur)} (${signP(t.up)})` : "cannot be computed"}`;
        return base + (t.relevant ? "" : ` but is excluded — ${t.reason ? tr(t.reason) : "not applicable here"}`) + ".";
      }).join(" ")}`,
      isFinite(s.avgTarget)
        ? `Averaging the methods that survive the relevance test gives ${fmtPrice(s.avgTarget, cur)}, ${signP(s.avgUp)} against the current price. On the model's scale that is worth ${s.quantNotch >= 0 ? "+" : ""}${s.quantNotch} notch${Math.abs(s.quantNotch) === 1 ? "" : "es"}: below −10% costs two, −10% to 0 costs one, 0 to +20% is neutral, +20% to +35% adds one, above +35% adds two.`
        : `No method survives the relevance test, so no target price is published and the quantitative notch is zero.`,
    ];
    // DCF con intervallo di scenari, se calcolabile
    if (Engine.dcfScenarios && isFinite(D.dcf.fair)) {
      const sc = Engine.dcfScenarios(D);
      if (sc.every(x => isFinite(x.fair))) {
        const lo = Math.min(...sc.map(x => x.fair)), hi = Math.max(...sc.map(x => x.fair));
        vParas.push(`The DCF discounts ten years of free cash flow at a WACC of ${fmtP(D.wacc.wacc)} — cost of equity ${fmtP(D.wacc.ke)} on a relevered beta of ${fmtN(D.wacc.releveredBeta, 2)}, cost of debt ${fmtP(D.wacc.kd)} — and blends a Gordon terminal value at ${fmtP(D.dcf.g, 2)} perpetual growth with an exit multiple of ${fmtX(D.dcf.exitM)}. Moving those assumptions together produces a range of ${fmtPrice(lo, cur)} in the bear case to ${fmtPrice(hi, cur)} in the bull case, against ${fmtPrice(P, cur)} today${P > hi ? " — the shares trade above even the bull case" : P < lo ? " — the shares trade below even the bear case" : ""}.`);
      }
    }
    out.push({ title: "Valuation", paras: vParas });

    // ---------- 7. rischi e trigger ----------
    const risks = [];
    const worst = m.map((x, i) => ({ x, i })).filter(x => FIN_EN[x.i]).sort((a, b) => a.x.score - b.x.score)[0];
    if (worst && worst.x.score <= 3) risks.push(`${FIN_EN[worst.i].name} is the weakest of the seven financial metrics at ${worst.x.score}/6; lifting it is what would move the rating matrix column`);
    if (D.liq.notch <= 0) risks.push(`liquidity cover of ${fmtX(D.liq.index)} would need to reach 1.40x to earn a positive notch`);
    if (isFinite(s.avgUp) && s.avgUp < 0.20) risks.push(`the average target would need to reach ${fmtPrice(P * 1.20, cur)} — a +20% upside — for the valuation notch to turn positive`);
    if (isFinite(s.avgUp) && s.avgUp >= 0.20 && s.avgUp <= 0.35) risks.push(`an upside above +35% would add a second valuation notch`);
    const bWorst = bBot[0];
    if (bWorst) risks.push(`on the business side ${BUS_EN[bWorst.key]} scores ${bWorst.score}/${bWorst.max}, the lowest of the ten drivers`);
    if (isFinite(D.dcf.fair) && D.dcf.fair < P) risks.push(`the DCF alone justifies only ${fmtPrice(D.dcf.fair, cur)}: the current price embeds either a lower cost of capital or faster terminal growth than the model assumes`);
    // elenco puntato: incatenare cinque clausole in un periodo unico
    // produceva frasi illeggibili
    out.push({ title: "What would change the verdict", paras: [
      risks.length
        ? `The rating is not a static judgement — these are the levers that would move it.<ul class="rep-ul">${
            risks.map(x => `<li>${x.charAt(0).toUpperCase() + x.slice(1)}.</li>`).join("")}</ul>`
        : `No single driver dominates the current score.`,
      `Every figure above is recomputed each morning from the source data. The estimates are the model's own extrapolation, not analyst consensus, and the qualitative drivers use declared heuristics where the underlying input is not machine-readable.`,
    ] });

    return out;
  }

  // ============================================================
  // Report PDF — nota di ricerca scritta, 1-2 pagine
  // ------------------------------------------------------------
  // Documento di solo testo, generato direttamente in PDF da
  // js/pdf.js: si scarica al clic, senza passare dalla finestra di
  // stampa. Non è una copia della scheda — niente tabelle né
  // grafici — ma un riassunto che cita i numeri che contano e
  // lascia il dettaglio al sito.
  // ============================================================
  const PDF_INK   = [0.07, 0.07, 0.08];
  const PDF_GRAY  = [0.42, 0.42, 0.44];
  const PDF_BLUE  = [0.00, 0.376, 0.874];
  const PDF_GREEN = [0.10, 0.498, 0.216];
  const PDF_RED   = [0.765, 0.208, 0.169];
  const pdfSign = v => !isFinite(v) ? PDF_INK : v >= 0 ? PDF_GREEN : PDF_RED;

  function reportDoc(D) {
    const c = D.company, s = D.synth, cur = c.currency;
    const doc = PDF.doc({ marginX: 46, marginTop: 44, marginBottom: 46 });
    const today = new Date().toLocaleDateString(LOC(), { day: "numeric", month: "long", year: "numeric" });
    const gen = window.TQ_DATA && window.TQ_DATA.generatedAt ? new Date(window.TQ_DATA.generatedAt) : null;
    const source = (window.TQ_DATA && window.TQ_DATA.source) || "Yahoo Finance";

    // ---- carta intestata ----
    doc.text([{ t: "Aequm · Fundamental analysis and equity valuation" }],
      { size: 7.5, color: PDF_GRAY, tracking: 1.05, after: 5 });
    doc.rule({ thickness: 1.6, color: PDF_INK }).gap(13);

    const yTop = doc.y();
    doc.text([{ t: c.name, b: true }], { size: 17, leading: 19, width: 380 });
    // settore e paese arrivano dal dataset in italiano: sullo schermo li
    // traduce l'i18n del DOM, qui va chiesto a mano
    doc.text([{ t: TQtp(`${c.ticker} · ${c.exchange} · ${c.sector} · ${c.country}`) }],
      { size: 8.2, color: PDF_GRAY, width: 380 });
    const yLeft = doc.y();
    doc.setY(yTop);
    doc.text([{ t: s.finalLabel, b: true }], { size: 21, leading: 22, align: "right" });
    doc.text([{ t: `${fmtN(s.finalScore, 2)} / 10` }], { size: 7.6, align: "right", color: PDF_GRAY });
    doc.setY(Math.max(yLeft, doc.y())).gap(12);

    // ---- fascetta dei numeri chiave ----
    doc.rule({ thickness: 0.6, color: [0.78, 0.78, 0.80] }).gap(6);
    doc.columns([
      { label: "PRICE", value: fmtPrice(c.price, cur) },
      { label: "TARGET", value: fmtPrice(s.avgTarget, cur) },
      { label: "UPSIDE", value: signP(s.avgUp), color: pdfSign(s.avgUp) },
      { label: "WACC", value: fmtP(D.wacc.wacc) },
      { label: "VERDICT", value: TQtp(s.giudizio) },
    ]);
    doc.gap(6).rule({ thickness: 0.6, color: [0.78, 0.78, 0.80] }).gap(4);

    // ---- il testo, sezione per sezione ----
    for (const sec of narrative(D)) {
      doc.gap(9);
      doc.text([{ t: sec.title.toUpperCase(), b: true }],
        { size: 8.6, color: PDF_BLUE, tracking: 0.85, after: 3 });
      for (const para of sec.paras.filter(Boolean)) {
        const cut = para.indexOf("<ul");
        if (cut < 0) {
          doc.text(PDF.runs(para), { size: 9.6, leading: 13.6, align: "justify", after: 4 });
          continue;
        }
        // il paragrafo delle leve porta un elenco: prima l'attacco, poi i punti
        doc.text(PDF.runs(para.slice(0, cut)), { size: 9.6, leading: 13.6, align: "justify", after: 3 });
        const items = para.slice(cut).match(/<li>([\s\S]*?)<\/li>/g) || [];
        for (const it of items) {
          const body = it.replace(/<\/?li>/g, "");
          doc.text([{ t: "\u2022" }], { size: 9.6, leading: 13.2, indent: 8 });
          doc.setY(doc.y() - 13.2);
          doc.text(PDF.runs(body), { size: 9.6, leading: 13.2, indent: 20, after: 2.5 });
        }
        doc.gap(2);
      }
    }

    // ---- chiusura ----
    doc.gap(11).rule({ thickness: 0.6, color: [0.78, 0.78, 0.80] }).gap(7);
    doc.text(PDF.runs("<b>Method and limits.</b> Every figure above is computed by a rules-based model from public data, recomputed daily: statements are restated, business and financial profiles are scored and crossed into a rating matrix, and liquidity, market quality and valuation adjust the result in notches. Forecast years are the model's own extrapolation, not analyst consensus; statements are as currently reported, not point-in-time; peers are drawn from the covered universe. The full workings — statements, rating matrix, multiples, peer regression, WACC and DCF — are available on the site."),
      { size: 7.4, leading: 10.4, align: "justify", color: [0.24, 0.24, 0.27], after: 5 });
    doc.text(PDF.runs("<b>Not investment advice.</b> This is the automated output of a valuation model, produced for research and educational purposes, and is not a solicitation to buy or sell any security. Figures may contain errors and carry no warranty."),
      { size: 7.4, leading: 10.4, align: "justify", color: [0.24, 0.24, 0.27], after: 7 });
    doc.text([{ t: `Aequm · ${c.name} (${c.ticker}) · generated ${today} · data from ${source}${gen ? `, updated ${gen.toLocaleDateString(LOC())}` : ""} · amounts in millions of ${cur}` }],
      { size: 6.8, color: PDF_GRAY, align: "center" });

    return doc;
  }

  // i giudizi del motore sono italiani: nel PDF non c'è l'i18n del DOM,
  // quindi la traduzione va chiesta esplicitamente
  const TQtp = txt => (window.TQ_tp ? window.TQ_tp(txt) : txt);

  // Il clic scarica il file: nessuna finestra di stampa di mezzo.
  // Il pulsante si blocca per la durata della generazione, e il
  // ripristino passa da un solo punto perché un errore non lo lasci
  // morto fino al ricaricamento della pagina.
  let building = false;
  function downloadReport() {
    if (!current || building) return;
    const btn = $("#coPdf");
    building = true;
    if (btn) btn.classList.add("busy");
    try {
      const c = current.company;
      const key = c._key || c.ticker;
      const day = new Date().toISOString().slice(0, 10);
      reportDoc(current).download(`Aequm-${key.replace(/[^\w.-]/g, "")}-${day}.pdf`);
    } catch (e) {
      console.error("Report PDF non generato:", e);
    } finally {
      building = false;
      if (btn) btn.classList.remove("busy");
    }
  }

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
        <div class="verdict-score" style="color:${s.color === "green" ? "#2c5f4f" : s.color === "red" ? "#b3352b" : s.color === "orange" ? "#8a5d16" : "#2c5f4f"}">${s.finalLabel}</div>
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
            { name: "Ricavi", data: c.fin.revenues, color: "#2c5f4f" },
            { name: "Ebitda", data: c.fin.ebitda, color: "#8a5d16" },
          ], { estFrom: 3, aria: "Revenue and Ebitda by year" })}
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
      { cells: ["   vs Capitalizzazione di mercato", ...r.mktCap.map(fmtM), NA(), NA(), NA(), "", ""], cls: "row-sub" },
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
        <div class="card"><h3>Free Cash Flow</h3>${barChart(Y.map(String), [{ name: "FCF", data: r.fcf, color: "#2c5f4f" }], { estFrom: 3 })}</div>
        <div class="card"><h3>Margini</h3>${lineChart(Y.map(String), [
          { name: "Ebitda margin", data: r.ebitdaMargin, color: "#8a5d16" },
          { name: "Ebit margin", data: r.ebitMargin, color: "#2c5f4f" },
          { name: "Net margin", data: r.niMargin, color: "#2c5f4f" },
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
      `<th${j === m.colIdx ? ' style="color:#2c5f4f"' : ""}>${c}</th>`).join("")}</tr></thead>`;
    const body = `<tbody>${m.matrix.map((row, i) =>
      `<tr><th${i === m.rowIdx ? ' style="color:#2c5f4f"' : ""}>${row.label}${row.min > -Infinity ? ` (da ${row.min},0${row.min === 6 ? " in su" : ` a ${row.min}.9`.replace(".", ",")})` : " (da 1,9 in giù)"}</th>${row.cells.map((cell, j) =>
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
        x.m5 ? fmtX(x.m5) : NA(), isFinite(x.tp5) ? fmtPrice(x.tp5, cur) : NA(), signP(x.up5),
        x.m3 ? fmtX(x.m3) : NA(), isFinite(x.tp3) ? fmtPrice(x.tp3, cur) : NA(), signP(x.up3)],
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
  // Scenari: a differenza delle griglie di sensitività (un parametro alla
  // volta), qui WACC, crescita perpetua e multiplo di uscita si muovono
  // insieme e in modo coerente. Serve a leggere il DCF come un INTERVALLO:
  // un fair value puntuale a tre decimali dà una precisione che il metodo
  // non ha.
  function scenarioCard(D, cur) {
    if (!Engine.dcfScenarios) return "";
    const sc = Engine.dcfScenarios(D);
    if (!sc.length || !sc.every(s => isFinite(s.fair))) return "";
    const P = D.company.price;
    const lo = Math.min(...sc.map(s => s.fair)), hi = Math.max(...sc.map(s => s.fair));
    // posizione del prezzo corrente dentro l'intervallo bear-bull (0-100%)
    const pos = Math.max(0, Math.min(100, ((P - lo) / ((hi - lo) || 1)) * 100));
    const inRange = P >= lo && P <= hi;
    const TONE = { bear: "sc-bear", base: "sc-base", bull: "sc-bull" };
    const cards = sc.map(s => `
      <div class="tp-card ${TONE[s.key]}">
        <div class="t">${s.label}</div>
        <div class="p">${fmtPrice(s.fair, cur)}</div>
        <div class="d ${cls(s.upside)}">${signP(s.upside)}</div>
        <div class="sc-assum">WACC ${fmtP(s.wacc)} · g ${fmtP(s.g, 2)} · exit ${fmtX(s.exitM, 1)}</div>
      </div>`).join("");
    return `
      <div class="card">
        <h3>Scenarios — bear / base / bull</h3>
        <div class="card-sub">The three parameters that matter move together and coherently (WACC ±150bp, perpetual growth ∓50bp, exit multiple ∓2x): a DCF is a range, not a single number</div>
        <div class="tp-cards">${cards}</div>
        <div class="sc-range">
          <div class="sc-bar"><span class="sc-mark" style="left:${pos}%"></span></div>
          <div class="sc-ends">
            <span>${fmtPrice(lo, cur)} <i>bear</i></span>
            <span class="sc-now">current price ${fmtPrice(P, cur)}${inRange ? "" : " — outside the range"}</span>
            <span><i>bull</i> ${fmtPrice(hi, cur)}</span>
          </div>
        </div>
      </div>`;
  }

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
      { cells: ["var. % a/a", ...d.rev.map((v, i) => i === 0 ? NA() : fmtP(v / d.rev[i - 1] - 1))], cls: "row-sub" },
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
        // interpolazione fra cursore (#b3352b) e curva tracciata (#2c5f4f),
        // tenuta bassa perché la cella resta leggibile in inchiostro
        const t = (v - mn) / ((mx - mn) || 1);
        const r = Math.round(179 + t * (44 - 179));
        const g = Math.round(53 + t * (95 - 53));
        const b = Math.round(43 + t * (79 - 43));
        return `rgba(${r}, ${g}, ${b}, ${(0.10 + t * 0.16).toFixed(3)})`;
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
        ${barChart(yl, [{ name: "FCFF (stima analitica)", data: d.fcff, color: "#2c5f4f" }], { estFrom: 3, estLabel: "ipotesi di modello (anni 4-10)", aria: "FCFF by year" })}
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
      ${scenarioCard(D, cur)}
      <div class="grid-2">
        <div class="card"><h3>Sensitivity — WACC × g (Gordon)</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e crescita perpetua (colonne)</div>${heat(d.sensGordon, d.gRange, v => fmtP(v, 2), "WACC \\ g")}</div>
        <div class="card"><h3>Sensitivity — WACC × multiplo di uscita</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e EV/Ebitda di uscita (colonne)</div>${heat(d.sensExit, d.mRange, v => fmtX(v, 0), "WACC \\ EV/Ebitda")}</div>
      </div>`;
  }

  // ============================================================
  // Esposto al boot loader: chiamato dopo il caricamento di data/companies.json
  window.TQ_init = () => {
    saveWatch(); renderBoard();
    // il numero nella fascia del hero è quello vero dei dati caricati
    const stat = $("#statCompanies");
    if (stat) stat.textContent = Object.keys(COMPANIES).length.toLocaleString(LOC());
    renderMasterScale();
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
