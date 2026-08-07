/* ============================================================
   Aequm — Boot loader
   Carica i dati reali generati da build/build.py. Due sorgenti:
   1) js/companies-data.js  → window.TQ_DATA  (funziona anche via file://,
      cioè aprendo index.html con doppio click)
   2) data/companies.json   → via fetch (quando il sito è servito da un
      server locale o da GitHub Pages)
   Se nessuna è disponibile, restano i 6 titoli dimostrativi di js/data.js.

   Stesso schema per lo storico del track record (build/track.js):
   js/track-data.js → window.TQ_TRACK, oppure data/track.json via fetch.
   ============================================================ */
(async () => {
  const setNote = txt => {
    document.querySelectorAll(".hero-note, .side-note").forEach(n => { n.textContent = txt; });
  };
  const apply = raw => {
    const companies = raw && raw.companies ? raw.companies : raw;
    if (!companies || typeof companies !== "object" || !Object.keys(companies).length) return false;
    Object.keys(COMPANIES).forEach(k => delete COMPANIES[k]);
    Object.assign(COMPANIES, companies);
    const when = raw && raw.generatedAt ? new Date(raw.generatedAt) : null;
    const n = Object.keys(companies).length;
    const loc = window.TQ_LOCALE || "it-IT";
    // la fonte la dichiara il file dei dati (Yahoo Finance o Financial Modeling Prep)
    const src = (raw && raw.source) || "Financial Modeling Prep";
    setNote(`${n.toLocaleString(loc)} companies · real data${when ? " updated on " + when.toLocaleDateString(loc) : ""} (${src}, values in millions).`);
    return true;
  };

  let loaded = false;
  // 1) dati incorporati (file://)
  if (window.TQ_DATA) loaded = apply(window.TQ_DATA);
  // 2) fetch del JSON (http/https)
  if (!loaded) {
    try {
      const res = await fetch("data/companies.json", { cache: "no-store" });
      if (res.ok) loaded = apply(await res.json());
    } catch (e) { /* file:// blocca fetch: si usano i dati incorporati o demo */ }
  }

  // storico del track record: se non è incorporato si prova il JSON.
  // Assente = la vista mostra lo stato "in accumulo", non un errore.
  if (!window.TQ_TRACK) {
    try {
      const res = await fetch("data/track.json", { cache: "no-store" });
      if (res.ok) window.TQ_TRACK = await res.json();
    } catch (e) { /* idem */ }
  }

  // storico settimanale dei prezzi (build/prices.py): serve al Piano operativo
  // per zone, supporti e volatilità. Assente = il Piano lo dichiara e resta
  // sulla sola valutazione, il resto del sito non se ne accorge.
  if (!window.TQ_PRICES) {
    try {
      const res = await fetch("data/prices.json", { cache: "no-store" });
      if (res.ok) window.TQ_PRICES = await res.json();
    } catch (e) { /* idem */ }
  }

  if (window.TQ_init) window.TQ_init();
})();
