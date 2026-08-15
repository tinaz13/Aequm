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
  // dec: gli importi in euro di una posizione non hanno bisogno dei centesimi,
  // il prezzo di un titolo sì
  const fmtPrice = (v, cur, dec = 2) => !isFinite(v) ? NA() : (CUR_SYM[cur] || cur || "$") + " " + fmtN(v, dec);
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

  const computeList = () => _listCache || (_listCache = getTickers().map(t => {
    const R = Engine.computeAll(COMPANIES[t], getOv(t));
    const f = COMPANIES[t].fin;
    // CAGR atteso dei ricavi: è la stessa misura con cui il motore dichiara
    // "growth stock" nel test di rilevanza dei multipli storici
    const g = Math.pow(f.revenues[5] / f.revenues[3], 1 / 2) - 1;
    return { t, c: COMPANIES[t], s: R.synth, bp: R.bp.media, g };
  }));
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
    // Screening delle growth stock (slide 65 del profilo finanziario): queste
    // società hanno quasi sempre un profilo finanziario debole perché sono in
    // perdita, e questo abbassa il rating senza che l'investimento sia da
    // scartare. Il metodo dice dove guardare: fra le società a forte crescita,
    // quelle con un profilo di BUSINESS da "Stabile" in su, cioè 4,0 o oltre.
    if (allScope === "growth") list = list.filter(x => x.g > 0.25 && x.bp >= 4.0);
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
      : allScope === "growth"
      ? "Nessuna società a forte crescita con un profilo di business da «Stabile» in su."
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
    "Curva dei tassi (10Y − 3M)": "Differenza tra il rendimento del Treasury a 10 anni e quello a 3 mesi. Normalmente è positiva (prestare a lungo rende di più); quando diventa negativa (curva invertita) storicamente ha anticipato quasi tutte le recessioni USA di 6-18 mesi.",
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
    "Permessi edilizi": "Quante nuove costruzioni sono state autorizzate: l'edilizia è il settore più sensibile ai tassi, quindi reagisce per prima: è l'anticipatore classico.",
    "Sussidi disoccupazione": "Nuove richieste settimanali di sussidio: il termometro più rapido del mercato del lavoro. Se salgono per settimane, il lavoro si sta raffreddando.",
    "Fiducia consumatori": "Sondaggio dell'Università del Michigan: consumatori pessimisti oggi tendono a consumare meno domani.",
    "Produzione industriale": "L'output di fabbriche, miniere e utility: fotografa il ciclo mentre accade (coincidente).",
    "Rame": "Entra ovunque, in edilizia, reti ed elettronica: la sua domanda riflette l'economia mondiale, per questo lo chiamano \"Dr. Copper\".",
    "Inflazione attesa 10Y": "L'inflazione media che il mercato obbligazionario si aspetta per i prossimi 10 anni (breakeven dei TIPS). Se sale, il lavoro della Fed non è finito.",
    "Azioni · S&P 500": "L'indice azionario guida del mondo: sconta crescita degli utili e livello dei tassi.",
    "Tassi · Treasury 10Y": "Il prezzo del denaro a lungo termine: quando sale comprime i multipli azionari e frena l'edilizia.",
    "Valute · Dollaro (broad)": "Il dollaro pesato sugli scambi: quando è forte le condizioni si stringono per tutto il mondo (materie prime e debito emergente costano di più).",
    "Commodity · Petrolio WTI": "L'energia è il collegamento più diretto tra geopolitica e inflazione.",
  };
  // playbook per regime (regolarità storiche di massima, non consigli)
  const REGIME_NOTES = {
    "Goldilocks": "Crescita senza pressioni sui prezzi: storicamente il regime migliore per le azioni, perché la banca centrale può stare ferma e i multipli respirano.",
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
    const sigVal = k => { const s = sig(k); return s ? parseFloat(String(s.value).replace(",", ".").replace(/[^0-9.\-]/g, "")) : null; };
    const indVal = lab => { const i = (M.indicators || []).find(x => x.label === lab); return i ? parseFloat(String(i.value).replace(",", ".").replace(/[^0-9.\-]/g, "")) : null; };

    // Il punteggio e la postura vivono in js/plan.js: li usa anche il Piano
    // operativo per allargare il margine di sicurezza e ridurre le posizioni.
    // Tenerne due copie voleva dire che un giorno la vista Macro e il Piano
    // avrebbero detto due cose diverse sullo stesso mercato.
    const ST = Plan.stance(M);
    const drivers = ST.drivers.map(d => ({ pts: d.pts, txt: T(d.it, d.en) }));
    const STANCE = ST.stance;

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
      <h3>${T("La lettura di oggi: comprare azioni ora?", "Today's read: buy equities now?")}</h3>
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
      for (let k = 0; k <= 3; k++) { const gv = min + span * k / 3, yy = Y(gv); grid += `<line x1="${pL}" y1="${yy}" x2="${W - pR}" y2="${yy}" stroke="rgba(255,255,255,0.06)"/><text x="${pL - 8}" y="${yy + 4}" text-anchor="end" fill="#86868b" font-size="11">${fmtN(gv, 1)}%</text>`; }
      const area = `<polygon points="${X(0)},${Y(min)} ${c.now.map((v, i) => `${X(i)},${Y(v)}`).join(" ")} ${X(c.now.length - 1)},${Y(min)}" fill="url(#curveGrad)"/>`;
      const line = (pts, color, dash) =>
        `<polyline points="${pts.map((v, i) => `${X(i)},${Y(v)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"${dash ? ' stroke-dasharray="5 4"' : ""}/>` +
        pts.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="3.4" fill="${color}"/>`).join("");
      const xlab = c.labels.map((l, i) => `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" fill="#a1a1a6" font-size="12" font-weight="600">${l}</text>`).join("");
      const defs = `<defs><linearGradient id="curveGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a84ff" stop-opacity="0.26"/><stop offset="1" stop-color="#0a84ff" stop-opacity="0"/></linearGradient></defs>`;
      const vClass = c.verdict === "in irripidimento" ? "pos" : (c.verdict === "in appiattimento" ? "neg" : "muted");
      const chgCell = (n, p) => { const d = (n != null && p != null) ? n - p : null; return d == null ? "" : `<span class="${d >= 0 ? "pos" : "neg"}">${d >= 0 ? "+" : ""}${fmtN(d, 2)}</span>`; };
      const rows = c.labels.map((l, i) =>
        `<tr><td>${l}</td><td><b>${c.now[i] != null ? fmtN(c.now[i], 2) + "%" : "n/a"}</b></td><td>${c.prev[i] != null ? fmtN(c.prev[i], 2) + "%" : "n/a"}</td><td>${chgCell(c.now[i], c.prev[i])}</td></tr>`).join("");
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
    const recap = macroPlaybook(M);
    box.innerHTML = `
      <div class="card macro-hero"><div class="mh-glow" aria-hidden="true"></div>
        <h3>Fase del ciclo economico (USA)${info("_fase")}</h3>
        <div class="card-sub">${M.why || ""}. Classificazione euristica dai segnali qui sotto, non una previsione.</div>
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
    : "n/a";

  // curva di equity: si assottiglia a ~44 punti e si etichettano solo 6 date,
  // altrimenti con un anno di istantanee l'asse x diventa illeggibile
  function curveChart(pts) {
    if (!pts || pts.length < 3) return "";
    const step = Math.max(1, Math.ceil(pts.length / 44));
    const s = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const every = Math.max(1, Math.round(s.length / 6));
    const labels = s.map((p, i) => (i % every === 0 || i === s.length - 1) ? fmtDay(p.d).replace(/ \d{4}$/, "") : "");
    return lineChart(labels, [
      { name: "Model, rating 8 and above", data: s.map(p => p.model - 1), color: "#0a84ff" },
      { name: "Universe, equal weight", data: s.map(p => p.bench - 1), color: "#8e8e93" },
    ], { pct: true, aria: "Cumulative return of the model portfolio versus the equal weight universe" });
  }

  function renderTrack() {
    const box = $("#trackBody");
    if (!box) return;
    const T = window.Track;
    const A = T && window.TQ_TRACK ? T.analyse(window.TQ_TRACK) : null;
    const spanEl = $("#trackSpan");

    if (!A || !A.snapshots) {
      if (spanEl) spanEl.textContent = "";
      box.innerHTML = `<div class="empty-note">No history recorded yet.<br>Run <code>node build/track.js</code>. It stores one snapshot per day and the measurements below start from there.</div>`;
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
        <div class="card-sub">Every day the model's own verdict is recorded for all ${A.universe} companies: price, rating and target price. Comparing a snapshot with later ones measures, after the fact, how much the analysis was worth. Recording started on ${fmtDay(A.first)}; there is no backfill.</div>
        <div class="tr-unlocks">${unlockRow}</div>
      </div>`;

    // curva dal primo giorno: è l'unica misura che non ha bisogno di un
    // orizzonte chiuso, quindi si può mostrare subito — purché sia detto
    // chiaramente che non è ancora significativa
    const last = A.curve[A.curve.length - 1];
    const liveCurve = A.curve.length > 2 ? `
      <div class="card">
        <div class="tr-head"><h3>Since inception</h3><span class="tr-badge">not yet significant</span></div>
        <div class="card-sub">Equal weight portfolio of every company rated 8 or above, rebalanced at each snapshot, against the equal weight universe, over ${A.spanDays} day${A.spanDays === 1 ? "" : "s"} of history</div>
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
          <p class="tr-note">A track record could be manufactured instantly by re-running today's model on past prices, and it would be worthless: today's financials and estimates were not knowable back then, so the result would be look-ahead bias, not skill. What follows is measured forward only.</p>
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
        <div class="kpi"><div class="kpi-label">Directional hit rate</div><div class="kpi-value">${fmtP(h.hit.p)}</div><div class="kpi-sub">95% CI ${fmtP(h.hit.lo)} to ${fmtP(h.hit.hi)}</div></div>
        <div class="kpi"><div class="kpi-label">Top − bottom quintile</div><div class="kpi-value ${cls(h.spread.mean)}">${signP(h.spread.mean)}</div><div class="kpi-sub">by upside, excess return</div></div>
        <div class="kpi"><div class="kpi-label">Observations</div><div class="kpi-value">${fmtN(h.n, 0)}</div><div class="kpi-sub">over ${fmtN(h.nDates, 0)} overlapping dates</div></div>
      </div>`;

    // ---- extra-rendimento per fascia di rating ----
    const bTbl = tbl(["Rating band", "Observations", "Avg. excess return", "Share positive"],
      h.buckets.map(b => ({
        cells: [
          b.label,
          b.n ? fmtN(b.n, 0) : "n/a",
          b.n ? `<span class="${cls(b.excess)}">${signP(b.excess)}</span>` : "n/a",
          b.n ? fmtP(b.hit) : "n/a",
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
        <div class="card-sub">Measured at ${h.label.toLowerCase()}, against the equal weight average of the same universe, so market direction is stripped out and only selection is judged.</div>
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
        <li><b>Benchmark.</b> Every return is compared with the equal weight average of the same universe on the same dates. A stock up 21% while the universe is up 20% counts as +1, not +21: this isolates selection from market direction.</li>
        <li><b>Overlapping windows.</b> Each day is a possible starting point, so observations are not independent. Significance uses the number of independent windows (days of history ÷ horizon), not the number of observations. Without this correction every t-statistic would look far stronger than it is.</li>
        <li><b>Information coefficient.</b> Spearman rank correlation between the rating and the subsequent excess return, computed across companies on each date and then averaged. In equity research an IC of 0.03 to 0.05 is already considered a useful signal.</li>
        <li><b>Hit rate.</b> Share of cases where the sign of the published upside matched the sign of the realised excess return, with a Wilson 95% interval, which stays honest when observations are few.</li>
        <li><b>Ratings are the automatic ones.</b> Manual analyst overrides never enter the history, otherwise the record would not be reproducible.</li>
        <li><b>Returns are in local currency</b>, excluding FX, and exclude dividends: they measure the price call, not total return.</li>
        <li><b>No backfill.</b> History starts at the first snapshot. Recomputing past ratings from today's financials would be look-ahead bias, not a track record.</li>
      </ul>
    </div>`;
  }

  // ============================================================
  // PIANO OPERATIVO — vista autonoma
  // Sta per conto suo, fuori dall'analisi fondamentale della
  // società: là si stabilisce QUANTO vale un'azienda, qui che cosa
  // se ne fa. Due mestieri diversi, due schermate diverse.
  //
  // Il portafoglio è AUTOMATICO: lo esegue build/portfolio.js una
  // volta al giorno e questa vista lo mostra soltanto. Non c'è
  // niente da premere — i parametri qui sotto cambiano solo la
  // lista dei candidati che guardi tu, non ciò che il job esegue
  // (quelli stanno in build/portfolio.config.json).
  // ============================================================
  const PREFS_KEY = "tq_planprefs";
  let PREFS = Object.assign({}, (window.Plan || {}).DEFAULTS || {});
  try { Object.assign(PREFS, JSON.parse(localStorage.getItem(PREFS_KEY) || "{}")); } catch (e) { /* file:// */ }
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(PREFS)); } catch (e) { /* */ } };

  let planTicker = null;              // titolo aperto in dettaglio (null = elenco)
  let planRange = "1y";               // intervallo del grafico

  const PORT = () => window.TQ_PORTFOLIO || null;

  // Posizione del portafoglio automatico, arricchita coi prezzi di oggi.
  function portPosition(t) {
    const S = PORT();
    const p = S && S.positions ? S.positions[t] : null;
    if (!p || !(p.shares > 0)) return null;
    const c = COMPANIES[t];
    const px = c ? c.price : NaN;
    const fx = c && isFinite(c.eurRate) && c.eurRate > 0 ? c.eurRate : 1;
    const value = isFinite(px) ? p.shares * px * fx : NaN;
    return {
      ticker: t, shares: p.shares, costEur: p.costEur, plan: p.plan,
      trimmed: !!p.trimmed, opened: p.opened, tranches: p.tranches || [],
      avg: p.costEur / (p.shares * fx),          // carico medio in valuta del titolo
      value, pnl: value - p.costEur, pnlPct: value / p.costEur - 1, fx,
    };
  }

  let _stance = null, _horizon = null;
  function planContext() {
    if (!window.Plan) return null;
    if (!_stance) _stance = Plan.stance(window.TQ_MACRO);
    if (!_horizon) {
      const A = window.Track && window.TQ_TRACK ? Track.analyse(window.TQ_TRACK) : null;
      _horizon = Plan.horizon(A, PREFS);
    }
    return { stance: _stance, horizon: _horizon };
  }

  function planFor(t, D) {
    if (!window.Plan) return null;
    const c = COMPANIES[t];
    if (!c) return null;
    const ctx = planContext();
    D = D || Engine.computeAll(c, getOv(t));
    const P = window.TQ_PRICES;
    const s = Plan.series(P, t);
    const bench = Plan.benchSeries(P, c._cc === "US" ? "US" : "EU");
    return Plan.build({
      D, key: t, scenarios: Engine.dcfScenarios(D), tech: s ? Plan.tech(s, bench) : null,
      stance: ctx.stance, horizon: ctx.horizon, prefs: PREFS,
    });
  }

  // Che cosa farà il job stanotte con una posizione aperta: stessa funzione
  // che esegue davvero (js/plan.js), così la schermata non può raccontare
  // qualcosa di diverso da ciò che succederà.
  function heldAction(t, live) {
    const pos = portPosition(t);
    if (!pos || !window.Plan) return null;
    const c = COMPANIES[t];
    return Plan.positionAction({
      pos, live, price: c.price, prefs: PREFS, horizon: planContext().horizon,
      today: new Date().toISOString().slice(0, 10), costPerShare: pos.avg,
    });
  }

  const L = o => (o ? (window.TQ_LANG === "it" ? o.it : o.en) : "");
  // prefisso ps- obbligatorio: `info`, `warn` e `muted` esistono già nel progetto
  // (il badge tondo "?" della Macro imponeva width:16px alle pillole)
  const TONE = { green: "ps-pos", red: "ps-neg", orange: "ps-warn", blue: "ps-info", grey: "ps-muted" };
  const ACT_TONE = { exit: "ps-neg", trim: "ps-pos", add: "ps-info", hold: "ps-muted" };
  const ACT_LABEL = { exit: "Will exit", trim: "Will trim", add: "Will add", hold: "Holding" };

  // ============================================================
  // GRAFICO A CANDELE
  // Giornaliero fino a un anno, settimanale sui tre anni (le barre
  // settimanali non hanno apertura né volume: sopra l'anno il
  // grafico diventa una linea, e lo dichiara).
  // ============================================================
  function planBars(t, range) {
    const P = window.TQ_PRICES;
    if (!P) return null;
    const cal = i => (P.cals || [])[i] || [];
    if (range === "3y") {
      const w = (P.prices || {})[t];
      if (!w) return null;
      const d = cal(w.ci);
      return {
        ohlc: false, vol: false, label: "3 years · weekly",
        bars: w.c.map((c, i) => ({ d: d[i], c, h: w.h[i], l: w.l[i] })),
      };
    }
    const dl = (P.daily || {})[t];
    if (!dl) return null;
    const d = cal(dl.ci);
    const all = dl.c.map((c, i) => ({ d: d[i], o: dl.o[i], h: dl.h[i], l: dl.l[i], c, v: dl.v[i] }));
    const n = range === "6m" ? 126 : all.length;
    return { ohlc: true, vol: true, label: (range === "6m" ? "6 months" : "1 year") + " · daily",
             bars: all.slice(Math.max(0, all.length - n)) };
  }

  function candleChart(p, data) {
    if (!data || data.bars.length < 5) return `<div class="empty-note">No price history for this range.</div>`;
    const b = data.bars, n = b.length;
    const W = 1000, H = 400;
    // il margine destro ospita l'asse dei prezzi E le etichette dei livelli
    // ("Stop 130.05"): con 62 l'ultima cifra restava tagliata fuori
    const PADR = 78, PADL = 4, PADT = 10;
    const VOL_H = data.vol ? 58 : 0;
    const AXIS_H = 20;
    const PH = H - PADT - VOL_H - AXIS_H - (data.vol ? 10 : 0);      // altezza del pannello prezzi

    // Scala: comprende i livelli che stanno vicini al prezzo, ma non i target
    // lontanissimi (schiaccerebbero il grafico); quelli finiscono al bordo.
    let lo = Math.min(...b.map(x => x.l)), hi = Math.max(...b.map(x => x.h));
    const near = v => isFinite(v) && v > lo * 0.55 && v < hi * 1.8;
    const marks = [p && p.stop && p.stop.price, p && p.zone && p.zone.low, p && p.zone && p.zone.high]
      .filter(near);
    if (marks.length) { lo = Math.min(lo, ...marks); hi = Math.max(hi, ...marks); }
    const sc = niceScale(lo - (hi - lo) * 0.04, hi + (hi - lo) * 0.04, 5);
    const y = v => PADT + (1 - (v - sc.min) / (sc.max - sc.min)) * PH;
    const plotW = W - PADL - PADR;
    const x = i => PADL + (i + 0.5) * (plotW / n);
    const cw = Math.max(1.2, Math.min(11, (plotW / n) * 0.68));

    // ---- livelli ----
    const bandR = (a, c, cls) => {
      const y1 = Math.max(PADT, y(Math.max(a, c))), y2 = Math.min(PADT + PH, y(Math.min(a, c)));
      if (y2 <= y1) return "";
      return `<rect class="${cls}" x="${PADL}" y="${y1.toFixed(1)}" width="${plotW.toFixed(1)}" height="${(y2 - y1).toFixed(1)}"/>`;
    };
    const lvl = (v, cls, label) => {
      if (!isFinite(v)) return "";
      const off = v > sc.max ? 1 : v < sc.min ? -1 : 0;
      const yy = off === 1 ? PADT + 4 : off === -1 ? PADT + PH - 4 : y(v);
      // Un livello dentro la scala si etichetta a destra, sull'asse dei prezzi.
      // Uno fuori scala NO: là c'è già l'ultimo valore dell'asse e le due
      // scritte finirebbero una sopra l'altra. Va a sinistra, dove è libero.
      const lx = off ? PADL + 6 : W - PADR + 5;
      return `<line class="pc-lvl ${cls}${off ? " off" : ""}" x1="${PADL}" y1="${yy.toFixed(1)}" x2="${(W - PADR).toFixed(1)}" y2="${yy.toFixed(1)}"/>
        <text class="pc-lab ${cls}" x="${lx.toFixed(1)}" y="${(yy + 3.5).toFixed(1)}">${label}${off === 1 ? " ↑" : off === -1 ? " ↓" : ""}</text>`;
    };

    // ---- griglia e asse dei prezzi ----
    let grid = "";
    for (let v = sc.min; v <= sc.max + 1e-9; v += sc.step) {
      const yy = y(v);
      if (yy < PADT - 1 || yy > PADT + PH + 1) continue;
      grid += `<line class="pc-grid" x1="${PADL}" y1="${yy.toFixed(1)}" x2="${(W - PADR).toFixed(1)}" y2="${yy.toFixed(1)}"/>
        <text class="pc-ax" x="${(W - PADR + 5).toFixed(1)}" y="${(yy + 3.5).toFixed(1)}">${fmtN(v, sc.step < 1 ? 2 : 0)}</text>`;
    }

    // ---- asse delle date: una tacca a ogni cambio di mese (o di anno sui 3 anni) ----
    let xax = "";
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const step = n > 200 ? 2 : 1;                        // su un anno si etichetta un mese sì e uno no
    let shown = 0;
    for (let i = 1; i < n; i++) {
      const cur = b[i].d.slice(0, 7), prev = b[i - 1].d.slice(0, 7);
      if (cur === prev) continue;
      shown++;
      if (shown % step) continue;
      const m = +cur.slice(5, 7), yr = cur.slice(0, 4);
      xax += `<line class="pc-grid" x1="${x(i).toFixed(1)}" y1="${PADT}" x2="${x(i).toFixed(1)}" y2="${(PADT + PH).toFixed(1)}"/>
        <text class="pc-ax" x="${x(i).toFixed(1)}" y="${(H - 6).toFixed(1)}" text-anchor="middle">${m === 1 ? yr : MON[m - 1]}</text>`;
    }

    // ---- candele (o linea sulle settimanali) ----
    let body = "";
    if (data.ohlc) {
      for (let i = 0; i < n; i++) {
        const k = b[i], up = k.c >= k.o;
        const yo = y(k.o), yc = y(k.c);
        const top = Math.min(yo, yc), h = Math.max(1, Math.abs(yc - yo));
        body += `<line class="pc-wick ${up ? "up" : "dn"}" x1="${x(i).toFixed(1)}" y1="${y(k.h).toFixed(1)}" x2="${x(i).toFixed(1)}" y2="${y(k.l).toFixed(1)}"/>` +
          `<rect class="pc-body ${up ? "up" : "dn"}" x="${(x(i) - cw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${cw.toFixed(1)}" height="${h.toFixed(1)}"/>`;
      }
    } else {
      body = `<polyline class="pc-px" points="${b.map((k, i) => `${x(i).toFixed(1)},${y(k.c).toFixed(1)}`).join(" ")}"/>`;
    }

    // ---- volumi ----
    let vol = "";
    if (data.vol) {
      const vmax = Math.max(...b.map(k => k.v || 0)) || 1;
      const vTop = PADT + PH + 10, vh = VOL_H;
      for (let i = 0; i < n; i++) {
        const k = b[i], hgt = ((k.v || 0) / vmax) * vh;
        vol += `<rect class="pc-vol ${k.c >= k.o ? "up" : "dn"}" x="${(x(i) - cw / 2).toFixed(1)}" y="${(vTop + vh - hgt).toFixed(1)}" width="${cw.toFixed(1)}" height="${Math.max(0.6, hgt).toFixed(1)}"/>`;
      }
      vol += `<text class="pc-ax" x="${(W - PADR + 5).toFixed(1)}" y="${(vTop + 10).toFixed(1)}">vol</text>`;
    }

    // ---- operazioni eseguite dal portafoglio automatico ----
    let marksTrades = "";
    const S = PORT();
    if (S && Array.isArray(S.trades)) {
      const byDate = {};
      b.forEach((k, i) => { byDate[k.d] = i; });
      for (const tr of S.trades.filter(t => t.t === p.key)) {
        // Se il giorno esatto non è una seduta presente ci si aggancia alla prima
        // successiva; se l'operazione è più recente dell'ultima barra scaricata
        // (il job gira dopo la chiusura, lo storico si ferma al giorno prima)
        // si mette sull'ultima: nasconderla sarebbe peggio che approssimarla.
        let i = byDate[tr.d];
        if (i == null) { const j = b.findIndex(k => k.d >= tr.d); i = j < 0 ? n - 1 : j; }
        const yy = y(tr.px);
        if (yy < PADT || yy > PADT + PH) continue;
        marksTrades += `<path class="pc-trade ${tr.side}" d="${tr.side === "buy"
          ? `M${x(i).toFixed(1)},${(yy + 9).toFixed(1)} l-5,7 l10,0 z`
          : `M${x(i).toFixed(1)},${(yy - 9).toFixed(1)} l-5,-7 l10,0 z`}"><title>${tr.side === "buy" ? "Bought" : "Sold"} ${fmtN(tr.sh, 2)} @ ${fmtN(tr.px, 2)} · ${tr.d}</title></path>`;
      }
    }

    const zone = p && p.zone ? bandR(p.zone.low, p.zone.high, "pc-zone") : "";
    return `<div class="candle-wrap" data-chart="${p.key}">
      <svg class="candles" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Price chart with the plan levels">
        ${grid}${xax}${zone}${body}${vol}
        ${p && p.stop ? lvl(p.stop.price, "stop", "Stop " + fmtN(p.stop.price, 2)) : ""}
        ${p && p.targets ? lvl(p.targets.t1.price, "t1", "T1 " + fmtN(p.targets.t1.price, 2)) : ""}
        ${marksTrades}
        <line class="pc-cross" x1="0" y1="${PADT}" x2="0" y2="${(PADT + PH).toFixed(1)}" style="display:none"/>
      </svg>
      <div class="pc-read"><span class="pcr-d"></span><span class="pcr-v"></span></div>
    </div>`;
  }

  // dati per il crosshair, tenuti fuori dal DOM
  let _chartBars = null;

  // ---------- curva del portafoglio ----------
  function equityChart(S) {
    const e = S.equity || [];
    if (e.length < 2) {
      return `<div class="empty-note">The curve starts once there are at least two days. First run: ${S.startedAt}.</div>`;
    }
    const W = 900, H = 220, PADT = 10, PADB = 18, PADR = 54;
    const nav = e.map(p => (p.nav / S.capital0) * 100);
    const ben = e.map(p => p.bench);
    const all = nav.concat(ben);
    const sc = niceScale(Math.min(...all), Math.max(...all), 4);
    const y = v => PADT + (1 - (v - sc.min) / (sc.max - sc.min)) * (H - PADT - PADB);
    const x = i => (i / (e.length - 1)) * (W - PADR);
    const line = a => a.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    let grid = "";
    for (let v = sc.min; v <= sc.max + 1e-9; v += sc.step) {
      grid += `<line class="pc-grid" x1="0" y1="${y(v).toFixed(1)}" x2="${(W - PADR).toFixed(1)}" y2="${y(v).toFixed(1)}"/>
        <text class="pc-ax" x="${(W - PADR + 5).toFixed(1)}" y="${(y(v) + 3.5).toFixed(1)}">${fmtN(v, 0)}</text>`;
    }
    return `<svg class="eqchart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Portfolio value versus the universe">
        ${grid}
        <polyline class="eq-bench" points="${line(ben)}"/>
        <polyline class="eq-nav" points="${line(nav)}"/>
      </svg>
      <div class="pc-legend"><span class="pcl pcl-nav">automatic portfolio</span><span class="pcl pcl-bench">same universe, equal weight</span>
        <span class="pc-span">${e[0].d} → ${e[e.length - 1].d} · base 100</span></div>`;
  }

  // ============================================================
  // RENDERING — densità da terminale
  // Pannelli con intestazione, niente card arrotondate, numeri a
  // spaziatura fissa incolonnati, righe alte la metà. Lo scopo è
  // una cosa sola: far stare sotto gli occhi tutto il quadro
  // operativo insieme, invece di doverlo scorrere. Lo stile è
  // limitato a questa vista dalla classe `term` su #plan.
  // ============================================================
  const panel = (title, tools, body, note, flush) => `<section class="panel">
      <div class="panel-h"><h3>${title}</h3>${tools ? `<div class="panel-tools">${tools}</div>` : ""}</div>
      ${note ? `<p class="panel-note">${note}</p>` : ""}
      <div class="panel-b${flush ? " flush" : ""}">${body}</div>
    </section>`;

  // Sigle: in una tabella densa una parola lunga costringe a incolonnare
  // peggio tutto il resto. Il testo per esteso resta nel tooltip e nel
  // dettaglio del titolo, dove c'è spazio per leggerlo.
  const STAT_CODE = { buy: "BUY", add: "ADD", trim: "TRIM", exit: "EXIT", hold: "HOLD",
                      confirm: "CONF", wait: "WAIT", no: "OUT", na: "N/A" };
  const ACT_CODE = { exit: "EXIT", trim: "TRIM", add: "ADD", hold: "HOLD" };

  const tag = (code, tone, title) =>
    `<span class="pstat ${tone}"${title ? ` title="${String(title).replace(/"/g, "&quot;")}"` : ""}>${code}</span>`;
  const statTag = p => tag(STAT_CODE[p.status.key] || "—", TONE[p.status.tone], L(p.status));
  const actTag = a => tag(ACT_CODE[a.act], ACT_TONE[a.act], L(a));

  // numeri: niente simbolo di valuta dentro le celle, sta nell'intestazione
  const n2 = v => (isFinite(v) ? fmtN(v, Math.abs(v) >= 1000 ? 0 : 2) : "—");
  const nP = v => (isFinite(v) ? (v >= 0 ? "+" : "") + fmtN(v * 100, 1) : "—");

  // ============================================================
  // DETTAGLIO DI UN TITOLO
  // ============================================================
  function planDetail(t) {
    const c = COMPANIES[t];
    const p = planFor(t);
    const pos = portPosition(t);
    const act = pos ? heldAction(t, p) : null;
    const data = planBars(t, planRange);
    _chartBars = data ? data.bars : null;

    const bar = `<div class="term-bar">
      <span class="tb-brand">AEQUM · PLAN</span>
      <span class="tb-item"><b>${c.ticker}</b></span>
      <span class="tb-item tb-name">${c.name}</span>
      <span class="tb-item">${c.exchange} · ${c.currency}</span>
      <span class="tb-item tb-right"><button class="tb-btn" id="planBack">◄ BACK</button></span>
    </div>`;

    const strip = `<div class="term-strip">
      <div><span>Last</span><b>${n2(c.price)}</b><i>${c.currency}</i></div>
      <div><span>Rating</span><b>${fmtN(p.rating, 1)}</b><i>${pos ? "held since " + pos.opened : p.status.key === "na" ? "—" : L(p.status)}</i></div>
      <div><span>Fair value</span><b>${n2(p.fair)}</b><i class="${cls(p.upside)}">${nP(p.upside)}%</i></div>
      ${pos
        ? `<div><span>Stop</span><b class="neg">${n2(pos.plan.stop)}</b><i>frozen · ${nP(pos.plan.stop / c.price - 1)}% from last</i></div>
           <div><span>Target</span><b class="pos">${n2(pos.plan.t1)}</b><i>frozen · R/R ${fmtN(pos.plan.rr, 1)}×</i></div>`
        : p.zone ? `<div><span>Buy zone</span><b>${n2(p.zone.low)} – ${n2(p.zone.high)}</b><i>MoS ${fmtN(p.mos * 100, 0)}%</i></div>
      <div><span>Stop</span><b class="neg">${n2(p.stop.price)}</b><i>${nP(p.stop.fromPrice)}% from last</i></div>
      <div><span>Target</span><b class="pos">${n2(p.targets.t1.price)}</b><i>R/R ${fmtN(p.rr, 1)}×</i></div>` : ""}
      ${pos ? `<div><span>Position</span><b class="${cls(pos.pnl)}">${nP(pos.pnlPct)}%</b><i>${fmtN(pos.shares, 1)} @ ${n2(pos.avg)}</i></div>` : ""}
    </div>`;

    const verdict = pos
      ? panel("Next action", actTag(act),
          `<p class="term-p">${L(act)}</p>
           <p class="term-fine">Decided by tonight's run on the levels frozen when the position was opened on ${pos.opened} — not on today's recomputed ones.</p>`)
      : panel("Verdict", statTag(p),
          `<p class="term-p">${L({ it: p.status.detailIt, en: p.status.detailEn })}</p>
           ${p.blocks && p.blocks.length ? `<ul class="term-ul neg">${p.blocks.map(b => `<li>${L(b)}</li>`).join("")}</ul>` : ""}`);

    const ranges = ["6m", "1y", "3y"].map(r =>
      `<button class="tb-btn ${r === planRange ? "on" : ""}" data-range="${r}">${r.toUpperCase()}</button>`).join("");

    // il grafico disegna i livelli su cui si agisce davvero
    const drawn = pos
      ? Object.assign({}, p, { zone: pos.plan.zone, stop: { price: pos.plan.stop },
                               targets: { t1: { price: pos.plan.t1 }, t2: { price: pos.plan.t2 } } })
      : p;
    const chart = panel("Price", `<span id="planRange">${ranges}</span>`,
      candleChart(drawn, data) + `<div class="pc-legend">
        <span class="pcl pcl-zone">buy zone</span><span class="pcl pcl-t1">target</span>
        <span class="pcl pcl-stop">invalidation</span>
        ${PORT() && (PORT().trades || []).some(x => x.t === t) ? `<span class="pcl pcl-trade">executed</span>` : ""}
        <span class="pc-span">${data ? data.label : ""}${data && !data.ohlc ? " · weekly bars have no open or volume, so this range is a line" : ""}</span>
      </div>`, null, true);

    const kv = rows => `<table class="kv">${rows.map(r =>
      `<tr><th>${r[0]}</th><td class="${r[3] || ""}">${r[1]}</td><td class="kv-note">${r[2] || ""}</td></tr>`).join("")}</table>`;

    // Su una posizione APERTA i livelli da mostrare sono quelli CONGELATI
    // all'ingresso: sono gli unici su cui il portafoglio agirà. Mostrare quelli
    // ricalcolati oggi metteva sulla stessa schermata due "tranche 2" diverse —
    // 22,32 nella tabella e 19,69 nella riga dell'azione — cioè un numero
    // sbagliato e un modo garantito per non fidarsi più di nessuno dei due.
    let levels = "", mos = "";
    if (pos) {
      const fp = pos.plan, done = pos.tranches.length;
      levels = panel("Frozen levels", `SET ${fp.d} · HORIZON ${fp.horizonMonths}M`,
        `<div class="kv-2">
          ${kv([
            ["Buy zone", `${n2(fp.zone.low)} – ${n2(fp.zone.high)}`, `fair value ${n2(fp.fair)} at entry`],
            ...fp.tranches.map((x, i) => [`Tranche ${x.n} · ${fmtN(x.weight * 100, 0)}%`, n2(x.price),
              i < done ? `filled ${pos.tranches[i].d} · ${fmtN(pos.tranches[i].sh, 1)} sh`
                       : `${fmtPrice(fp.size * x.weight, "EUR", 0)} pending`,
              i < done ? "on" : ""]),
            ["Average cost", n2(pos.avg), `${fmtN(pos.shares, 1)} shares · ${fmtPrice(pos.costEur, "EUR", 0)}`],
          ])}
          ${kv([
            ["Target 1", n2(fp.t1), pos.trimmed ? "reached · position trimmed" : `trim ${fmtN(p.prefs.trim1 * 100, 0)}% · ${nP(fp.t1 / pos.avg - 1)}% from cost`, "pos"],
            ["Target 2", n2(fp.t2), `${nP(fp.t2 / pos.avg - 1)}% from cost`, "pos"],
            ["Invalidation", n2(fp.stop), `${nP(fp.stop / pos.avg - 1)}% from cost`, "neg"],
            ["Reward / risk", fmtN(fp.rr, 1) + "×", "measured at entry"],
            ["Rating at entry", fmtN(fp.rating, 1), `now ${fmtN(p.rating, 1)} · exit below ${fmtN(p.prefs.exitRating, 1)}`],
          ])}
        </div>`,
        "These are the numbers tonight's run acts on. They were set when the position was opened and no longer move — only the fundamental invalidations are recomputed daily.");
    } else if (p.zone) {
      levels = panel("Levels", `HORIZON ${p.horizon.months}M`,
        `<div class="kv-2">
          ${kv([
            ["Buy zone", `${n2(p.zone.low)} – ${n2(p.zone.high)}`, `fair value ${n2(p.fair)} less ${fmtN(p.mos * 100, 0)}% margin of safety`],
            ...p.tranches.map(x => [`Tranche ${x.n} · ${fmtN(x.weight * 100, 0)}%`, n2(x.price),
              `${fmtPrice(p.size.byTranche[x.n - 1].value, "EUR", 0)} · ${fmtN(p.size.byTranche[x.n - 1].shares, 0)} sh`,
              p.price <= x.price ? "on" : ""]),
            ["Average cost", n2(p.entryRef), "what risk and reward are measured on"],
          ])}
          ${kv([
            ["Target 1", n2(p.targets.t1.price), `fair value · trim ${fmtN(p.targets.t1.trim * 100, 0)}% · ${nP(p.targets.t1.up)}%`, "pos"],
            ["Target 2", n2(p.targets.t2.price), `${L(p.targets.t2)} · ${nP(p.targets.t2.up)}%`, "pos"],
            ["Invalidation", n2(p.stop.price), `${nP(p.stop.dist)}% · ${L(p.stop)}`, "neg"],
            ["Reward / risk", fmtN(p.rr, 1) + "×", `${fmtN(p.rrFull, 1)}× full plan · min ${fmtN(p.prefs.minRR, 1)}×`],
            ["Size", fmtPrice(p.size.value, "EUR", 0), `${fmtN(p.size.weight * 100, 1)}% of capital · risking ${fmtPrice(p.size.riskBudget, "EUR", 0)}`],
          ])}
        </div>
        ${p.anchors && p.anchors.length ? `<ul class="term-ul">${p.anchors.map(a => `<li>${L(a)}</li>`).join("")}</ul>` : ""}`,
        "Computed with your screen parameters. The automatic portfolio uses its own, declared in build/portfolio.config.json.");
      mos = p.mosParts ? panel("Margin of safety", fmtN(p.mos * 100, 0) + "%",
        `<table class="kv">${p.mosParts.map(x =>
          `<tr><th>${L(x)}</th><td class="${x.v >= 0 ? "neg" : "pos"}">${x.v >= 0 ? "+" : ""}${fmtN(x.v * 100, 1)}%</td><td></td></tr>`).join("")}</table>`,
        "How far below fair value buying starts, and why exactly that far.") : "";
    }

    const inval = p.invalidation ? panel("What ends this position", null,
      `<ul class="term-ul">${p.invalidation.map(i => `<li>${L(i)}</li>`).join("")}</ul>`,
      "Declared in advance, so the decision to sell isn't taken while the price is moving.") : "";

    const trades = PORT() ? (PORT().trades || []).filter(x => x.t === t) : [];
    const log = trades.length ? panel("Executed", `${trades.length} FILL${trades.length > 1 ? "S" : ""}`,
      `<div class="pl-tabwrap"><table class="pl-table">
        <thead><tr><th>Date</th><th>Action</th><th class="r">Shares</th><th class="r">Price</th><th class="r">EUR</th><th class="r">Fee</th><th>Why</th></tr></thead>
        <tbody>${trades.map(x => `<tr>
          <td class="mono">${x.d}</td><td>${tag(x.tag.toUpperCase(), x.side === "buy" ? "ps-info" : "ps-neg")}</td>
          <td class="r">${fmtN(x.sh, 2)}</td><td class="r">${n2(x.px)}</td>
          <td class="r">${fmtN(x.eur, 0)}</td><td class="r">${fmtN(x.fee, 2)}</td>
          <td class="pl-why">${window.TQ_LANG === "it" ? x.whyIt : x.why}</td></tr>`).join("")}</tbody>
      </table></div>`,
      pos ? `Frozen levels — stop ${n2(pos.plan.stop)} · target 1 ${n2(pos.plan.t1)} · target 2 ${n2(pos.plan.t2)}, set on ${pos.plan.d} and no longer moving.` : null, true) : "";

    return bar + strip + verdict + chart + log + levels + mos + inval;
  }

  // ============================================================
  // ELENCO: portafoglio automatico + candidati
  // ============================================================
  function renderPlan() {
    const box = $("#planBody");
    if (!box) return;
    if (!window.Plan || !window.TQ_PRICES) {
      box.innerHTML = `<div class="empty-note">Price history missing: run <code>python3 build/prices.py</code>, then reload.</div>`;
      return;
    }
    if (planTicker) { box.innerHTML = planDetail(planTicker); return; }

    const S = PORT();
    const plans = getTickers().map(t => { try { return planFor(t); } catch (e) { return null; } }).filter(Boolean);
    const last = S && S.equity.length ? S.equity[S.equity.length - 1] : null;
    const stanceNow = planContext().stance;

    const bar = `<div class="term-bar">
      <span class="tb-brand">AEQUM · PLAN</span>
      <span class="tb-item">AUTO <b class="pos">${S ? "ON" : "OFF"}</b></span>
      <span class="tb-item">Last run <b>${last ? last.d : "—"}</b></span>
      <span class="tb-item">Universe <b>${plans.length}</b></span>
      <span class="tb-item">Macro <b class="${TONE[stanceNow.stance.color]}">${L(stanceNow.stance).toUpperCase()}</b></span>
      ${(() => {
        // Freschezza dei BILANCI. Yahoo li rifiuta a ondate e build.py, quando
        // fallisce, tiene il dato vecchio: senza questo contatore una società
        // ferma da settimane è indistinguibile da una scaricata stamattina, e
        // il modello valuta su numeri scaduti senza dirlo a nessuno.
        const oggi = Date.now(), tk = getTickers();
        let vecchie = 0, maxAge = 0;
        for (const t of tk) {
          const d = (COMPANIES[t] || {}).dataAt;
          if (!d) { vecchie++; continue; }
          const age = Math.round((oggi - Date.parse(d)) / 86400000);
          if (age > 3) { vecchie++; maxAge = Math.max(maxAge, age); }
        }
        return vecchie
          ? `<span class="tb-item">Financials <b class="warn" title="Yahoo refused these on the last runs; build.py keeps the previous filings rather than deleting them">${vecchie} stale${maxAge ? ` · up to ${maxAge}d` : ""}</b></span>`
          : `<span class="tb-item">Financials <b class="pos">all current</b></span>`;
      })()}
      <span class="tb-item tb-right">Close <b>${(COMPANIES[getTickers()[0]] || {}).priceAt || (window.TQ_PRICES.generatedAt || "").slice(0, 10) || "—"}</b></span>
    </div>`;

    if (!S) {
      box.innerHTML = bar + panel("The automatic portfolio hasn't started", null,
        `<p class="term-p">Run <code>node build/portfolio.js</code> once — from then on the daily job does it by itself. It applies the rules with no button and no confirmation.</p>`);
      return;
    }

    const ret = last.nav / S.capital0 - 1;
    const bret = (S.benchIndex || 100) / 100 - 1;
    const held = Object.keys(S.positions);
    const todayTrades = (S.trades || []).filter(x => x.d === last.d);

    const strip = `<div class="term-strip">
      <div><span>NAV</span><b>${fmtN(last.nav, 0)}</b><i>${S.ccy} · from ${fmtN(S.capital0, 0)}</i></div>
      <div><span>Return</span><b class="${cls(ret)}">${nP(ret)}%</b><i>since ${S.startedAt}</i></div>
      <div><span>Universe</span><b class="${cls(bret)}">${nP(bret)}%</b><i>equal weight benchmark</i></div>
      <div><span>Excess</span><b class="${cls(ret - bret)}">${nP(ret - bret)}%</b><i>what selection added</i></div>
      <div><span>Positions</span><b>${held.length}<small>/${S.setup.maxPositions}</small></b><i>${(S.closed || []).length} closed</i></div>
      <div><span>Invested</span><b>${fmtN(last.invested, 0)}</b><i>${fmtN((last.invested / last.nav) * 100, 0)}% of NAV</i></div>
      <div><span>Cash</span><b>${fmtN(last.cash, 0)}</b><i>left over by risk sizing</i></div>
    </div>`;

    // ---- posizioni ----
    const heldRows = Plan.sortPlans(plans.filter(p => held.includes(p.key))).map(p => {
      const pos = portPosition(p.key), c = COMPANIES[p.key];
      if (!pos || !c) return "";
      const act = heldAction(p.key, p);
      return `<tr class="pl-r" data-go="${p.key}">
        <td class="pl-t">${logoTile(p.key, c, "pl-logo")}<b>${c.ticker}</b><i>${c.name}</i></td>
        <td class="r">${fmtN(p.rating, 1)}</td>
        <td class="r">${fmtN(pos.shares, 1)}</td>
        <td class="r">${n2(pos.avg)}</td>
        <td class="r">${n2(c.price)}</td>
        <td class="r">${fmtN(pos.value, 0)}</td>
        <td class="r ${cls(pos.pnl)}">${nP(pos.pnlPct)}%</td>
        <td class="r neg">${n2(pos.plan.stop)}</td>
        <td class="r pos">${n2(pos.plan.t1)}${pos.trimmed ? "✓" : ""}</td>
        <td class="r">${pos.opened}</td>
        <td>${actTag(act)}</td>
      </tr>`;
    }).join("");

    const positions = held.length ? panel("Positions", `${held.length} OPEN`,
      `<div class="pl-tabwrap"><table class="pl-table">
        <thead><tr><th>Ticker</th><th class="r">Rtg</th><th class="r">Shares</th><th class="r">Cost</th><th class="r">Last</th>
        <th class="r">Value €</th><th class="r">P&amp;L</th><th class="r">Stop</th><th class="r">Target</th><th class="r">Opened</th><th>Tonight</th></tr></thead>
        <tbody>${heldRows}</tbody></table></div>`,
      "Stop and target are the ones frozen when each position was opened — they don't follow the fair value around. The last column is what tonight's run will do.", true) : "";

    // ---- operazioni del giorno ----
    const blotter = panel("Blotter", last.d,
      todayTrades.length ? `<div class="pl-tabwrap"><table class="pl-table">
        <thead><tr><th>Ticker</th><th>Action</th><th class="r">Shares</th><th class="r">Price</th><th class="r">EUR</th><th class="r">Fee</th><th>Why</th></tr></thead>
        <tbody>${todayTrades.map(x => {
          const c = COMPANIES[x.t];
          return `<tr class="pl-r" data-go="${x.t}">
            <td class="pl-t">${c ? logoTile(x.t, c, "pl-logo") : ""}<b>${c ? c.ticker : x.t}</b></td>
            <td>${tag(x.tag.toUpperCase(), x.side === "buy" ? "ps-info" : "ps-neg")}</td>
            <td class="r">${fmtN(x.sh, 2)}</td><td class="r">${n2(x.px)}</td>
            <td class="r">${fmtN(x.eur, 0)}</td><td class="r">${fmtN(x.fee, 2)}</td>
            <td class="pl-why">${window.TQ_LANG === "it" ? x.whyIt : x.why}</td></tr>`;
        }).join("")}</tbody></table></div>`
        : `<p class="term-p muted">No trades. On most days the right move is none: the rules only act when a price crosses a level.</p>`,
      null, todayTrades.length > 0);

    // ---- curva ----
    const curve = panel("NAV vs universe", "BASE 100", equityChart(S),
      "The benchmark is the same universe equally weighted, not an index: it measures what the selection is worth, separated from the direction of the market.");

    // ---- candidati ----
    const heldSet = new Set(held);
    const acting = Plan.sortPlans(plans.filter(p => ["buy", "confirm"].includes(p.status.key) && !heldSet.has(p.key)));
    const waiting = Plan.sortPlans(plans.filter(p => p.ok && p.status.key === "wait" && !heldSet.has(p.key)))
      .sort((a, b) => (b.zone.high / b.price) - (a.zone.high / a.price));

    const rowFor = p => {
      const c = COMPANIES[p.key];
      return `<tr class="pl-r" data-go="${p.key}">
        <td class="pl-t">${logoTile(p.key, c, "pl-logo")}<b>${p.ticker}</b><i>${c.name}</i></td>
        <td class="r">${fmtN(p.rating, 1)}</td>
        <td class="r">${n2(p.price)}</td>
        <td class="r">${n2(p.zone.low)} – ${n2(p.zone.high)}</td>
        <td class="r">${fmtN(p.zone.high / p.price - 1 >= 0 ? 0 : (p.zone.high / p.price - 1) * 100, 1)}%</td>
        <td class="r neg">${n2(p.stop.price)}</td>
        <td class="r pos">${n2(p.targets.t1.price)}</td>
        <td class="r ${cls(p.upside)}">${nP(p.upside)}%</td>
        <td class="r">${fmtN(p.rr, 1)}×</td>
        <td class="r">${fmtN(p.size.weight * 100, 1)}%</td>
        <td>${statTag(p)}</td>
      </tr>`;
    };
    const table = rows => rows.length ? `<div class="pl-tabwrap"><table class="pl-table">
        <thead><tr><th>Ticker</th><th class="r">Rtg</th><th class="r">Last</th><th class="r">Buy zone</th><th class="r">To zone</th>
        <th class="r">Stop</th><th class="r">Target</th><th class="r">Upside</th><th class="r">R/R</th><th class="r">Wgt</th><th>Status</th></tr></thead>
        <tbody>${rows.map(rowFor).join("")}</tbody></table></div>` : "";

    const candidates = panel("Candidates", `${acting.length} ACTIONABLE`,
      table(acting) || `<p class="term-p muted">Nothing is in its buy zone today. That is a result, not an error.</p>`,
      "Price inside the buy zone. CONF means cheap but still falling: the rules wait until the decline stops. These are the names the next run picks from, in this order.",
      acting.length > 0);

    const near = panel("Closest to the zone", `${waiting.length} WATCHED`,
      table(waiting.slice(0, 15)),
      "They pass every filter but the price hasn't fallen enough to cover the margin of safety. Sorted by how little is missing.", true);

    // ---- parametri ----
    const num = (id, lab, v, step, sub) =>
      `<label class="pp-f"><span>${lab}</span><input type="number" id="${id}" value="${v}" step="${step}" min="0"><i>${sub || ""}</i></label>`;
    const params = panel("Screen parameters", `<button class="tb-btn" id="ppReset">RESET</button>`,
      `<div class="pp-grid">
        ${num("ppCapital", "Capital", PREFS.capital, 1000, "base for sizing")}
        ${num("ppRisk", "Risk / position", (PREFS.riskPct * 100).toFixed(2), 0.25, "% lost if the stop is hit")}
        ${num("ppMaxW", "Max weight", (PREFS.maxWeight * 100).toFixed(0), 1, "% of capital in one name")}
        ${num("ppMinR", "Min rating", PREFS.minRating, 0.5, "below this, no new position")}
        ${num("ppMinU", "Min upside", (PREFS.minUpside * 100).toFixed(0), 5, "% versus fair value")}
        ${num("ppMinRR", "Min reward/risk", PREFS.minRR, 0.1, "below this the plan says no")}
        ${num("ppMos", "Base margin", (PREFS.mosBase * 100).toFixed(0), 1, "% before adjustments")}
        ${num("ppTrim", "Trim at T1", (PREFS.trim1 * 100).toFixed(0), 5, "% of the position")}
      </div>`,
      "These change the lists above, which are yours to browse. They do <b>not</b> change the automatic portfolio: that one runs on its own declared rules, in <code>build/portfolio.config.json</code>, so its record stays comparable over time.");

    const method = panel("How it decides", null, `<ul class="term-ul">
        <li><b>Value is the anchor, the chart is only timing.</b> The buy zone is the fair value from the three valuation methods, less a margin of safety. Averages and supports decide <i>when</i> to enter, never <i>whether</i> a stock is worth owning.</li>
        <li><b>The margin of safety is not fixed.</b> It widens with the stock's volatility, with a hostile macro backdrop and with a low rating; it narrows on quality.</li>
        <li><b>Never above the market.</b> When a stock is so cheap that the value-derived level sits above the price, the zone re-anchors to the price.</li>
        <li><b>Entries are staged</b>, so the average cost is an average instead of a bet on one day.</li>
        <li><b>Levels freeze at entry.</b> A stop that follows the fair value around is not a stop. What stays live are the fundamental invalidations — rating, liquidity, target below cost — because those say the thesis broke, not that the price moved.</li>
        <li><b>Size comes from risk.</b> The same amount is risked on every position, so a wider stop means fewer shares. The leftover cash is a consequence of that arithmetic, not a call on the market.</li>
        <li><b>Costs are counted.</b> Every fill pays ${fmtN(S.setup.feePct * 100, 2)}% with a ${fmtN(S.setup.feeMin, 0)} ${S.ccy} minimum.</li>
        <li><b>No backfill.</b> The portfolio started empty on ${S.startedAt}. Replaying the past with today's financials would produce a beautiful and completely false curve.</li>
        <li><b>It executes at the close of the days it runs.</b> No intraday: a level touched and recovered inside one session is never seen.</li>
      </ul>
      <p class="term-fine">A rules engine, not investment advice. It places no orders and moves no money.</p>`);

    box.innerHTML = bar + strip + positions + blotter + curve + candidates + near + params + method;
  }

  // ---------- interazioni della vista Piano ----------
  const planBodyEl = $("#planBody");
  if (planBodyEl) {
    planBodyEl.addEventListener("click", e => {
      const go = e.target.closest("tr[data-go]");
      if (go) { planTicker = go.dataset.go; planRange = "1y"; renderPlan(); window.scrollTo({ top: 0 }); return; }
      if (e.target.closest("#planBack")) { planTicker = null; renderPlan(); window.scrollTo({ top: 0 }); return; }
      const r = e.target.closest("#planRange button[data-range]");
      if (r) { planRange = r.dataset.range; renderPlan(); return; }
      if (e.target.id === "ppReset") { PREFS = Object.assign({}, Plan.DEFAULTS); savePrefs(); renderPlan(); }
    });
    planBodyEl.addEventListener("change", e => {
      const map = {
        ppCapital: ["capital", 1], ppRisk: ["riskPct", 0.01], ppMaxW: ["maxWeight", 0.01],
        ppMinR: ["minRating", 1], ppMinU: ["minUpside", 0.01], ppMinRR: ["minRR", 1],
        ppMos: ["mosBase", 0.01], ppTrim: ["trim1", 0.01],
      };
      const m = map[e.target.id];
      if (!m) return;
      const v = parseFloat(e.target.value);
      if (!isFinite(v) || v < 0) return;
      PREFS[m[0]] = v * m[1];
      savePrefs(); renderPlan();
    });

    // crosshair: legge la barra sotto il puntatore e la scrive nella riga di
    // lettura sopra il grafico (un grafico di prezzo senza i valori esatti
    // costringe a stimare a occhio, che è il contrario del punto)
    planBodyEl.addEventListener("mousemove", e => {
      const wrap = e.target.closest(".candle-wrap");
      if (!wrap || !_chartBars || !_chartBars.length) return;
      const box = wrap.getBoundingClientRect();
      const W = 1000, PADL = 4, PADR = 78;      // stesse costanti di candleChart
      const rel = ((e.clientX - box.left) / box.width) * W;
      const i = Math.round(((rel - PADL) / (W - PADL - PADR)) * _chartBars.length - 0.5);
      const k = _chartBars[Math.max(0, Math.min(_chartBars.length - 1, i))];
      if (!k) return;
      const line = wrap.querySelector(".pc-cross");
      if (line) {
        const xx = PADL + (Math.max(0, Math.min(_chartBars.length - 1, i)) + 0.5) * ((W - PADL - PADR) / _chartBars.length);
        line.setAttribute("x1", xx); line.setAttribute("x2", xx);
        line.style.display = "";
      }
      const rd = wrap.querySelector(".pc-read");
      if (rd) {
        rd.querySelector(".pcr-d").textContent = k.d;
        rd.querySelector(".pcr-v").innerHTML = k.o != null
          ? `O ${fmtN(k.o, 2)} · H ${fmtN(k.h, 2)} · L ${fmtN(k.l, 2)} · <b class="${k.c >= k.o ? "pos" : "neg"}">C ${fmtN(k.c, 2)}</b> · vol ${fmtN(k.v, 0)}k`
          : `H ${fmtN(k.h, 2)} · L ${fmtN(k.l, 2)} · <b>C ${fmtN(k.c, 2)}</b>`;
      }
    });
    planBodyEl.addEventListener("mouseleave", () => {
      const line = planBodyEl.querySelector(".pc-cross");
      if (line) line.style.display = "none";
    }, true);
  }

  // ---- Navigazione: sidebar a sinistra ----
  // Piano operativo e Track record sono stati tolti dal sito: restano solo
  // home, elenco società e macro. js/plan.js resta caricato perché la vista
  // Macro usa Plan.stance() per il punteggio e la postura del ciclo — è una
  // libreria condivisa, non la vista.
  const VIEWS = ["landing", "allstocks", "macro", "dashboard"];
  function showView(name) {
    VIEWS.forEach(v => { const elv = $("#" + v); if (elv) elv.classList.toggle("hidden", v !== name); });
    document.querySelectorAll("#sideNav button").forEach(b =>
      b.classList.toggle("active", b.dataset.view === name));
    if (name === "allstocks") { renderAll(); const s = $("#allSearch"); if (s) s.focus(); }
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
    if (["allstocks", "macro"].includes(h)) return showView(h);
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
    const els = [...document.querySelectorAll("#landing .home-intro, #landing .home-sec-head, #landing .an-step, #landing .cov, #landing .home-verdict")];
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
              `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#86868b" font-size="10">${fmtM(v)}</text>`;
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
    const estNote = opts.estFrom != null ? `<span class="li"><span class="sw" style="background:rgba(255,255,255,0.35)"></span>${opts.estLabel || "estimate years (translucent)"}</span>` : "";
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
      grid += `<line x1="${padL}" y1="${yy}" x2="${W - 6}" y2="${yy}" stroke="rgba(255,255,255,0.06)"/>` +
              `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#86868b" font-size="10">${opts.pct ? fmtP(v, 0) : fmtM(v)}</text>`;
    }
    labels.forEach((lb, i) => { xlab += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" fill="#a1a1a6" font-size="10.5">${lb}</text>`; });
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
      grid += `<line x1="${x0}" y1="${Y(v)}" x2="${x1}" y2="${Y(v)}" stroke="rgba(255,255,255,0.07)"/>` +
              `<text x="${x0 - 9}" y="${Y(v) + 4}" text-anchor="end" fill="#86868b" font-size="11">${fmtN(v, 1)}x</text>`;
      const vx = minX + sx * i / 4;
      grid += `<line x1="${X(vx)}" y1="${y0}" x2="${X(vx)}" y2="${y1}" stroke="rgba(255,255,255,0.04)"/>` +
              `<text x="${X(vx)}" y="${H - 26}" text-anchor="middle" fill="#86868b" font-size="11">${fmtP(vx, 0)}</text>`;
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
        `<text x="${cx}" y="${ly}" text-anchor="middle" fill="#86868b" font-size="10">${p.name}</text>`;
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
    $("#coMeta").textContent = `${c.ticker} · ${c.exchange} · ${c.sector.replace(" — ", ", ")} · ${c.country}`;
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
    "Evitare l'investimento (liquidità critica)": "avoid, liquidity is critical",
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
      `${c.name} (${c.ticker}, ${c.exchange}) is rated <b>${s.finalLabel}</b>${s.avoid ? "" : `, <b>${gEn(s.giudizio)}</b>`}, a final score of ${fmtN(s.finalScore, 2)} out of 10. The score starts from the rating matrix, which crosses a business profile of ${fmtN(D.bp.media, 2)} with a financial profile of ${fmtN(D.fp.media, 2)} and lands on cell <b>${s.matrixCell}</b> (${fmtN(s.matrixScore, 2)}).` +
        (drivers.length ? ` Three notch adjustments follow, ${joinEn(drivers)}, each worth a third of a point.` : ` No notch adjustment applies.`),
      `At ${fmtPrice(P, cur)} the shares trade ${isFinite(s.avgUp) ? `${signP(s.avgUp)} against an average target of ${fmtPrice(s.avgTarget, cur)}` : "with no computable target"}, derived from ${["none of the three", "one of the three", "two of the three", "all three"][s.targets.filter(t => t.relevant).length]} valuation methods.` +
        (D.liq.avoid ? ` <b>The liquidity analysis flags this company as one to avoid</b>: sources of cash do not cover the commitments falling due over the next 12 to 18 months.` : ""),
    ] });

    // ---------- 2. profilo di business ----------
    const bs = D.bp.scores.filter(b => BUS_EN[b.key]).map(b => ({ ...b, ratio: b.score / b.max }));
    const bTop = bs.slice().sort((a, b) => b.ratio - a.ratio).slice(0, 3);
    const bBot = bs.slice().sort((a, b) => a.ratio - b.ratio).slice(0, 3);
    out.push({ title: "Business profile", paras: [
      `Ten qualitative drivers describe how solid the business is in itself, independently of the share price. The rebalanced average is ${fmtN(D.bp.media, 2)}, which the method reads as <b>${gEn(D.bp.giudizio)}</b>.`,
      `The strongest drivers are ${joinEn(bTop.map(b => `${BUS_EN[b.key]} (${b.score}/${b.max})`))}. The weakest are ${joinEn(bBot.map(b => `${BUS_EN[b.key]} (${b.score}/${b.max})`))}. These are where the business profile loses ground, and therefore where the rating matrix row could improve.`,
    ] });

    // ---------- 3. profilo finanziario ----------
    const m = D.fp.metrics;
    const rev3 = f.revenues[2], revCagr = r.cagrRev, revFwd = r.cagrRevFwd;
    const em = r.ebitdaMargin[2], emEst = r.ebitdaMargin[5];
    const finTop = m.map((x, i) => ({ x, i })).filter(x => FIN_EN[x.i]).sort((a, b) => b.x.score - a.x.score).slice(0, 2);
    const finBot = m.map((x, i) => ({ x, i })).filter(x => FIN_EN[x.i]).sort((a, b) => a.x.score - b.x.score).slice(0, 2);
    const fpParas = [
      `Revenue over the last reported year is ${M(rev3)}, having grown at ${fmtP(revCagr)} a year over the last two, and the model's estimates imply ${fmtP(revFwd)} a year over the next three. The Ebitda margin stands at ${fmtP(em)} and is projected at ${fmtP(emEst)} by ${c.estYears[2]}; the Ebit margin is ${fmtP(r.ebitMargin[2])} and the net margin ${fmtP(r.niMargin[2])}.`,
      `Seven quantitative metrics, each scored 0 to 6 on the model's own thresholds, average ${fmtN(D.fp.media, 2)}, which the method reads as <b>${gEn(D.fp.giudizio)}</b>. The strongest are ${joinEn(finTop.map(t => `${FIN_EN[t.i].name} (${t.x.score}/6)`))}; the weakest are ${joinEn(finBot.map(t => `${FIN_EN[t.i].name} (${t.x.score}/6)`))}.`,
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
      `Over the next 12 to 18 months the company can call on ${M(D.liq.totFonti)} of sources (cash on hand, expected free cash flow, undrawn committed lines and any announced disposals) against ${M(D.liq.totImpieghi)} of uses, chiefly short-term debt and announced dividends. The ratio is <b>${fmtX(D.liq.index)}</b>, which the method reads as ${gEn(D.liq.giudizio)}${D.liq.notch ? ` and which moves the rating by ${s.liqNotch > 0 ? "+" : ""}${s.liqNotch} notch${Math.abs(s.liqNotch) === 1 ? "" : "es"}` : ", leaving the rating unchanged"}.`,
      D.liq.avoid
        ? `Below 0.80x the method's verdict is unambiguous: the investment is to be avoided until the funding gap is closed, regardless of how attractive the valuation looks.`
        : `The thresholds are explicit: 1.40x and above is excellent, 1.20x satisfactory, 1.10x adequate, below 0.80x means the investment should be avoided.`,
    ] });

    // ---------- 5. qualità di mercato ----------
    const qPos = D.qual.items.filter(q => q.value > 0).length;
    const qNeg = D.qual.items.filter(q => q.value < 0).length;
    out.push({ title: "Market quality", paras: [
      `Twelve questions about the stock as an investment (growth, brand durability, concentration, beta, self funding, cash conversion, founder ownership, ROE, ESG, shareholder return and disclosure quality) sum to ${fmtN(D.qual.total, 0)}, which divided by three gives ${signP ? "" : ""}${fmtN(D.qual.notch, 2)} notches. ${qPos} answer${qPos === 1 ? "" : "s"} score${qPos === 1 ? "s" : ""} positively and ${qNeg} negatively.`,
    ] });

    // ---------- 6. valutazione ----------
    const METH2 = { mult: "Historical multiples", peer: "Peer regression", dcf: "DCF" };
    const tr = txt => (window.TQ_tp ? window.TQ_tp(txt) : txt);
    const vParas = [
      `Three independent methods are attempted. ${s.targets.map(t => {
        const base = `<b>${METH2[t.key]}</b> ${isFinite(t.tp) ? `values the share at ${fmtPrice(t.tp, cur)} (${signP(t.up)})` : "cannot be computed"}`;
        return base + (t.relevant ? "" : ` but is excluded, because ${t.reason ? tr(t.reason) : "it is not applicable here"}`) + ".";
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
        vParas.push(`The DCF discounts ten years of free cash flow at a WACC of ${fmtP(D.wacc.wacc)}, built on a cost of equity of ${fmtP(D.wacc.ke)} with a relevered beta of ${fmtN(D.wacc.releveredBeta, 2)} and a cost of debt of ${fmtP(D.wacc.kd)}. It blends a Gordon terminal value at ${fmtP(D.dcf.g, 2)} perpetual growth with an exit multiple of ${fmtX(D.dcf.exitM)}. Moving those assumptions together produces a range of ${fmtPrice(lo, cur)} in the bear case to ${fmtPrice(hi, cur)} in the bull case, against ${fmtPrice(P, cur)} today${P > hi ? ". The shares trade above even the bull case" : P < lo ? ". The shares trade below even the bear case" : ""}.`);
      }
    }
    out.push({ title: "Valuation", paras: vParas });

    // ---------- 7. rischi e trigger ----------
    const risks = [];
    const worst = m.map((x, i) => ({ x, i })).filter(x => FIN_EN[x.i]).sort((a, b) => a.x.score - b.x.score)[0];
    if (worst && worst.x.score <= 3) risks.push(`${FIN_EN[worst.i].name} is the weakest of the seven financial metrics at ${worst.x.score}/6; lifting it is what would move the rating matrix column`);
    if (D.liq.notch <= 0) risks.push(`liquidity cover of ${fmtX(D.liq.index)} would need to reach 1.40x to earn a positive notch`);
    if (isFinite(s.avgUp) && s.avgUp < 0.20) risks.push(`the average target would need to reach ${fmtPrice(P * 1.20, cur)}, a +20% upside, for the valuation notch to turn positive`);
    if (isFinite(s.avgUp) && s.avgUp >= 0.20 && s.avgUp <= 0.35) risks.push(`an upside above +35% would add a second valuation notch`);
    const bWorst = bBot[0];
    if (bWorst) risks.push(`on the business side ${BUS_EN[bWorst.key]} scores ${bWorst.score}/${bWorst.max}, the lowest of the ten drivers`);
    if (isFinite(D.dcf.fair) && D.dcf.fair < P) risks.push(`the DCF alone justifies only ${fmtPrice(D.dcf.fair, cur)}: the current price embeds either a lower cost of capital or faster terminal growth than the model assumes`);
    // elenco puntato: incatenare cinque clausole in un periodo unico
    // produceva frasi illeggibili
    out.push({ title: "What would change the verdict", paras: [
      risks.length
        ? `The rating is not a static judgement. These are the levers that would move it.<ul class="rep-ul">${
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
    doc.text([{ t: TQtp(`${c.ticker} · ${c.exchange} · ${c.sector.replace(" — ", ", ")} · ${c.country}`) }],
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
    doc.text(PDF.runs("<b>Method and limits.</b> Every figure above is computed by a rules-based model from public data, recomputed daily: statements are restated, business and financial profiles are scored and crossed into a rating matrix, and liquidity, market quality and valuation adjust the result in notches. Forecast years are the model's own extrapolation, not analyst consensus; statements are as currently reported, not point-in-time; peers are drawn from the covered universe. The full workings (statements, rating matrix, multiples, peer regression, WACC and DCF) are available on the site."),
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
      // Il documento vive in js/report.js: è una nota di metodo in prosa, non
      // una copia stampata della scheda, e non condivide nulla con la UI.
      //
      // Si ricalcola con la locale inglese e la si rimette subito a posto: il
      // motore formatta le grandezze misurate dietro ai driver con la lingua
      // del sito, e su un sito in italiano uscirebbe "1.234,5" dentro un testo
      // inglese, dove quel numero si legge come milleduecento.
      const prevLoc = window.TQ_LOCALE;
      let D = current;
      try {
        window.TQ_LOCALE = "en-GB";
        D = Engine.computeAll(c, getOv(key));
      } catch (e) {
        D = current;          // meglio il report con i numeri della schermata che nessun report
      } finally {
        window.TQ_LOCALE = prevLoc;
      }
      window.TQ_reportDoc(D).download(`Aequm-${key.replace(/[^\w.-]/g, "")}-${day}.pdf`);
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
        : (t.relevant ? "Auto: metodo applicabile" : "Auto: escluso: " + t.reason);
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
          <div class="verdict-sub">Score complessivo ${fmtN(s.finalScore, 2)}/10. Combina la matrice del rating (business × finanziario) con gli aggiustamenti in notch di liquidità, valutazione qualitativa e quantitativa di mercato.</div>
          <div class="verdict-kpis">
            <div class="vk"><div class="l">Prezzo attuale</div><div class="v">${fmtPrice(c.price, cur)}</div></div>
            <div class="vk"><div class="l">Valore target medio</div><div class="v">${fmtPrice(s.avgTarget, cur)}</div></div>
            <div class="vk"><div class="l">Upside/Downside</div><div class="v ${cls(s.avgUp)}">${signP(s.avgUp)}</div></div>
          </div>
        </div>
      </div>
      <div class="card">
        <h3>Valutazione di mercato · prospetto di sintesi</h3>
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
      ...(r.fixedAssets ? [
        { cells: ["   Attività Materiali", ...f.tangibles.map(fmtM), "", ""], cls: "row-sub" },
        { cells: ["   Attività Immateriali", ...f.intangibles.map(fmtM), "", ""], cls: "row-sub" },
        { cells: ["   Attività Finanziarie", ...f.finAssets.map(fmtM), "", ""], cls: "row-sub" },
        rowN("Attivo Fisso", r.fixedAssets),
      ] : []),
      ...(r.ccnPct ? [
        rowN("Capitale Circolante Core", f.ccn),
        // la dispensa fissa al 20% dei ricavi la soglia oltre la quale il
        // circolante segnala che la società non incassa quel che produce
        { cells: ["% su ricavi", ...r.ccnPct.map(v => fmtP(v)), "", ""], cls: "row-sub",
          cellCls: ["", ...r.ccnPct.map(v => v > 0.20 ? "neg" : ""), "", ""] },
      ] : []),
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
      { cells: ["Flusso di Cassa Discrezionale", ...r.discrCf.map(fmtM), "", ""], cls: "row-total", cellCls: ["", ...r.discrCf.map(cls), "", ""] },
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
        <div class="card-sub">Conto economico, stato patrimoniale e rendiconto riclassificati, consuntivi e stime (colonne "E" = stime, in ${c.currency} mln)</div>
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
      // driver escluso (casella vuota nel foglio): il menu mostra "—" ma resta
      // usabile, così basta scegliere un numero per rimetterlo nella media
      const opts = (s.excluded ? `<option value="" selected>—</option>` : "") +
        Array.from({ length: s.max + 1 }, (_, v) =>
          `<option value="${v}" ${v === s.score ? "selected" : ""}>${v}</option>`).join("");
      return `
      <div class="meter${s.excluded ? " meter-off" : ""}">
        <div class="m-label"><b style="color:var(--text)">${s.label}</b>${s.manual ? ' <span class="ov-tag">manuale</span>' : ""}<br><span style="font-size:12px">${
          s.measured
            ? (s.measured.value ? `<b class="m-meas">${s.measured.value}</b> <span class="m-sep">·</span> ` : "") +
              `<span class="m-lab">${s.measured.label}</span>` +
              (s.measured.note ? `<br><i class="m-note">${s.measured.note}</i>` : "")
            : s.desc}</span></div>
        <div class="m-bar"><div class="m-fill" style="width:${s.excluded ? 0 : (s.score / s.max) * 100}%"></div></div>
        <select class="ov-select" data-ov-sec="business" data-ov-key="${s.key}" aria-label="Giudizio ${s.label}">${opts}</select>
        <div class="m-val">${s.excluded ? "escluso" : "/" + s.max}</div>
      </div>`;
    }).join("");
    return `
      <div class="card">
        <h3>Profilo di business</h3>
        <div class="card-sub">Dieci driver del metodo: sotto ciascuno c'è la grandezza da cui lo score è ricavato, con le fasce del foglio di calcolo. <b>Modificali con i menu</b> per inserire il tuo giudizio (scala 0-7, situazione competitiva e barriere 0-11)${anyManual ? ' · <button class="ov-reset" data-ov-sec="business">ripristina automatici</button>' : ""}</div>
        ${meters}
        <div class="verdict" style="margin-top:22px; padding:22px 26px">
          <div class="verdict-score" style="width:84px;height:84px;font-size:30px;border-radius:20px">${fmtN(bp.media, 1)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">Media ribilanciata: ${fmtN(bp.media, 2)} · ${bp.giudizio}</div>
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
    const baseNote = { stima: "primo anno di stima: crescita attesa oltre il 30%",
                       media3: "media dei tre esercizi: fatturato volatile",
                       ultimo: "ultimo esercizio consuntivo" };
    const rows = fp.metrics.map(m => ({
      cells: [m.label + (m.base ? `<br><span class="m-note">${baseNote[m.base]}${m.eur ? " · convertito in euro" : ""}</span>` : ""),
              fmtVal(m), pill(fmtN(m.score, 1), m.score, 6)],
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
        <div class="card-sub">Sette metriche, ciascuna calcolata anno per anno sui tre esercizi consuntivi e poi mediata, valutate sulle soglie del foglio · score 0-6${fp.netCash ? " · <b style='color:var(--green)'>posizione di cassa netta</b>: leverage, FCF leverage e PFN/CIN in fascia Eccellente" : ""}</div>
        ${tbl(["Metrica", "Valore", "Score"], rows)}
        <div class="verdict" style="margin-top:22px; padding:22px 26px">
          <div class="verdict-score" style="width:84px;height:84px;font-size:30px;border-radius:20px">${fmtN(fp.media, 1)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">Media: ${fmtN(fp.media, 2)} · ${fp.giudizio}</div>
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
        <div class="card-sub">Incrocio tra profilo di business (${fmtN(bp.media, 2)} · ${bp.giudizio}) e profilo finanziario (${fmtN(fp.media, 2)} · ${fp.giudizio})</div>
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
    const fontiRows = L.fonti.map(x => ({
      cells: [x.label + (x.assunzione ? `<br><span class="m-note">tenuti dentro per intero: la cernita fra titoli smobilizzabili e prestiti a terzi sta nelle note al bilancio</span>` : ""), fmtM(x.v)],
    }));
    const impRows = L.impieghi.map(x => ({ cells: [x.label, fmtM(x.v)] }));
    // pareggia il numero di righe così i due "Totale" restano allineati
    // (lo spazio unificatore mantiene l'altezza-riga uguale a quella normale)
    while (fontiRows.length < impRows.length) fontiRows.push({ cells: ["&nbsp;", "&nbsp;"] });
    while (impRows.length < fontiRows.length) impRows.push({ cells: ["&nbsp;", "&nbsp;"] });
    fontiRows.push({ cells: ["Totale fonti", fmtM(L.totFonti)], cls: "row-total" });
    impRows.push({ cells: ["Totale impieghi", fmtM(L.totImpieghi)], cls: "row-total" });
    const scale = [
      ["≥ 1,40x", "Eccellente", "+1"],
      ["da 1,20x a 1,39x", "Soddisfacente", "0"],
      ["da 1,10x a 1,19x", "Sufficiente", "0"],
      ["da 0,80x a 1,09x", "Insufficiente", "−1"],
      ["< 0,80x", "Critica", "Evitare l'investimento"],
    ];
    const scaleHtml = scale.map(s => `<div class="js-row ${s[1] === L.giudizio ? "active" : ""}"><span>${s[0]}</span><span>${s[1]}</span><span>${s[2]}</span></div>`).join("");
    return `
      <div class="grid-2">
        <div class="card"><h3>Fonti</h3><div class="card-sub">Prossimi 12-18 mesi (${cur} mln) · Free Cash Flow atteso ${L.primoSemestre ? "dell'esercizio in corso" : "dell'esercizio successivo"}, come da metodo</div>${tbl(["Voce", "Valore"], fontiRows)}</div>
        <div class="card"><h3>Impieghi</h3><div class="card-sub">Prossimi 12-18 mesi (${cur} mln)</div>${tbl(["Voce", "Valore"], impRows)}</div>
      </div>
      <div class="card">
        <h3>Indice di liquidità</h3>
        <div class="card-sub">Totale fonti / Totale impieghi</div>
        <div class="verdict" style="padding:22px 26px">
          <div class="verdict-score" style="width:84px;height:84px;font-size:26px;border-radius:20px">${fmtX(L.index, 2)}</div>
          <div class="verdict-body">
            <div class="verdict-title" style="font-size:20px">${L.giudizio} · upgrade sullo score: ${L.notch >= 0 ? "+" + L.notch : L.notch} notch</div>
            <div class="verdict-sub">${L.avoid ? "⚠︎ Liquidità critica: il modello raccomanda di evitare l'investimento." : "L'indice misura la capacità di coprire gli impegni di breve con le fonti disponibili."}</div>
          </div>
        </div>
        <div class="judgment-scale" style="margin-top:16px">${scaleHtml}</div>
        ${L.covenant ? `<p class="me-note-ev">Parametri finanziari: leverage medio ${fmtX(L.covenant.lev, 2)} e copertura degli interessi ${fmtX(L.covenant.cov, 2)} stanno entrambi oltre le soglie tipiche dei contratti di finanziamento (debito/Ebitda sotto 3,5x, Ebitda/oneri sopra 4,5x). Se i covenant fossero scritti così, banche e obbligazionisti potrebbero chiedere il rimborso immediato, e il debito non corrente andrebbe conteggiato fra gli impieghi di breve. Il testo dei contratti sta nel bilancio annuale e non è leggibile dai dati.</p>` : ""}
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
        <div class="q-text"><b>${it.q}</b>${it.manual ? ' <span class="ov-tag">manuale</span>' : ""}<br><span class="muted">${it.range}</span>${
          it.measured ? `<br><span class="q-meas">${it.measured.value ? `<b class="m-meas">${it.measured.value}</b> <span class="m-sep">·</span> ` : ""}${it.measured.label}</span>${
            it.measured.note ? `<br><i class="m-note">${it.measured.note}</i>` : ""}` : ""}</div>
        <select class="ov-select" data-ov-sec="qualitative" data-ov-key="${it.idx}" aria-label="Risposta domanda ${it.idx + 1}">${opts}</select>
      </div>`;
    }).join("");
    return `
      <div class="card">
        <h3>Profilo di mercato · valutazione qualitativa</h3>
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
        <div class="card-sub">Target price a 12 mesi: i multipli medi a 5 e 3 anni applicati alle grandezze attese alla data obiettivo (NTM sull'anno +3, LTM sull'anno +2), con passaggio da EV a equity tramite la PFN dello stesso anno</div>
        ${tbl(["Multiplo", "Media 5y", "Target 5y", "Δ vs prezzo", "Media 3y", "Target 3y", "Δ vs prezzo"], rows)}
        ${M.rows.some(x => x.na) ? `<p class="me-note-ev">I multipli costruiti sull'enterprise value non compaiono: in banche, assicurazioni e società di intermediazione la posizione finanziaria netta è raccolta e portafoglio titoli, non debito operativo, e il passaggio da EV a equity non ha significato. Restano i multipli sull'equity.</p>` : ""}
        <div class="tp-cards" style="margin-top:20px">
          <div class="tp-card${M.w5 ? "" : " tp-off"}"><div class="t">Target medio (multipli 5y)</div><div class="p">${fmtPrice(M.tp5avg, cur)}</div><div class="d ${cls(M.up5)}">${signP(M.up5)}</div>
            <div class="seg seg-mini" data-rel="mult5" role="group" aria-label="Rilevante 5y">${
              ["auto", "1", "0"].map(v => `<button data-val="${v}" class="${(M.ov5 === undefined ? "auto" : M.ov5 ? "1" : "0") === v ? "active" : ""}">${v === "auto" ? "Auto" : v === "1" ? "SI" : "NO"}</button>`).join("")}</div></div>
          <div class="tp-card${M.w3 ? "" : " tp-off"}"><div class="t">Target medio (multipli 3y)</div><div class="p">${fmtPrice(M.tp3avg, cur)}</div><div class="d ${cls(M.up3)}">${signP(M.up3)}</div>
            <div class="seg seg-mini" data-rel="mult3" role="group" aria-label="Rilevante 3y">${
              ["auto", "1", "0"].map(v => `<button data-val="${v}" class="${(M.ov3 === undefined ? "auto" : M.ov3 ? "1" : "0") === v ? "active" : ""}">${v === "auto" ? "Auto" : v === "1" ? "SI" : "NO"}</button>`).join("")}</div></div>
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
      { cells: ["EV implicito", fmtM(P.evRev), fmtM(P.evEbitda), "n/a"] },
      { cells: ["− Posizione Finanziaria Netta", fmtM(P.pfnRef), fmtM(P.pfnRef), "n/a"] },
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
        <div class="card card-flex"><h3>Retta di regressione · EV/Ebitda vs crescita</h3>${scatter}</div>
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
      // il foglio (cella C49) media i debiti lordi di DUE esercizi, non prende
      // quelli dell'ultimo: qui si mostrava il valore puntuale accanto a un kd
      // calcolato invece sulla media, e i due numeri non tornavano fra loro
      { cells: ["Debiti finanziari lordi medi (2 esercizi)", fmtM(W.avgDebt)] },
      { cells: ["kd = oneri / debiti medi", fmtP(W.kd)], cls: "row-head" },
      { cells: ["Tax rate implicito nelle stime", fmtP(W.impliedTax)] },
      { cells: [W.taxFonte === "prospettico"
          ? "Tax rate utilizzato: quello prospettico"
          : "Tax rate utilizzato: aliquota effettiva storica<br><span class=\"m-note\">le aliquote implicite nelle stime non superano il test del foglio — dentro una banda plausibile e vicine fra loro anno per anno</span>",
        fmtP(W.tax)], cls: "row-total" },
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
        <h3>Scenarios · bear / base / bull</h3>
        <div class="card-sub">The three parameters that matter move together and coherently (WACC ±150bp, perpetual growth ∓50bp, exit multiple ∓2x): a DCF is a range, not a single number</div>
        <div class="tp-cards">${cards}</div>
        <div class="sc-range">
          <div class="sc-bar"><span class="sc-mark" style="left:${pos}%"></span></div>
          <div class="sc-ends">
            <span>${fmtPrice(lo, cur)} <i>bear</i></span>
            <span class="sc-now">current price ${fmtPrice(P, cur)}${inRange ? "" : ", outside the range"}</span>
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
    const gordon = tbl(["Terminal Value · formula di Gordon", "Valore"], [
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
    const exit = tbl(["Terminal Value · exit a 10 anni", "Valore"], [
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
        ${barChart(yl, [{ name: "FCFF (stima analitica)", data: d.fcff, color: "#0a84ff" }], { estFrom: 3, estLabel: "ipotesi di modello (anni 4-10)", aria: "FCFF by year" })}
      </div>
      <div class="grid-2">
        <div class="card"><h3>Metodo 1 · Gordon</h3>${gordon}</div>
        <div class="card"><h3>Metodo 2 · Exit multiple</h3>${exit}</div>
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
        <div class="card"><h3>Sensitivity · WACC × g (Gordon)</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e crescita perpetua (colonne)</div>${heat(d.sensGordon, d.gRange, v => fmtP(v, 2), "WACC \\ g")}</div>
        <div class="card"><h3>Sensitivity · WACC × multiplo di uscita</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e EV/Ebitda di uscita (colonne)</div>${heat(d.sensExit, d.mRange, v => fmtX(v, 0), "WACC \\ EV/Ebitda")}</div>
      </div>`;
  }

  // ============================================================
  // Esposto al boot loader: chiamato dopo il caricamento di data/companies.json
  window.TQ_init = () => {
    saveWatch(); renderBoard();
    // il numero nella fascia del hero è quello vero dei dati caricati
    const stat = $("#statCompanies");
    if (stat) stat.textContent = Object.keys(COMPANIES).length.toLocaleString(LOC());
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
