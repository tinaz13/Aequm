/* ============================================================
   Aequm — Split Text (entrata lettera per lettera del titolo)
   ------------------------------------------------------------
   Port in JS puro del componente React "SplitText" di React Bits
   (https://reactbits.dev), basato su GSAP + SplitText + ScrollTrigger.
   Il sito è statico e si apre anche via file://: niente bundler,
   quindi GSAP è incluso in locale (js/vendor/) e al posto delle props
   di React si usano gli attributi data-* sull'elemento.

   Differenze volute rispetto all'originale:
   · il testo sta già nell'HTML (niente prop `text`), così resta
     leggibile senza JS e i motori di ricerca lo vedono;
   · a fine animazione lo split viene annullato → il markup torna
     quello originale (testo selezionabile, nessun residuo);
   · i caratteri dentro un testo con gradiente (`background-clip:text`)
     ricevono la loro "fetta" di gradiente, altrimenti spezzarlo in
     span lo renderebbe invisibile o a strisce.
   ============================================================ */
(function () {
  "use strict";

  if (typeof window.gsap === "undefined") return;      // GSAP non caricato: nessuna animazione

  const gsap = window.gsap;
  const ScrollTrigger = window.ScrollTrigger;
  const GSAPSplitText = window.SplitText;
  if (!GSAPSplitText) return;                          // plugin assente: il testo resta statico

  const plugins = [GSAPSplitText];
  if (ScrollTrigger) plugins.push(ScrollTrigger);
  gsap.registerPlugin.apply(gsap, plugins);

  // Si nasconde SUBITO il testo da animare (questo script è in fondo al body,
  // quindi gira prima della prima pittura): evita il lampo di testo statico
  // prima che i font siano pronti. Se GSAP mancasse, sopra si è già usciti e
  // il testo resta normalmente visibile.
  const PENDING = document.querySelectorAll("[data-split]");
  PENDING.forEach(el => { el.style.visibility = "hidden"; });

  const DEFAULTS = {
    delay: 50,            // sfasamento tra un carattere e il successivo (ms)
    duration: 1.25,       // durata della singola animazione (s)
    startDelay: 0,        // attesa prima di partire (s)
    ease: "power3.out",
    splitType: "chars",
    from: { opacity: 0, y: 40 },
    to: { opacity: 1, y: 0 },
    threshold: 0.1,
    rootMargin: "-100px",
    immediate: false,     // true = parte subito (elementi già a schermo)
    onComplete: null
  };

  // ------------------------------------------------------------
  // I caratteri dentro un elemento con gradiente ritagliato sul testo
  // perderebbero il gradiente: a ognuno si assegna la porzione giusta
  // (stessa immagine, dimensionata sul padre e spostata all'offset del
  // carattere) così la sfumatura resta continua sull'intera riga.
  // ------------------------------------------------------------
  function paintGradientSlices(root, targets) {
    const clipped = [];
    targets.forEach(t => {
      const host = t.parentElement && t.parentElement.closest
        ? t.parentElement.closest("[data-grad], .grad-text")
        : null;
      if (host && root.contains(host)) clipped.push([t, host]);
    });
    if (!clipped.length) return;

    const hostBoxes = new Map();
    clipped.forEach(([, host]) => {
      if (!hostBoxes.has(host)) {
        const cs = window.getComputedStyle(host);
        hostBoxes.set(host, { rect: host.getBoundingClientRect(), image: cs.backgroundImage });
      }
    });
    clipped.forEach(([el, host]) => {
      const info = hostBoxes.get(host);
      if (!info || info.image === "none") return;
      const r = el.getBoundingClientRect();
      el.style.backgroundImage = info.image;
      el.style.backgroundSize = info.rect.width + "px " + info.rect.height + "px";
      el.style.backgroundPosition = -(r.left - info.rect.left) + "px " + -(r.top - info.rect.top) + "px";
      el.style.backgroundRepeat = "no-repeat";
      el.style.webkitBackgroundClip = "text";
      el.style.backgroundClip = "text";
      el.style.color = "transparent";
    });
  }

  // ------------------------------------------------------------
  // crea l'animazione su un elemento che contiene già il suo testo
  // ------------------------------------------------------------
  function createSplitText(el, options) {
    if (!el) return null;
    const o = Object.assign({}, DEFAULTS, options || {});
    let split = null;
    let done = false;

    // punto di partenza dello ScrollTrigger, come nel componente originale
    const startPct = (1 - o.threshold) * 100;
    const m = /^(-?\d+(?:\.\d+)?)(px|em|rem|%)?$/.exec(o.rootMargin);
    const value = m ? parseFloat(m[1]) : 0;
    const unit = m ? m[2] || "px" : "px";
    const sign = value === 0 ? "" : (value < 0 ? "-=" + Math.abs(value) + unit : "+=" + value + unit);
    const start = "top " + startPct + "%" + sign;

    const pickTargets = self => {
      let targets;
      if (o.splitType.includes("chars") && self.chars.length) targets = self.chars;
      if (!targets && o.splitType.includes("words") && self.words.length) targets = self.words;
      if (!targets && o.splitType.includes("lines") && self.lines.length) targets = self.lines;
      return targets || self.chars || self.words || self.lines;
    };

    const finish = () => {
      if (done) return;
      done = true;
      // torna al markup originale: niente span residui, testo selezionabile
      try { if (split) split.revert(); } catch (e) { /* già ripristinato */ }
      el.style.removeProperty("visibility");
      if (typeof o.onComplete === "function") o.onComplete();
    };

    split = new GSAPSplitText(el, {
      type: o.splitType,
      smartWrap: true,
      autoSplit: o.splitType === "lines",
      linesClass: "split-line",
      wordsClass: "split-word",
      charsClass: "split-char",
      reduceWhiteSpace: false,
      onSplit: self => {
        const targets = pickTargets(self);
        paintGradientSlices(el, targets);
        const vars = Object.assign({}, o.to, {
          duration: o.duration,
          ease: o.ease,
          delay: o.startDelay,
          stagger: o.delay / 1000,
          force3D: true,
          willChange: "transform, opacity",
          // `lazy:false` scrive subito lo stato iniziale: senza, GSAP rimanda
          // al primo frame e si vedrebbe un lampo di testo già a posto
          lazy: false,
          onComplete: finish
        });
        // la chiave `scrollTrigger` va aggiunta SOLO se serve davvero: passarla
        // a undefined basta a far intervenire il plugin, che congela il tween
        // e non applica nemmeno lo stato iniziale
        if (!o.immediate && ScrollTrigger) {
          vars.scrollTrigger = {
            trigger: el,
            start: start,
            once: true,
            fastScrollEnd: true,
            anticipatePin: 0.4
          };
        }
        return gsap.fromTo(targets, Object.assign({}, o.from), vars);
      }
    });

    return {
      get split() { return split; },
      finish: finish,
      destroy() {
        if (ScrollTrigger) {
          ScrollTrigger.getAll().forEach(st => { if (st.trigger === el) st.kill(); });
        }
        try { if (split) split.revert(); } catch (e) { /* già ripristinato */ }
        split = null;
      }
    };
  }

  window.SplitTextFX = { create: createSplitText };

  // ------------------------------------------------------------
  // avvio automatico su [data-split]
  //   data-split="chars|words|lines"   data-split-delay="ms"
  //   data-split-duration="s"          data-split-start="s"
  //   data-split-ease="power3.out"     data-split-immediate
  // ------------------------------------------------------------
  function num(v, fallback) {
    const n = parseFloat(v);
    return isFinite(n) ? n : fallback;
  }

  function autoMount() {
    const els = document.querySelectorAll("[data-split]");
    if (!els.length) return;

    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {                                   // niente animazione: testo normale
      els.forEach(el => el.style.removeProperty("visibility"));
      return;
    }

    els.forEach(el => {
      if (el.dataset.splitMounted) return;
      el.dataset.splitMounted = "1";
      const d = el.dataset;
      try {
        el.__splitText = createSplitText(el, {
          splitType: d.split || "chars",
          delay: num(d.splitDelay, DEFAULTS.delay),
          duration: num(d.splitDuration, DEFAULTS.duration),
          startDelay: num(d.splitStart, 0),
          ease: d.splitEase || DEFAULTS.ease,
          immediate: d.splitImmediate !== undefined,
          from: { opacity: 0, y: num(d.splitY, 40) },
          to: { opacity: 1, y: 0 }
        });
      } catch (e) {
        // qualunque intoppo: meglio il testo statico che il testo assente
      }
      // lo stato iniziale (opacity 0) è già applicato: si può mostrare
      el.style.removeProperty("visibility");
    });
  }

  // si aspettano i font: dividere prima falserebbe le misure dei caratteri
  function start() {
    let started = false;
    const once = () => { if (!started) { started = true; autoMount(); } };
    if (document.fonts && document.fonts.status !== "loaded") {
      document.fonts.ready.then(once).catch(once);
      setTimeout(once, 2000);           // rete di sicurezza: il testo non resta mai nascosto
    } else {
      once();
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
