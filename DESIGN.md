# Aequm - Design System

Documento di riferimento per l'identità visiva. Ogni scelta di colore, tipografia
o motion nel repo deve derivare da qui. Se una modifica non è coperta da questo
file, si aggiorna il file prima di scrivere il CSS.

Stack: HTML/CSS/JS vanilla, nessun framework, nessun bundler. Il sito deve
continuare ad aprirsi via `file://` con doppio clic. Ogni scelta qui dentro
rispetta questo vincolo.

---

## 1. Direzione

Aequm non è una landing page di startup. È uno strumento di valutazione azionaria.
L'identità deve venire dal mondo a cui appartiene: terminali finanziari, tabelle
di multipli, output di modelli, non dal repertorio decorativo del web moderno.

**Principio guida:** il numero è il protagonista. Tutto il resto (bordi, sfondi,
animazioni) esiste solo per rendere i numeri leggibili e confrontabili.

**Tesi della hero:** la cosa più caratteristica del prodotto è una valutazione
vera. La hero mostra il modello che gira su un titolo reale, con fair value,
prezzo corrente e upside implicito. Non un claim generico sopra uno sfondo
animato.

---

## 2. Cosa si toglie

Rimozioni non negoziabili, in ordine di impatto.

| Elemento | File | Motivo |
|---|---|---|
| Fluido WebGL di sfondo | `js/liquid-ether.js`, three.js r150 | Componente riconoscibile come generato, ~600KB di libreria, zero relazione con il prodotto |
| Entrata lettera per lettera del titolo | GSAP SplitText | Effetto da template, distrae dal contenuto |
| Accenti `--blue` / `--indigo` come colore primario | `styles.css:2-22` | Palette Apple system, nessuna identità |
| Font di sistema come unica scelta tipografica | `--font` in `:root` | Nessuna personalità, aspetto di default |
| Colori hardcoded fuori dai token | ~20 occorrenze in `rgba()` e gradienti | Rendono impossibile cambiare tema in modo coerente |
| Gradienti decorativi e glow | vari | Firma visiva dei template AI |

Three.js e SplitText escono da `js/vendor/`. GSAP core + ScrollTrigger restano,
ma con l'uso ridotto descritto in §6.

---

## 3. Colore

Sistema a due livelli: primitive e semantici. I componenti usano solo i
semantici, mai le primitive dirette.

### Primitive

```css
:root {
  /* Superfici: nero con leggera dominante fredda, non nero puro */
  --ink-900: #08090b;   /* pagina */
  --ink-800: #0f1114;   /* superficie elevata, card, header sticky */
  --ink-700: #16191d;   /* riga tabella alternata, hover */
  --ink-600: #21252b;   /* bordo forte, divisori di sezione */
  --ink-500: #2c3138;   /* hairline 1px */

  /* Testo: bianco caldo, mai #fff puro */
  --paper-100: #e9e7e2;
  --paper-300: #a2a7ad;
  --paper-500: #6b7076;
  --paper-700: #454a50;

  /* Segnale: ambra da fosforo CRT, unico accento primario */
  --signal-400: #f0b45a;
  --signal-500: #e0993a;
  --signal-600: #b8762a;

  /* Dati direzionali: desaturati, mai colori accesi */
  --up-500: #4f9d6b;
  --down-500: #c25a4e;
  --flat-500: var(--paper-500);
}
```

### Semantici

```css
:root {
  --bg: var(--ink-900);
  --bg-elev: var(--ink-800);
  --bg-row: var(--ink-700);
  --rule: var(--ink-500);
  --rule-strong: var(--ink-600);

  --text: var(--paper-100);
  --text-2: var(--paper-300);
  --text-3: var(--paper-500);
  --text-disabled: var(--paper-700);

  --accent: var(--signal-500);
  --accent-hover: var(--signal-400);
  --focus: var(--signal-400);

  --pos: var(--up-500);
  --neg: var(--down-500);
  --neutral: var(--flat-500);
}
```

