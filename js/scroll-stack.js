/* ============================================================
   Aequm — ScrollStack (porting vanilla di ScrollStack di React Bits)
   ------------------------------------------------------------
   Le schede si impilano una sull'altra man mano che si scorre: ognuna
   si aggancia in cima, rimpicciolisce e sfuoca mentre le successive le
   passano davanti.

   DUE SCOSTAMENTI DALL'ORIGINALE, entrambi voluti:

   1) Niente Lenis. L'originale monta uno smooth-scroll che prende il
      controllo dello scorrimento dell'INTERA pagina: qui entrerebbe in
      conflitto con GSAP ScrollTrigger, già usato da js/split-text.js,
      e aggiungerebbe una dipendenza a un sito che non ha build step.
      L'effetto non ne ha bisogno: è tutto guidato dalla posizione di
      scroll, che si legge nativamente.

   2) Scroll della finestra invece del contenitore interno. L'originale
      di default crea un'area con una sua barra di scorrimento, annidata
      nella pagina: scomoda dentro un sito. Qui le schede si impilano
      scorrendo normalmente.

   Con prefers-reduced-motion l'effetto non parte e le schede restano
   una sotto l'altra, leggibili.
   ============================================================ */

(function (root) {
  "use strict";

  const DEFAULTS = {
    itemDistance: 88,          // spazio verticale fra una scheda e l'altra
    itemScale: 0.015,          // quanto ogni scheda resta più grande della precedente
    itemStackDistance: 22,     // sfalsamento delle schede impilate
    stackPosition: "18%",      // a che altezza dello schermo si aggancia la pila
    scaleEndPosition: "8%",    // dove finisce la riduzione di scala
    baseScale: 0.86,           // scala della scheda più in fondo
    rotationAmount: 0,
    blurAmount: 0,
    maxBlur: 4,                // tetto allo sfocato: con molte schede sarebbe illeggibile
  };

  const pct = (v, h) => (typeof v === "string" && v.includes("%"))
    ? (parseFloat(v) / 100) * h : parseFloat(v);

  const progress = (v, start, end) =>
    v < start ? 0 : v > end ? 1 : (v - start) / (end - start);

  function create(rootEl, options) {
    if (!rootEl) return null;
    const o = Object.assign({}, DEFAULTS, options || {});
    const cards = Array.from(rootEl.querySelectorAll(".scroll-stack-card"));
    if (!cards.length) return null;

    const endEl = rootEl.querySelector(".scroll-stack-end");
    // L'effetto si spegne quando non ha senso: con "riduci movimento", e su
    // schermo stretto, dove le schede diventano alte e impilarne undici
    // costringerebbe a uno scorrimento interminabile.
    const mq = window.matchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce), (max-width: 760px)")
      : { matches: false, addEventListener: null };

    // la scala massima della scheda in cima non deve superare 1: con molte
    // schede baseScale + n·itemScale sfonderebbe, ingrandendole invece di
    // impilarle
    const span = o.baseScale + (cards.length - 1) * o.itemScale;
    const itemScale = span > 1 ? (1 - o.baseScale) / Math.max(1, cards.length - 1) : o.itemScale;

    function dress(on) {
      cards.forEach((card, i) => {
        card.style.marginBottom = (on && i < cards.length - 1) ? o.itemDistance + "px" : "";
        card.style.transformOrigin = on ? "top center" : "";
        card.style.backfaceVisibility = on ? "hidden" : "";
        card.style.zIndex = on ? String(i + 1) : "";
        if (!on) { card.style.transform = ""; card.style.filter = ""; }
      });
      rootEl.classList.toggle("stack-on", on);
    }

    // le posizioni si misurano una volta e si rimisurano al resize:
    // leggerle a ogni frame costringerebbe il browser a ricalcolare il
    // layout 60 volte al secondo
    let tops = [], endTop = 0, ticking = false, alive = true;
    const last = new Map();

    function measure() {
      const y = window.scrollY;
      tops = cards.map(c => c.getBoundingClientRect().top + y);
      endTop = endEl ? endEl.getBoundingClientRect().top + y : 0;
    }

    function apply() {
      ticking = false;
      // niente da fare se l'effetto è spento o la sezione non è a schermo
      // (cambio vista: da nascosta le misure varrebbero zero)
      if (!alive || mq.matches || rootEl.offsetParent === null) return;
      const scrollTop = window.scrollY;
      const vh = window.innerHeight;
      const stackPx = pct(o.stackPosition, vh);
      const endPx = pct(o.scaleEndPosition, vh);
      const pinEnd = endTop - vh / 2;

      // indice della scheda attualmente in cima alla pila: serve per lo sfocato
      let topIndex = 0;
      for (let j = 0; j < cards.length; j++) {
        if (scrollTop >= tops[j] - stackPx - o.itemStackDistance * j) topIndex = j;
      }

      for (let i = 0; i < cards.length; i++) {
        const cardTop = tops[i];
        const pinStart = cardTop - stackPx - o.itemStackDistance * i;
        const p = progress(scrollTop, pinStart, cardTop - endPx);
        const target = o.baseScale + i * itemScale;
        const scale = 1 - p * (1 - target);
        const rotation = o.rotationAmount ? i * o.rotationAmount * p : 0;

        let blur = 0;
        if (o.blurAmount && i < topIndex) {
          blur = Math.min(o.maxBlur, (topIndex - i) * o.blurAmount);
        }

        let translateY = 0;
        if (scrollTop >= pinStart && scrollTop <= pinEnd) {
          translateY = scrollTop - cardTop + stackPx + o.itemStackDistance * i;
        } else if (scrollTop > pinEnd) {
          translateY = pinEnd - cardTop + stackPx + o.itemStackDistance * i;
        }

        const next = {
          y: Math.round(translateY * 100) / 100,
          s: Math.round(scale * 1000) / 1000,
          r: Math.round(rotation * 100) / 100,
          b: Math.round(blur * 100) / 100,
        };
        const prev = last.get(i);
        // si tocca il DOM solo quando cambia davvero qualcosa di visibile
        if (prev && Math.abs(prev.y - next.y) < 0.1 && Math.abs(prev.s - next.s) < 0.001 &&
            Math.abs(prev.r - next.r) < 0.1 && Math.abs(prev.b - next.b) < 0.1) continue;

        cards[i].style.transform =
          `translate3d(0, ${next.y}px, 0) scale(${next.s})` + (next.r ? ` rotate(${next.r}deg)` : "");
        cards[i].style.filter = next.b > 0 ? `blur(${next.b}px)` : "";
        last.set(i, next);
      }
    }

    function onScroll() {
      if (!ticking) { ticking = true; requestAnimationFrame(apply); }
    }
    function onResize() {
      dress(!mq.matches);
      if (mq.matches) return;
      measure(); last.clear(); apply();
    }

    onResize();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    // i tipi web e le immagini possono cambiare l'altezza dopo il primo calcolo
    window.addEventListener("load", onResize);
    if (mq.addEventListener) mq.addEventListener("change", onResize);
    // la sezione cambia dimensione anche quando si torna sulla Home da
    // un'altra vista, o quando la sidebar si comprime: il ResizeObserver
    // intercetta entrambi i casi, che un listener di resize non vedrebbe
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    if (ro) ro.observe(rootEl);

    return {
      update: onResize,
      destroy() {
        alive = false;
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onResize);
        window.removeEventListener("load", onResize);
        if (mq.removeEventListener) mq.removeEventListener("change", onResize);
        if (ro) ro.disconnect();
        dress(false);
      },
    };
  }

  root.ScrollStack = { create, DEFAULTS };

  // ---- avvio sulle undici analisi della home ----
  // blurAmount basso e con tetto: con undici schede uno sfocato che cresce
  // senza limite renderebbe illeggibile il fondo della pila
  function boot() {
    const el = document.getElementById("anStack");
    if (!el || el.dataset.stacked) return;
    el.dataset.stacked = "1";
    // l'istanza resta raggiungibile: serve a rimisurare se il layout cambia
    // (cambio vista, sidebar richiusa) e per poterla ispezionare
    el._scrollStack = create(el, { blurAmount: 0.7, maxBlur: 3.5 });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof window !== "undefined" ? window : globalThis);
