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
  // PIANO OPERATIVO — vista e sezione della scheda società
  // Il calcolo sta tutto in js/plan.js: qui si disegna soltanto.
  // Due stati persistiti in localStorage:
  //   tq_planprefs   capitale, rischio, soglie (i parametri del motore)
  //   tq_positions   le posizioni realmente aperte, tranche per tranche
  // ============================================================
  const PREFS_KEY = "tq_planprefs", POS_KEY = "tq_positions";
  let PREFS = Object.assign({}, (window.Plan || {}).DEFAULTS || {});
  let POS = {};
  try { Object.assign(PREFS, JSON.parse(localStorage.getItem(PREFS_KEY) || "{}")); } catch (e) { /* file:// */ }
  try { POS = JSON.parse(localStorage.getItem(POS_KEY) || "{}") || {}; } catch (e) { POS = {}; }
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(PREFS)); } catch (e) { /* */ } };
  const savePos = () => { try { localStorage.setItem(POS_KEY, JSON.stringify(POS)); } catch (e) { /* */ } };

  // Posizione "derivata": dal registro delle tranche si ricavano quantità,
  // prezzo medio di carico e P&L. Il registro tiene i FATTI (cosa hai
  // comprato e quando), non i totali, così restano ricalcolabili.
  function position(t) {
    const p = POS[t];
    if (!p || !Array.isArray(p.tranches) || !p.tranches.length) return null;
    const shares = p.tranches.reduce((s, x) => s + (x.sh || 0), 0);
    if (shares <= 0) return null;
    const cost = p.tranches.reduce((s, x) => s + (x.sh || 0) * (x.px || 0), 0);
    const c = COMPANIES[t];
    const px = c ? c.price : NaN;
    // `value` è in euro (la valuta del capitale) perché serve a sommare
    // posizioni di borse diverse nel budget di portafoglio; prezzo di carico e
    // P&L restano nella valuta del titolo, che è come li si legge.
    const fx = c && isFinite(c.eurRate) && c.eurRate > 0 ? c.eurRate : 1;
    return {
      ticker: t, shares, cost, avg: cost / shares, tranches: p.tranches,
      trimmed: !!p.trimmed, date: p.tranches[0].d, fx,
      valueLocal: isFinite(px) ? shares * px : NaN,
      value: isFinite(px) ? shares * px * fx : NaN,
      pnl: isFinite(px) ? shares * px - cost : NaN,
      pnlPct: isFinite(px) ? (px * shares) / cost - 1 : NaN,
    };
  }
  const openPositions = () => Object.keys(POS).map(position).filter(Boolean);

  // Il piano di un titolo: mette insieme valutazione, storico prezzi, macro
  // e orizzonte misurato. Un solo punto di composizione per la vista e per
  // la sezione della scheda, così non possono divergere.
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
      stance: ctx.stance, horizon: ctx.horizon, prefs: PREFS, position: position(t),
    });
  }

  const L = o => (o ? (window.TQ_LANG === "it" ? o.it : o.en) : "");
  const TONE = { green: "pos", red: "neg", orange: "warn", blue: "info", grey: "muted" };

  // ---------- grafico settimanale con i livelli del piano ----------
  // Le bande orizzontali sono il punto del disegno: un grafico di prezzo
  // senza zona, stop e target sarebbe decorazione. La scala verticale
  // include SEMPRE stop e primo target, altrimenti si vedrebbe il prezzo
  // ma non i livelli su cui si decide.
  function planChart(p, s) {
    if (!s || !s.c || s.c.length < 20) return "";
    const W = 720, H = 260, PADL = 6, PADR = 62, PADT = 10, PADB = 18;
    const n = s.c.length;
    const vals = s.c.concat(s.l, s.h);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    // La scala include zona e stop, MAI il target: su un titolo con +110% di
    // upside il target trascinerebbe il massimo così in alto da schiacciare tre
    // anni di prezzo in una riga piatta. Se il target esce dalla scala viene
    // ancorato al bordo con una freccia — si perde la posizione esatta, si
    // salva la leggibilità di tutto il resto.
    const marks = [p.stop && p.stop.price, p.zone && p.zone.low, p.zone && p.zone.high].filter(isFinite);
    lo = Math.min(lo, ...marks); hi = Math.max(hi, ...marks);
    const pad = (hi - lo) * 0.06 || 1;
    lo -= pad; hi += pad;
    const x = i => PADL + (i / (n - 1)) * (W - PADL - PADR);
    const y = v => PADT + (1 - (v - lo) / (hi - lo)) * (H - PADT - PADB);
    const line = arr => arr.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

    // media a 40 settimane: la riga che il piano usa per la conferma di trend
    const ma = [];
    for (let i = 0; i < n; i++) {
      if (i < 39) { ma.push(null); continue; }
      let sum = 0; for (let k = i - 39; k <= i; k++) sum += s.c[k];
      ma.push(sum / 40);
    }
    const maPts = ma.map((v, i) => v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
      .filter(Boolean).join(" ");

    const band = (a, b, cls) => {
      const y1 = y(Math.max(a, b)), y2 = y(Math.min(a, b));
      return `<rect class="${cls}" x="${PADL}" y="${y1.toFixed(1)}" width="${(W - PADL - PADR).toFixed(1)}" height="${Math.max(1, y2 - y1).toFixed(1)}"/>`;
    };
    const lvl = (v, cls, label) => {
      if (!isFinite(v)) return "";
      const off = v > hi ? 1 : v < lo ? -1 : 0;
      const yy = off === 1 ? PADT + 4 : off === -1 ? H - PADB - 4 : y(v);
      return `<line class="pc-lvl ${cls}${off ? " off" : ""}" x1="${PADL}" y1="${yy.toFixed(1)}" x2="${(W - PADR).toFixed(1)}" y2="${yy.toFixed(1)}"/>
        <text class="pc-lab ${cls}" x="${(W - PADR + 5).toFixed(1)}" y="${(yy + 3.5).toFixed(1)}">${label}${off === 1 ? " ↑" : off === -1 ? " ↓" : ""}</text>`;
    };
    // tacche del carico: dove hai comprato davvero
    const pos = position(p.key);
    const buys = pos ? pos.tranches.map(t => {
      const i = s.d.findIndex(d => d >= t.d);
      const xi = i < 0 ? x(n - 1) : x(i);
      return `<circle class="pc-buy" cx="${xi.toFixed(1)}" cy="${y(t.px).toFixed(1)}" r="4"/>`;
    }).join("") : "";

    const cur = p.currency;
    return `<svg class="pchart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
       aria-label="Weekly price with the plan levels">
      ${p.zone ? band(p.zone.low, p.zone.high, "pc-zone") : ""}
      ${maPts ? `<polyline class="pc-ma" points="${maPts}"/>` : ""}
      <polyline class="pc-px" points="${line(s.c)}"/>
      ${p.targets ? lvl(p.targets.t1.price, "t1", "T1 " + fmtN(p.targets.t1.price, 0)) : ""}
      ${p.stop ? lvl(p.stop.price, "stop", "Stop " + fmtN(p.stop.price, 0)) : ""}
      ${lvl(p.price, "now", fmtN(p.price, 0))}
      ${buys}
    </svg>
    <div class="pc-legend"><span class="pcl pcl-zone">buy zone</span><span class="pcl pcl-ma">40-week average</span>
      <span class="pcl pcl-t1">first target</span><span class="pcl pcl-stop">invalidation</span>
      ${pos ? `<span class="pcl pcl-buy">your entries</span>` : ""}
      <span class="pc-span">${s.d[0]} → ${s.d[n - 1]} · weekly · ${cur}</span></div>`;
  }

  // ---------- il blocco dei livelli, usato sia nella vista sia nella scheda ----------
  function planLevels(p) {
    const cur = p.currency, P = p.price;
    const row = (lab, val, sub, cls) => `<div class="pl-row ${cls || ""}">
      <span class="pl-lab">${lab}</span><span class="pl-val">${val}</span><span class="pl-sub">${sub || ""}</span></div>`;
    const tr = p.tranches.map(t => row(
      `Tranche ${t.n} · ${fmtP(t.weight, 0)}`,
      fmtPrice(t.price, cur),
      `${fmtPrice(p.size.byTranche[t.n - 1].value, "EUR", 0)} · ${fmtN(p.size.byTranche[t.n - 1].shares, 0)} shares`,
      P <= t.price ? "on" : "")).join("");
    return `<div class="pl-grid">
      <div class="pl-col">
        <div class="pl-head">Entry</div>
        ${row("Buy zone", `${fmtPrice(p.zone.low, cur)} – ${fmtPrice(p.zone.high, cur)}`,
              `fair value ${fmtPrice(p.fair, cur)} less a ${fmtP(p.mos, 0)} margin of safety`)}
        ${tr}
        ${row("Average cost if filled", fmtPrice(p.entryRef, cur), "the number risk and reward are measured on")}
      </div>
      <div class="pl-col">
        <div class="pl-head">Exit</div>
        ${row("First target", fmtPrice(p.targets.t1.price, cur), `fair value · trim ${fmtP(p.targets.t1.trim, 0)} · ${signP(p.targets.t1.up)} from average cost`, "t1")}
        ${row("Second target", fmtPrice(p.targets.t2.price, cur), `${L(p.targets.t2)} · ${signP(p.targets.t2.up)}`, "t2")}
        ${row("Invalidation", fmtPrice(p.stop.price, cur), `${signP(p.stop.dist)} from average cost · ${L(p.stop)}`, "stop")}
        ${row("Reward / risk", fmtN(p.rr, 1) + "×", `${fmtN(p.rrFull, 1)}× counting the full plan · minimum ${fmtN(p.prefs.minRR, 1)}×`)}
        ${row("Position", fmtPrice(p.size.value, "EUR", 0), `${fmtP(p.size.weight, 1)} of capital · ${fmtN(p.size.shares, 0)} shares · risking ${fmtPrice(p.size.riskBudget, "EUR", 0)}`)}
      </div>
    </div>`;
  }

  function planStatusChip(p, big) {
    const s = p.status;
    return `<span class="pstat ${TONE[s.tone]} ${big ? "big" : ""}">${L(s)}</span>`;
  }

  // ---------- sezione dentro la scheda società ----------
  function secPlan(D) {
    const c = D.company, t = c._key;
    if (!window.Plan) return `<div class="card"><div class="empty-note">js/plan.js not loaded.</div></div>`;
    const p = planFor(t, D);
    const s = Plan.series(window.TQ_PRICES, t);
    const pos = position(t);
    const ctx = planContext();

    if (!p.zone) {
      return `<div class="card">
        <h3>Operating plan</h3>
        <div class="card-sub">${L(p.status)} — ${L({ it: p.status.detailIt, en: p.status.detailEn })}</div>
        ${p.blocks.length ? `<ul class="pl-blocks">${p.blocks.map(b => `<li>${L(b)}</li>`).join("")}</ul>` : ""}
      </div>`;
    }

    const mos = p.mosParts.map(x =>
      `<li><span>${L(x)}</span><b class="${x.v >= 0 ? "neg" : "pos"}">${x.v >= 0 ? "+" : ""}${fmtP(x.v, 1)}</b></li>`).join("");

    const posBox = pos ? `<div class="card pl-pos">
      <h3>Your position</h3>
      <div class="pl-posgrid">
        <div><span>Shares</span><b>${fmtN(pos.shares, 0)}</b></div>
        <div><span>Average cost</span><b>${fmtPrice(pos.avg, c.currency)}</b></div>
        <div><span>Market value</span><b>${fmtPrice(pos.valueLocal, c.currency, 0)}</b></div>
        <div><span>P&amp;L</span><b class="${cls(pos.pnl)}">${fmtPrice(pos.pnl, c.currency, 0)} · ${signP(pos.pnlPct)}</b></div>
      </div>
      <table class="pl-tab"><thead><tr><th>Date</th><th class="r">Shares</th><th class="r">Price</th></tr></thead><tbody>
        ${pos.tranches.map((x, i) => `<tr><td>${x.d}</td><td class="r">${fmtN(x.sh, 0)}</td><td class="r">${fmtPrice(x.px, c.currency)}</td>
          <td class="r"><button class="mini-btn" data-pos-del="${i}">remove</button></td></tr>`).join("")}
      </tbody></table>
      <div class="pl-acts">
        <button class="mini-btn" data-pos-trim="${pos.trimmed ? "0" : "1"}">${pos.trimmed ? "undo trim" : "mark first target trimmed"}</button>
        <button class="mini-btn danger" data-pos-close="1">close position</button>
      </div>
    </div>` : "";

    const nextN = pos ? Math.min((pos.tranches.length || 0) + 1, p.tranches.length) : 1;
    const sugg = p.size.byTranche[nextN - 1];

    return `<div class="card pl-hero pl-${p.status.tone}">
        <div class="pl-hero-top">
          <div>
            <h3>What to do now</h3>
            <div class="pl-status">${planStatusChip(p, true)}</div>
          </div>
          <div class="pl-hero-px"><span>price</span><b>${fmtPrice(p.price, c.currency)}</b></div>
        </div>
        <p class="dg-p">${L({ it: p.status.detailIt, en: p.status.detailEn })}</p>
        ${p.blocks.length ? `<ul class="pl-blocks">${p.blocks.map(b => `<li>${L(b)}</li>`).join("")}</ul>` : ""}
      </div>

      <div class="card">
        <h3>Price and levels</h3>
        <div class="card-sub">Three years of weekly bars. The band is the buy zone, split into ${p.tranches.length} tranches; the lines are the first target and the invalidation level.</div>
        ${planChart(p, s)}
        ${p.tech ? `<div class="pl-tech">
          <div><span>40-week average</span><b>${fmtPrice(p.tech.ma40, c.currency)}</b></div>
          <div><span>From 52-week high</span><b class="${cls(p.tech.dd)}">${signP(p.tech.dd)}</b></div>
          <div><span>Weekly volatility (ATR)</span><b>${fmtP(p.tech.atrPct, 1)}</b></div>
          <div><span>6-month move</span><b class="${cls(p.tech.mom6)}">${signP(p.tech.mom6)}</b></div>
          <div><span>vs its market</span><b class="${cls(p.tech.rs)}">${signP(p.tech.rs)}</b></div>
          <div><span>Trend</span><b>${{ up: "rising", repair: "bottoming", down: "still falling" }[p.tech.trend]}</b></div>
        </div>` : `<div class="empty-note">No price history: run <code>python3 build/prices.py</code>.</div>`}
      </div>

      <div class="card">
        <h3>The plan</h3>
        <div class="card-sub">Every level below comes from the valuation you already see in the other sections, not from a separate model. Horizon: ${p.horizon.months} months — ${L(p.horizon)}.</div>
        ${planLevels(p)}
        ${p.anchors.length ? `<ul class="pl-notes">${p.anchors.map(a => `<li>${L(a)}</li>`).join("")}</ul>` : ""}
        ${p.bearNote ? `<ul class="pl-notes"><li>Bear-case fair value ${fmtPrice(p.bear, c.currency)}: ${L(p.bearNote)}</li></ul>` : ""}
      </div>

      <div class="card">
        <h3>Margin of safety: ${fmtP(p.mos, 0)}</h3>
        <div class="card-sub">How far below fair value buying starts, and why exactly that far.</div>
        <ul class="pl-mos">${mos}</ul>
      </div>

      <div class="card">
        <h3>What would end this position</h3>
        <div class="card-sub">Declared in advance, so the decision to sell isn't taken while the price is moving.</div>
        <ul class="pl-inval">${p.invalidation.map(i => `<li>${L(i)}</li>`).join("")}</ul>
      </div>

      ${posBox}

      <div class="card pl-log">
        <h3>${pos ? "Add a tranche" : "Record an entry"}</h3>
        <div class="card-sub">Records what you actually bought. It stays in this browser and never enters the model or the track record.</div>
        <div class="pl-form">
          <label>Date<input type="date" id="plDate" value="${new Date().toISOString().slice(0, 10)}"></label>
          <label>Shares<input type="number" id="plSh" min="0" step="1" value="${Math.round(sugg.shares) || ""}"></label>
          <label>Price<input type="number" id="plPx" min="0" step="0.01" value="${isFinite(p.price) ? p.price.toFixed(2) : ""}"></label>
          <button class="btn-primary" id="plAdd">Record</button>
        </div>
      </div>

      <p class="pl-disc">A rules engine, not investment advice: every level is arithmetic applied to the parameters you set${ctx.stance.missing ? "" : ` and to the current macro reading (${L(ctx.stance.stance)})`}. It updates on its own when the data change.</p>`;
  }

  // ---------- vista d'insieme ----------
  function renderPlan() {
    const box = $("#planBody");
    if (!box) return;
    if (!window.Plan || !window.TQ_PRICES) {
      box.innerHTML = `<div class="empty-note">Price history missing: run <code>python3 build/prices.py</code>, then reload.</div>`;
      return;
    }
    const ctx = planContext();
    const plans = getTickers().map(t => { try { return planFor(t); } catch (e) { return null; } }).filter(Boolean);
    const positions = openPositions();
    const alloc = Plan.allocate(plans, PREFS, positions);
    const upd = $("#planUpd");
    if (upd) upd.textContent = `${plans.length} companies · ${window.TQ_PRICES.generatedAt ? window.TQ_PRICES.generatedAt.slice(0, 10) : ""}`;

    const st = ctx.stance;
    const acting = Plan.sortPlans(plans.filter(p => ["buy", "confirm"].includes(p.status.key)));
    const waiting = Plan.sortPlans(plans.filter(p => p.ok && p.status.key === "wait"))
      .sort((a, b) => (b.zone.high / b.price) - (a.zone.high / a.price));
    const held = plans.filter(p => position(p.key));

    // ---- riquadro macro: quanto capitale tenere esposto ----
    const exposure = `<div class="card pl-expo pb-${st.stance.color}">
      <h3>How much to have invested</h3>
      <div class="pl-expo-head">
        <span class="pb-stance">${L(st.stance)}</span>
        <span class="pb-buy">${window.TQ_LANG === "it" ? st.stance.buyIt : st.stance.buyEn}</span>
      </div>
      <div class="pl-expo-grid">
        <div><span>Target exposure</span><b>${fmtPrice(alloc.budget, "EUR", 0)}</b><i>${fmtP(alloc.expo, 0)} of ${fmtPrice(PREFS.capital, "EUR", 0)}</i></div>
        <div><span>Already invested</span><b>${fmtPrice(alloc.held, "EUR", 0)}</b><i>${held.length} open position${held.length === 1 ? "" : "s"}</i></div>
        <div><span>Free to deploy</span><b>${fmtPrice(alloc.budget - alloc.held, "EUR", 0)}</b><i>before today's candidates</i></div>
        <div><span>Today's list would use</span><b>${fmtPrice(alloc.used, "EUR", 0)}</b><i>${alloc.rows.filter(r => r.fits).length} of ${alloc.rows.length} candidates fit</i></div>
        <div><span>Risk per position</span><b>${fmtPrice(PREFS.capital * PREFS.riskPct, "EUR", 0)}</b><i>${fmtP(PREFS.riskPct, 1)} of capital</i></div>
      </div>
      <p class="pl-expo-note">The macro reading doesn't pick stocks: it sets how much of the capital is at work at all. That is the only lever here that acts on the whole portfolio instead of one position at a time.</p>
    </div>`;

    // ---- parametri ----
    const num = (id, lab, v, step, sub) =>
      `<label class="pp-f"><span>${lab}</span><input type="number" id="${id}" value="${v}" step="${step}" min="0"><i>${sub || ""}</i></label>`;
    const params = `<div class="card pl-params">
      <h3>Your parameters</h3>
      <div class="card-sub">Every level in this view is a consequence of these numbers. Change one and the whole plan recalculates.</div>
      <div class="pp-grid">
        ${num("ppCapital", "Capital", PREFS.capital, 1000, "the base for sizing")}
        ${num("ppRisk", "Risk per position", (PREFS.riskPct * 100).toFixed(2), 0.25, "% of capital lost if the stop is hit")}
        ${num("ppMaxW", "Max weight", (PREFS.maxWeight * 100).toFixed(0), 1, "% of capital in one name")}
        ${num("ppMinR", "Minimum rating", PREFS.minRating, 0.5, "below this, no new position")}
        ${num("ppMinU", "Minimum upside", (PREFS.minUpside * 100).toFixed(0), 5, "% versus fair value")}
        ${num("ppMinRR", "Minimum reward/risk", PREFS.minRR, 0.1, "below this the plan says no")}
        ${num("ppMos", "Base margin of safety", (PREFS.mosBase * 100).toFixed(0), 1, "% before the adjustments")}
        ${num("ppTrim", "Trim at first target", (PREFS.trim1 * 100).toFixed(0), 5, "% of the position")}
      </div>
      <div class="pp-acts"><button class="btn-ghost" id="ppReset">Back to defaults</button></div>
    </div>`;

    // ---- tabella ----
    const rowFor = (p, extra) => {
      const c = COMPANIES[p.key];
      const a = alloc.rows.find(r => r.plan === p);
      return `<tr class="pl-r" data-go="${p.key}">
        <td class="pl-t">${logoTile(p.key, c, "pl-logo")}<div><b>${p.ticker}</b><i>${c.name}</i></div></td>
        <td class="r">${fmtN(p.rating, 1)}</td>
        <td class="r">${fmtPrice(p.price, p.currency)}</td>
        <td class="r">${fmtPrice(p.zone.low, p.currency)} – ${fmtPrice(p.zone.high, p.currency)}</td>
        <td class="r neg">${fmtPrice(p.stop.price, p.currency)}</td>
        <td class="r pos">${fmtPrice(p.targets.t1.price, p.currency)}</td>
        <td class="r">${fmtN(p.rr, 1)}×</td>
        <td class="r">${extra === "alloc" && a ? fmtPrice(a.value, "EUR", 0) + (a.partial ? " *" : "") : fmtP(p.size.weight, 1)}</td>
        <td>${planStatusChip(p)}</td>
      </tr>`;
    };
    const table = (rows, head) => rows.length ? `<div class="pl-tabwrap"><table class="pl-table">
        <thead><tr><th>Company</th><th class="r">Rating</th><th class="r">Price</th><th class="r">Buy zone</th>
        <th class="r">Stop</th><th class="r">Target</th><th class="r">R/R</th><th class="r">${head}</th><th>Action</th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : "";

    const heldBox = held.length ? `<div class="card">
      <h3>Open positions</h3>
      <div class="card-sub">What the plan says about what you already own, in priority order: protect first, take profit second, add last.</div>
      <div class="pl-tabwrap"><table class="pl-table">
        <thead><tr><th>Company</th><th class="r">Shares</th><th class="r">Average cost</th><th class="r">Price</th>
        <th class="r">P&amp;L</th><th class="r">Stop</th><th class="r">Target</th><th>Action</th></tr></thead>
        <tbody>${Plan.sortPlans(held).map(p => {
          const o = position(p.key), c = COMPANIES[p.key];
          return `<tr class="pl-r" data-go="${p.key}">
            <td class="pl-t">${logoTile(p.key, c, "pl-logo")}<div><b>${p.ticker}</b><i>${c.name}</i></div></td>
            <td class="r">${fmtN(o.shares, 0)}</td><td class="r">${fmtPrice(o.avg, p.currency)}</td>
            <td class="r">${fmtPrice(p.price, p.currency)}</td>
            <td class="r ${cls(o.pnl)}">${signP(o.pnlPct)}</td>
            <td class="r neg">${p.stop ? fmtPrice(p.stop.price, p.currency) : "—"}</td>
            <td class="r pos">${p.targets ? fmtPrice(p.targets.t1.price, p.currency) : "—"}</td>
            <td>${planStatusChip(p)}</td></tr>`;
        }).join("")}</tbody></table></div>
    </div>` : "";

    box.innerHTML = `
      <div class="card pl-intro">
        <h3>From "is it cheap?" to "what do I do?"</h3>
        <div class="card-sub">Aequm values a company: it says whether the price is below or above what the business is worth. This view turns that into an executable plan — where to buy, in how many steps, with what size, where the thesis breaks and where to take profit. Horizon ${planContext().horizon.months} months: ${L(planContext().horizon)}. Nothing here is a recommendation; it is arithmetic on the parameters below.</div>
      </div>
      ${exposure}
      ${heldBox}
      <div class="card">
        <h3>Ready now${acting.length ? ` · ${acting.length}` : ""}</h3>
        <div class="card-sub">Price inside the buy zone. Those marked "awaiting confirmation" are cheap but still falling: the plan holds until the decline stops. The size column shows what fits in the remaining room, "*" means a partial fill.</div>
        ${table(acting.map(p => rowFor(p, "alloc")).join(""), "Size") ||
          `<div class="empty-note">No company is in its buy zone today. That is a result, not an error: it means nothing is cheap enough versus what the model thinks it is worth.</div>`}
      </div>
      <div class="card">
        <h3>Closest to the zone${waiting.length ? ` · ${waiting.length}` : ""}</h3>
        <div class="card-sub">They pass every filter but the price hasn't fallen enough to cover the margin of safety yet. Sorted by how little is missing.</div>
        ${table(waiting.slice(0, 15).map(p => rowFor(p)).join(""), "Weight")}
      </div>
      ${params}
      <div class="card">
        <h3>How the levels are built</h3>
        <ul class="tr-meth">
          <li><b>The anchor is value, the chart is only timing.</b> The buy zone is the fair value from the three valuation methods, less a margin of safety. Moving averages and supports only decide <i>when</i> to enter that zone, never <i>whether</i> a stock is worth owning.</li>
          <li><b>The margin of safety is not fixed.</b> It widens with the stock's own volatility, with a hostile macro backdrop and with a low rating; it narrows on quality. Its components are listed on each company's page.</li>
          <li><b>Never above the market.</b> When a stock is so cheap that the value-derived level sits above the current price, the zone re-anchors to the price: nobody pays more than what is being asked.</li>
          <li><b>Buying happens in tranches.</b> No valuation model finds the low. Three staged entries make the average cost an average instead of a bet on one day.</li>
          <li><b>The stop is thesis invalidation.</b> On a one-year horizon a tight stop is hit by noise. It sits below the 20-week low and 1.5 ATR below the last tranche, and is joined by three fundamental invalidations: rating, liquidity, target.</li>
          <li><b>Size comes from risk, not from conviction alone.</b> The same amount is risked on every position; a wider stop therefore means fewer shares. Conviction and the macro reading only cut that size, never raise it.</li>
          <li><b>The horizon is measured, not chosen.</b> When the track record is long enough it decides which horizon the rating actually predicts. Until then the default is used and said out loud.</li>
        </ul>
      </div>`;
  }

  // interazioni della vista Piano
  const planBodyEl = $("#planBody");
  if (planBodyEl) {
    planBodyEl.addEventListener("click", e => {
      const go = e.target.closest("tr[data-go]");
      if (go) { selectCompany(go.dataset.go); activateSection("piano"); return; }
      if (e.target.id === "ppReset") {
        PREFS = Object.assign({}, Plan.DEFAULTS);
        savePrefs(); renderPlan();
      }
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
  }

  // interazioni del registro posizioni (dentro la scheda società)
  function planSectionClick(e) {
    if (!current) return;
    const t = current.company._key;
    if (e.target.id === "plAdd") {
      const d = $("#plDate").value, sh = parseFloat($("#plSh").value), px = parseFloat($("#plPx").value);
      if (!d || !isFinite(sh) || sh <= 0 || !isFinite(px) || px <= 0) return;
      POS[t] = POS[t] || { tranches: [] };
      POS[t].tranches.push({ d, sh, px });
      POS[t].tranches.sort((a, b) => a.d.localeCompare(b.d));
      savePos(); refreshPlanSection();
      return;
    }
    const del = e.target.closest("[data-pos-del]");
    if (del && POS[t]) {
      POS[t].tranches.splice(+del.dataset.posDel, 1);
      if (!POS[t].tranches.length) delete POS[t];
      savePos(); refreshPlanSection();
      return;
    }
    const trim = e.target.closest("[data-pos-trim]");
    if (trim && POS[t]) { POS[t].trimmed = trim.dataset.posTrim === "1"; savePos(); refreshPlanSection(); return; }
    const close = e.target.closest("[data-pos-close]");
    if (close && POS[t]) { delete POS[t]; savePos(); refreshPlanSection(); }
  }
  function refreshPlanSection() {
    if (!current) return;
    // il MutationObserver di i18n.js traduce da solo il DOM appena inserito
    const sec = $("#sec-piano");
    if (sec) sec.innerHTML = secPlan(current);
  }

  // ---- Navigazione: sidebar a sinistra ----
  const VIEWS = ["landing", "allstocks", "plan", "track", "macro", "dashboard"];
  function showView(name) {
    VIEWS.forEach(v => { const elv = $("#" + v); if (elv) elv.classList.toggle("hidden", v !== name); });
    document.querySelectorAll("#sideNav button").forEach(b =>
      b.classList.toggle("active", b.dataset.view === name));
    if (name === "allstocks") { renderAll(); const s = $("#allSearch"); if (s) s.focus(); }
    if (name === "plan") renderPlan();
    if (name === "track") renderTrack();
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
    if (["allstocks", "track", "macro"].includes(h)) return showView(h);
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
    add("piano", secPlan(D));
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
    planSectionClick(e);                       // registro delle posizioni (sezione Piano)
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