### Regole

- Un solo accento. L'ambra si usa per: link, focus ring, valore in evidenza
  nella hero, bordo dell'elemento attivo. Nient'altro.
- Verde e rosso si usano **solo** su variazioni numeriche e delta, mai su
  pulsanti, badge o stati generici.
- Nessun gradiente. Se serve separare due superfici si usa un bordo da 1px,
  non una sfumatura.
- Nessun `box-shadow` colorato o diffuso. L'unica ombra ammessa è
  `0 1px 0 var(--rule)` per gli header sticky.
- Opacità: mai sotto `0.55` sul testo. Se un testo deve essere secondario si usa
  `--text-2`, non `opacity`.

---

## 4. Tipografia

Tre ruoli, due famiglie. IBM Plex, scelta per lineage diretto con il mondo dei
terminali e per la qualità delle cifre nella variante mono.

```css
:root {
  --font-display: "IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif;
  --font-body:    "IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono:    "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace;
}
```

### Vincolo `file://`

Chrome blocca il caricamento dei font via `file://` per CORS, anche se il `.woff2`
è nella stessa cartella. Due opzioni, in ordine di preferenza:

1. **Base64 inline**: converti i `.woff2` (solo i pesi 400, 500, 600 di Plex Sans
   e 400, 500 di Plex Mono) e incorporali in `@font-face` dentro un
   `css/fonts.css` dedicato. Aggiunge peso al CSS ma funziona ovunque, anche
   offline e con doppio clic.
2. **Fallback grazioso**: `@font-face` con file locali e lo stack di sistema come
   fallback. Via `http://` vedi Plex, via `file://` in Chrome vedi i font di
   sistema. Accettabile solo se `file://` è un caso d'uso secondario.

Non usare Google Fonts via CDN: rompe l'apertura offline.

### Scala

Base 16px, rapporto 1.25, tracking negativo che cresce con la dimensione.

| Ruolo | Size | Weight | Tracking | Line-height |
|---|---|---|---|---|
| `--t-display` | 3.25rem | 600 | -0.03em | 1.05 |
| `--t-h1` | 2.25rem | 600 | -0.025em | 1.15 |
| `--t-h2` | 1.5rem | 600 | -0.02em | 1.25 |
| `--t-h3` | 1.125rem | 500 | -0.01em | 1.35 |
| `--t-body` | 1rem | 400 | 0 | 1.6 |
| `--t-small` | 0.875rem | 400 | 0 | 1.5 |
| `--t-label` | 0.75rem | 500 | 0.08em | 1.2 |
| `--t-data` | 0.9375rem | 400 | 0 | 1.4 |

`--t-label` è sempre maiuscolo, in `--font-mono`, colore `--text-3`. Si usa per
intestazioni di colonna, eyebrow di sezione, unità di misura.

### Firma tipografica

**Ogni cifra del sito è in `--font-mono` con `font-variant-numeric: tabular-nums`.**
Vale nelle tabelle, nella hero, dentro i paragrafi, nelle etichette. È la regola
che distingue uno strumento finanziario da un sito qualunque, e va applicata
senza eccezioni.

```css
.num, td[data-type="num"], .metric-value {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-feature-settings: "zero" 1; /* zero barrato, disambigua da O */
}
```

---

## 5. Layout e densità

Griglia a 12 colonne, gutter 24px, contenuto massimo 1200px. Le viste dati
possono andare full-width fino a 1600px.

Scala di spaziatura a step di 4px: `4 8 12 16 24 32 48 64 96`. Nessun valore
fuori scala.

### Densità

Le viste dati sono dense. Un terminale finanziario reale mostra molte righe in
poco spazio e usa peso e allineamento per la gerarchia, non i box.

