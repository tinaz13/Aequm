/* ============================================================
   TINAZ QUANT — UI
   ============================================================ */

(() => {
  const $ = s => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // ---------- formatters ----------
  const fmtN = (v, dec = 0) => !isFinite(v) ? "n.d." : v.toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const fmtM = v => !isFinite(v) ? "n.d." : fmtN(v, Math.abs(v) < 100 ? 1 : 0);
  const fmtP = (v, dec = 1) => !isFinite(v) ? "n.d." : (v * 100).toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + "%";
  const fmtX = (v, dec = 1) => !isFinite(v) ? "n.d." : fmtN(v, dec) + "x";
  const fmtPrice = (v, cur) => !isFinite(v) ? "n.d." : (cur === "EUR" ? "€ " : "$ ") + fmtN(v, 2);
  const cls = v => !isFinite(v) ? "muted" : v >= 0 ? "pos" : "neg";
  const signP = v => !isFinite(v) ? "n.d." : (v >= 0 ? "+" : "") + fmtP(v);

  let current = null;
  let boardSort = "rating", featuredDir = "best", allSort = "rating", allQuery = "";
  let wlSortSel = "rating", newsFilterSel = "all";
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
    const b = $("#watchCount");
    if (b) b.textContent = WATCH.size ? String(WATCH.size) : "";
  };
  function toggleWatch(t) {
    WATCH.has(t) ? WATCH.delete(t) : WATCH.add(t);
    saveWatch();
    renderBoard(); renderAll(); renderWatchlist();
    if (current) updateCoWatch();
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
  function renderAll() {
    const grid = $("#allGrid");
    let list = sortBy(computeList(), allSort);
    const q = allQuery.trim().toLowerCase();
    if (q) list = list.filter(x =>
      x.t.toLowerCase().includes(q) || x.c.name.toLowerCase().includes(q) || (x.c.sector || "").toLowerCase().includes(q));
    const countEl = $("#allCount");
    if (countEl) countEl.textContent = `${list.length} ${list.length === 1 ? "azienda" : "aziende"}`;
    const noMedal = allSort === "az";
    grid.innerHTML = list.length
      ? list.map((x, i) => cardHTML(x, i + 1, noMedal)).join("")
      : `<div class="empty-note">Nessuna azienda trovata.</div>`;
  }

  // ---- Watchlist: pagina dei preferiti ----
  function renderWatchlist() {
    const grid = $("#wlGrid");
    if (!grid) return;
    const list = sortBy(computeList().filter(x => WATCH.has(x.t)), wlSortSel);
    const countEl = $("#wlCount");
    if (countEl) countEl.textContent = `${list.length} ${list.length === 1 ? "azienda" : "aziende"}`;
    grid.innerHTML = list.length
      ? list.map(cardHTML).join("")
      : `<div class="empty-note">La tua watchlist è vuota.<br>Tocca la stella ☆ su un'azienda per salvarla qui.</div>`;
  }

  // ---- News: dalla pipeline dati (endpoint FMP a pagamento) ----
  function renderNews() {
    const box = $("#newsList");
    if (!box) return;
    const NEWS = window.TQ_NEWS || {};
    let items = [];
    for (const [t, arr] of Object.entries(NEWS)) {
      if (newsFilterSel === "watchlist" && !WATCH.has(t)) continue;
      const c = COMPANIES[t];
      for (const n of (arr || [])) items.push({ ...n, t, cname: c ? c.name : t, c1: c ? c.color1 : "#0a84ff", c2: c ? c.color2 : "#5e5ce6" });
    }
    items.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    items = items.slice(0, 80);
    const countEl = $("#newsCount");
    if (countEl) countEl.textContent = items.length ? `${items.length} notizie` : "";
    if (!items.length) {
      const empty = Object.keys(NEWS).length === 0;
      box.innerHTML = `<div class="empty-note">${empty
        ? "Le news dei titoli su FMP richiedono il piano a pagamento.<br>Quando attiverai il piano, verranno scaricate automaticamente a ogni aggiornamento dati e appariranno qui."
        : "Nessuna notizia per il filtro selezionato."}</div>`;
      return;
    }
    box.innerHTML = items.map(n => `
      <a class="news-item" href="${n.url}" target="_blank" rel="noopener noreferrer">
        <div class="ni-logo" style="background:linear-gradient(135deg,${n.c1},${n.c2})">${n.t[0]}</div>
        <div class="ni-body">
          <div class="ni-meta"><b>${n.t}</b> · ${n.cname}${n.site ? " · " + n.site : ""}${n.date ? " · " + n.date.replace("T", " ") : ""}</div>
          <div class="ni-title">${n.title}</div>
          ${n.text ? `<div class="ni-text">${n.text}…</div>` : ""}
        </div>
      </a>`).join("");
  }

  // ---- Navigazione: sidebar a sinistra ----
  const VIEWS = ["landing", "allstocks", "watchlist", "news", "dashboard"];
  function showView(name) {
    VIEWS.forEach(v => { const elv = $("#" + v); if (elv) elv.classList.toggle("hidden", v !== name); });
    document.querySelectorAll("#sideNav button").forEach(b =>
      b.classList.toggle("active", b.dataset.view === name));
    if (name === "allstocks") { renderAll(); const s = $("#allSearch"); if (s) s.focus(); }
    if (name === "watchlist") renderWatchlist();
    if (name === "news") renderNews();
    window.scrollTo({ top: 0 });
  }
  $("#sideNav").addEventListener("click", e => {
    const b = e.target.closest("button[data-view]");
    if (b) showView(b.dataset.view);
  });
  $("#brandHome").addEventListener("click", () => showView("landing"));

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
  $("#boardGrid").addEventListener("click", gridClick);
  $("#allGrid").addEventListener("click", gridClick);
  $("#wlGrid").addEventListener("click", gridClick);

  $("#boardSort").addEventListener("click", e => {
    const b = e.target.closest("button[data-sort]"); if (!b) return;
    boardSort = b.dataset.sort;
    $("#boardSort").querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderBoard();
  });
  $("#boardDir").addEventListener("click", e => {
    const b = e.target.closest("button[data-dir]"); if (!b) return;
    featuredDir = b.dataset.dir;
    $("#boardDir").querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderBoard();
  });
  $("#allSort").addEventListener("click", e => {
    const b = e.target.closest("button[data-sort]"); if (!b) return;
    allSort = b.dataset.sort;
    $("#allSort").querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderAll();
  });
  $("#allSearch").addEventListener("input", e => { allQuery = e.target.value; renderAll(); });
  $("#wlSort").addEventListener("click", e => {
    const b = e.target.closest("button[data-sort]"); if (!b) return;
    wlSortSel = b.dataset.sort;
    $("#wlSort").querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderWatchlist();
  });
  $("#newsFilter").addEventListener("click", e => {
    const b = e.target.closest("button[data-nf]"); if (!b) return;
    newsFilterSel = b.dataset.nf;
    $("#newsFilter").querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
    renderNews();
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

  // ============================================================
  // SVG chart helpers
  // ============================================================
  function barChart(labels, series, opts = {}) {
    // series: [{name, data, color}]
    const W = 640, H = 240, padL = 54, padB = 26, padT = 12;
    const all = series.flatMap(s => s.data).filter(isFinite);
    const maxV = Math.max(...all, 0), minV = Math.min(...all, 0);
    const span = (maxV - minV) || 1;
    const y = v => padT + (H - padT - padB) * (1 - (v - minV) / span);
    const n = labels.length, groupW = (W - padL - 10) / n;
    const bw = Math.min(26, (groupW - 12) / series.length);
    let bars = "", grid = "", xlab = "";
    // gridlines
    for (let i = 0; i <= 4; i++) {
      const v = minV + span * i / 4, yy = y(v);
      grid += `<line x1="${padL}" y1="${yy}" x2="${W - 6}" y2="${yy}" stroke="rgba(255,255,255,0.06)"/>` +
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
    return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${opts.aria || 'Grafico a barre'}">${grid}${bars}${xlab}</svg><div class="legend">${legend}${opts.estFrom != null ? '<span class="li"><span class="sw" style="background:rgba(255,255,255,0.35)"></span>anni di stima (trasparenti)</span>' : ""}</div></div>`;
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
  function tbl(head, rows) {
    const thead = `<thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead>`;
    const tbody = `<tbody>${rows.map(r => {
      if (r.section) return `<tr class="row-section"><td colspan="${head.length}">${r.section}</td></tr>`;
      const c = r.cls || "";
      return `<tr class="${c}">${r.cells.map((x, i) => `<td class="${r.cellCls && r.cellCls[i] ? r.cellCls[i] : ""}">${x}</td>`).join("")}</tr>`;
    }).join("")}</tbody>`;
    return `<div class="tbl-wrap"><table class="tbl">${thead}${tbody}</table></div>`;
  }

  const scoreColor = (v, max) => {
    const t = v / max;
    return t >= 0.72 ? "rgba(48,209,88,0.18); color:#30d158" : t >= 0.45 ? "rgba(255,214,10,0.15); color:#ffd60a" : "rgba(255,69,58,0.16); color:#ff453a";
  };
  const pill = (txt, v, max) => `<span class="score-pill" style="background:${scoreColor(v, max)}">${txt}</span>`;

  // ============================================================
  // Company rendering
  // ============================================================
  function selectCompany(t) {
    const c = COMPANIES[t];
    if (!c) return;
    current = Engine.computeAll(c, getOv(t));
    current.company._key = t;          // chiave del dizionario (per watchlist/override)
    showView("dashboard");
    renderHeader(current);
    updateCoWatch();
    renderSections(current);
    activateSection("sintesi");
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
    logo.textContent = c.ticker[0];
    logo.style.background = `linear-gradient(135deg, ${c.color1}, ${c.color2})`;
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
    const rowN = (label, arr, fmt = fmtM, extra = ["", ""]) => ({
      cells: [label, ...arr.map((v, i) => fmt(v)), ...extra],
      cellCls: ["row-head", "", "", "", "est", "est", "est", "", ""],
    });
    const rowP = (label, arr, colored = false) => ({
      cells: [label, ...arr.map(v => fmtP(v)), "", ""],
      cls: "row-sub",
      cellCls: ["", ...arr.map(v => colored ? cls(v) : ""), "", ""],
    });

    const ce = tbl(head, [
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

    const sp = tbl(head, [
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

    const rf = tbl(head, [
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

    const cred = tbl(head, [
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

    const mkt = tbl(head, [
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
        ${barChart(yl, [{ name: "FCFF", data: d.fcff, color: "#0a84ff" }], { estFrom: 0, aria: "FCFF per anno" })}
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
      <div class="grid-2">
        <div class="card"><h3>Sensitivity — WACC × g (Gordon)</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e crescita perpetua (colonne)</div>${heat(d.sensGordon, d.gRange, v => fmtP(v, 2), "WACC \\ g")}</div>
        <div class="card"><h3>Sensitivity — WACC × multiplo di uscita</h3><div class="card-sub">Prezzo per azione al variare di WACC (righe) e EV/Ebitda di uscita (colonne)</div>${heat(d.sensExit, d.mRange, v => fmtX(v, 0), "WACC \\ EV/Ebitda")}</div>
      </div>`;
  }

  // ============================================================
  // Esposto al boot loader: chiamato dopo il caricamento di data/companies.json
  window.TQ_init = () => { saveWatch(); renderBoard(); };
})();
