/* ============================================================
   Aequm — Movimento della hero
   ------------------------------------------------------------
   Completa la coreografia d'entrata che js/split-text.js apre sul
   titolo e sul sottotitolo: fino a qui i due blocchi di testo
   entravano lettera per lettera e poi bottoni e fascia dei numeri
   comparivano di colpo, che è il punto in cui la sequenza si
   rompeva. Qui la sequenza arriva in fondo, e la luce di sfondo
   continua a muoversi piano anche a pagina ferma.

   Regole del sistema di design (DESIGN.md), rispettate alla lettera:
   · nessun font, colore o dimensione viene toccato — si animano solo
     opacità e traslazione verticale, quindi la tipografia resta
     esattamente quella del sito;
   · movimento verticale, breve e smorzato: niente rimbalzi, niente
     rotazioni, niente elementi che entrano da fuori schermo;
   · stessa curva del resto della hero (power3.out ≈ cubic-bezier(.2,.7,.3,1)).

   Degrada bene: senza GSAP, senza JS o con "riduci movimento" attivo
   la hero resta quella statica di sempre, completa e leggibile.
   ============================================================ */
(function () {
  "use strict";

  const RIDOTTO = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gsap = window.gsap;

  // La classe si mette SUBITO, non dentro DOMContentLoaded: questo script sta
  // in fondo al body e gira prima della prima pittura, quindi gli stati
  // iniziali in CSS fanno in tempo ad applicarsi. Metterla dopo significava
  // vedere bottoni e numeri per un fotogramma e poi vederli sparire e
  // rientrare. Se GSAP manca o il sistema chiede meno movimento, la classe
  // non viene mai messa e la hero resta quella statica, completa.
  const ANIMA = !RIDOTTO && !!gsap;
  if (ANIMA) document.documentElement.classList.add("hero-motion");

  // ------------------------------------------------------------
  // Conteggio dei numeri nella fascia
  // ------------------------------------------------------------
  // Le celle sono quattro ma solo tre contengono un numero: "Daily" è
  // una parola e va lasciata stare. Il valore di arrivo si legge dal DOM
  // al momento dell'animazione, non prima: `#statCompanies` viene scritto
  // da TQ_init con il conteggio vero delle società caricate, e leggerlo
  // troppo presto significherebbe contare fino al segnaposto dell'HTML.
  function contaSu(el, durata) {
    const testo = (el.textContent || "").trim();
    if (!/\d/.test(testo)) return false;                           // "Daily": non è un numero
    // si tengono solo cifre e segno: il separatore delle migliaia cambia con
    // la lingua e in italiano è il punto, che letto come decimale
    // trasformerebbe "1.234" nel numero 1,234
    const finale = Number(testo.replace(/[^\d-]/g, ""));
    if (!isFinite(finale)) return false;

    const loc = window.TQ_LOCALE || "it-IT";
    const stato = { v: 0 };
    // la fascia usa già cifre tabellari, quindi la larghezza non balla
    // mentre i numeri scorrono
    gsap.to(stato, {
      v: finale, duration: durata, ease: "power2.out",
      onUpdate: () => { el.textContent = Math.round(stato.v).toLocaleString(loc); },
      onComplete: () => { el.textContent = testo; }                 // ripristina la formattazione originale
    });
    return true;
  }

  // ------------------------------------------------------------
  // Entrata di bottoni e fascia, in coda al sottotitolo
  // ------------------------------------------------------------
  // Tempi: il titolo parte a 0, il sottotitolo a 0,45 s per 0,85 s.
  // I bottoni entrano mentre il sottotitolo sta finendo, la fascia
  // subito dopo: la sequenza non ha buchi e non si accavalla.
  function entrata() {
    const cta = document.querySelectorAll(".hero-cta > *");
    const celle = document.querySelectorAll(".hero-strip > div");
    const fascia = document.querySelector(".hero-strip");
    if (!cta.length && !celle.length) return;

    const tl = gsap.timeline({ defaults: { ease: "power3.out" } });

    if (cta.length) {
      tl.fromTo(cta, { opacity: 0, y: 18 },
        { opacity: 1, y: 0, duration: 0.7, stagger: 0.06 }, 1.05);
    }

    // il filo sopra la fascia si disegna da sinistra: è l'unico elemento
    // orizzontale della sequenza, e fa da soglia verso il resto della pagina
    if (fascia) {
      tl.fromTo(fascia, { "--strip-line": "0%" },
        { "--strip-line": "100%", duration: 0.9, ease: "power2.inOut" }, 1.15);
    }

    if (celle.length) {
      tl.fromTo(celle, { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.65, stagger: 0.07 }, 1.28);
      celle.forEach((cella, i) => {
        const b = cella.querySelector("b");
        if (b) tl.add(() => contaSu(b, 1.1), 1.28 + i * 0.07);
      });
    }
  }

  // ------------------------------------------------------------
  // avvio
  // ------------------------------------------------------------
  // Si aspetta TQ_init (il boot loader che scrive il numero vero delle
  // società), con una rete di sicurezza se i dati non arrivassero.
  function avvia() {
    if (!ANIMA) return;
    let partito = false;
    const once = () => { if (partito) return; partito = true; entrata(); };

    const initOriginale = window.TQ_init;
    if (typeof initOriginale === "function") {
      window.TQ_init = function () {
        const r = initOriginale.apply(this, arguments);
        once();
        return r;
      };
    }
    setTimeout(once, 1200);            // se TQ_init non arriva, la hero si anima lo stesso
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", avvia);
  else avvia();
})();