- Riga di tabella: `padding: 6px 12px`, altezza 32px.
- Numeri allineati a destra, etichette a sinistra, sempre.
- Separatore tra righe: `border-bottom: 1px solid var(--rule)`. Niente zebra
  striping colorato, niente card annidate.
- Card: solo dove raggruppano concetti diversi, mai come contenitore di una
  singola metrica. `padding: 24px`, `border: 1px solid var(--rule)`,
  `background: var(--bg-elev)`.

### Raggi

```css
--radius-sm: 2px;  /* input, badge, celle */
--radius-md: 4px;  /* card, pannelli */
```

Nessun raggio sopra i 4px. I raggi larghi sono il tell visivo più immediato dei
template generati.

---

## 6. Motion

Un solo momento orchestrato, il resto invisibile.

### Momento firma

Al caricamento della hero, la tabella di valutazione si compone: le righe
appaiono in sequenza dall'alto (stagger 40ms, opacity 0 a 1, translateY 4px a 0)
e i valori numerici si risolvono contando fino alla cifra finale in 600ms con
easing `cubic-bezier(0.16, 1, 0.3, 1)`. Il fair value in ambra si risolve per
ultimo. Durata totale sotto 1.2s. Succede una volta sola, non si ripete allo
scroll.

Questo è l'unico uso di GSAP. ScrollTrigger si può tenere solo se serve a
sospendere l'animazione finché la sezione non è visibile.

### Tutto il resto

- Transizioni di stato (hover, focus, active): `120ms ease-out`. Mai oltre 150ms.
- Nessun fade-in allo scroll, nessun elemento che entra da sotto, nessun parallax.
- Nessuna animazione infinita o ambientale.
- Curva unica per le micro-interazioni: `cubic-bezier(0.4, 0, 0.2, 1)`.

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

I numeri della hero, con reduced motion attivo, appaiono già al valore finale.

---

## 7. Copy

- Frasi dichiarative, presente indicativo, minuscolo dopo la prima lettera.
- Il verbo dice cosa succede: "Calcola il fair value", non "Scopri il potere di
  Aequm".
- Nessun superlativo, nessun aggettivo di vendita ("potente", "rivoluzionario",
  "senza sforzo"). Se una frase potrebbe stare sulla landing di un SaaS
  qualunque, va riscritta.
- Le unità e le date si scrivono per esteso e in modo coerente: `EUR`, non `€`
  nelle tabelle; `2026-03-31` nei dati, `31 mar 2026` nel testo.
- Stati vuoti: dicono cosa fare, non si scusano. "Nessun titolo in watchlist.
  Cerca un ticker per iniziare."
- Errori: dicono cosa è successo e come si risolve. "Dati non disponibili per
  questo ticker. Verifica il simbolo o riprova tra qualche minuto."

---

## 8. Qualità minima

Non è un extra, è la soglia di partenza.

- Responsive fino a 375px. Le tabelle larghe scrollano orizzontalmente dentro un
  contenitore, non si comprimono.
- Focus visibile su ogni elemento interattivo:
  `outline: 2px solid var(--focus); outline-offset: 2px`.
- Contrasto minimo 4.5:1 sul testo, 3:1 su bordi e icone.
- `prefers-reduced-motion` rispettato ovunque.
- Nessun testo dentro immagini.

---

## 9. Ordine di esecuzione

1. Commit dello stato attuale.
2. Rimozione di `js/liquid-ether.js`, three.js e SplitText da `index.html` e da
   `js/vendor/`. Verifica che la hero regga senza sfondo animato.
3. Sostituzione del blocco `:root` con primitive e semantici di §3.
4. Sostituzione dei ~20 colori hardcoded con i token corrispondenti.
5. Caricamento dei font e applicazione della scala di §4.
6. Applicazione della regola cifre mono in tutto il sito.
7. Revisione di densità e raggi nelle viste dati.
8. Ricostruzione del momento hero di §6.

I passi 2, 3 e 6 da soli cambiano la percezione del sito più di tutti gli altri
messi insieme.
