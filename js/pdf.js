/* ============================================================
   Aequm — Generatore PDF minimo
   ------------------------------------------------------------
   Scrive un PDF valido a mano, senza librerie. Serve perché il
   report è un documento di solo testo: bastano i font standard
   (Helvetica e Helvetica-Bold), che ogni lettore PDF possiede già,
   quindi non c'è nulla da incorporare e il file esce sui 10 KB.

   Perché non una libreria: jsPDF + html2canvas pesano ~550 KB e
   rasterizzano il testo, rendendolo non selezionabile. Qui il testo
   resta vero testo, si può cercare e copiare, e il sito non
   acquisisce dipendenze.

   Limiti dichiarati: solo Helvetica, solo caratteri rappresentabili
   in WinAnsi (l'alfabeto latino occidentale), niente immagini.
   ============================================================ */

(function (root) {
  "use strict";

  // ---------- metriche dei font standard (AFM, unità/1000) ----------
  // Larghezze dei caratteri 32-126; senza queste non si può andare a capo
  // nel punto giusto, perché Helvetica è proporzionale.
  const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,
    667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,
    278,278,278,469,556,333,
    556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,
    334,260,334,584];
  const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,
    722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,
    333,278,333,584,556,333,
    556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,
    389,280,389,584];
  // caratteri oltre il 127 effettivamente usati dal report (codice WinAnsi → larghezza)
  const HI_REG = { 128:556, 145:222, 146:222, 147:333, 148:333, 149:350, 150:556, 151:1000,
                   160:278, 163:556, 165:556, 176:400, 183:278, 215:584 };
  const HI_BOLD = { 128:556, 145:278, 146:278, 147:500, 148:500, 149:350, 150:556, 151:1000,
                    160:278, 163:556, 165:556, 176:400, 183:278, 215:584 };

  // Unicode → byte WinAnsi. Ciò che non è mappabile viene reso con un
  // equivalente ASCII: meglio un trattino di un glifo mancante.
  const UNI = {
    0x20AC:128, 0x2018:145, 0x2019:146, 0x201C:147, 0x201D:148, 0x2022:149,
    0x2013:150, 0x2014:151, 0x00A3:163, 0x00A5:165, 0x00B0:176, 0x00B7:183, 0x00D7:215,
    0x2212:45,  // meno tipografico → trattino
    0x2192:62,  // freccia → ">"
    0x00A0:32, 0x2026:46,
  };

  function toWinAnsi(str) {
    let out = "";
    for (const ch of String(str)) {
      const cp = ch.codePointAt(0);
      if (cp < 256 && !(cp >= 127 && cp <= 159)) out += String.fromCharCode(cp);
      else if (UNI[cp] != null) out += String.fromCharCode(UNI[cp]);
      else out += "?";
    }
    return out;
  }

  function charWidth(code, bold) {
    if (code >= 32 && code <= 126) return (bold ? W_BOLD : W_REG)[code - 32];
    const hi = (bold ? HI_BOLD : HI_REG)[code];
    return hi != null ? hi : 556;
  }
  // larghezza di una stringa GIÀ convertita in WinAnsi, al corpo dato
  function widthOf(s, size, bold, tracking) {
    let w = 0;
    for (let i = 0; i < s.length; i++) w += charWidth(s.charCodeAt(i), bold);
    return w * size / 1000 + (tracking || 0) * s.length;
  }

  // stringa letterale PDF: parentesi e backslash vanno protette,
  // i byte alti scritti in ottale
  function esc(s) {
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i], code = s.charCodeAt(i);
      if (c === "(" || c === ")" || c === "\\") out += "\\" + c;
      else if (code < 32 || code > 126) out += "\\" + code.toString(8).padStart(3, "0");
      else out += c;
    }
    return out;
  }

  const A4 = { w: 595.28, h: 841.89 };

  function doc(opts) {
    const o = opts || {};
    const W = o.width || A4.w, H = o.height || A4.h;
    const mx = o.marginX != null ? o.marginX : 46;
    const mtop = o.marginTop != null ? o.marginTop : 44;
    const mbot = o.marginBottom != null ? o.marginBottom : 46;
    const maxW = W - mx * 2;

    const pages = [];
    let buf = "", y = mtop;                 // y misurata dall'ALTO

    const newPage = () => { if (buf) pages.push(buf); buf = ""; y = mtop; };

    const api = {};
    const rgb = c => c ? `${c[0]} ${c[1]} ${c[2]}` : "0 0 0";

    // spazio verticale residuo prima di dover cambiare pagina
    const room = () => H - mbot - y;
    const need = h => { if (h > room()) newPage(); };

    api.gap = h => { y += h; return api; };
    api.y = () => y;
    // serve per comporre due blocchi sulla stessa riga (es. nome a sinistra
    // e rating a destra): si scrive il primo, si torna indietro, si scrive
    // il secondo, poi ci si posiziona sotto il più alto dei due
    api.setY = v => { y = v; return api; };

    api.rule = (o2) => {
      const c = (o2 || {}), thick = c.thickness || 0.6;
      need(thick + 2);
      buf += `${rgb(c.color || [0.12, 0.12, 0.14])} RG ${thick} w ${mx} ${H - y} m ${W - mx} ${H - y} l S\n`;
      y += thick;
      return api;
    };

    // ---------- testo ----------
    // runs: [{t, b?:bold, c?:[r,g,b]}] · opzioni: size, leading, align
    // ("left" | "right" | "center" | "justify"), tracking, color, indent
    api.text = function (runs, o2) {
      const c = o2 || {};
      const size = c.size || 9.6;
      const leading = c.leading || size * 1.45;
      const align = c.align || "left";
      const tracking = c.tracking || 0;
      const indent = c.indent || 0;
      const width = (c.width != null ? c.width : maxW) - indent;
      const baseColor = c.color || [0.07, 0.07, 0.08];
      const list = Array.isArray(runs) ? runs : [{ t: String(runs) }];

      // 1) tokenizzazione in parole, conservando corsivo/grassetto e colore
      const words = [];
      for (const r of list) {
        const txt = toWinAnsi(r.t);
        const parts = txt.split(/(\s+)/);
        for (const p of parts) {
          if (!p) continue;
          if (/^\s+$/.test(p)) { if (words.length) words[words.length - 1].sp = true; continue; }
          words.push({ t: p, b: !!r.b, c: r.c || baseColor, sp: false,
                       w: widthOf(p, size, !!r.b, tracking) });
        }
      }
      if (!words.length) return api;
      const spaceW = w => widthOf(" ", size, w.b, tracking);

      // 2) composizione delle righe (greedy: sufficiente per un testo continuo)
      const lines = [];
      let cur = [], curW = 0;
      for (const w of words) {
        const add = (cur.length ? spaceW(cur[cur.length - 1]) : 0) + w.w;
        if (cur.length && curW + add > width) { lines.push({ ws: cur, w: curW }); cur = []; curW = 0; }
        curW += (cur.length ? spaceW(cur[cur.length - 1]) : 0) + w.w;
        cur.push(w);
      }
      if (cur.length) lines.push({ ws: cur, w: curW });

      // 3) resa, con salto pagina quando la riga non ci sta più
      lines.forEach((ln, i) => {
        need(leading);
        y += size;                                   // y punta alla baseline
        const last = i === lines.length - 1;
        let gapExtra = 0, x = mx + indent;
        if (align === "justify" && !last && ln.ws.length > 1) {
          gapExtra = (width - ln.w) / (ln.ws.length - 1);
        } else if (align === "right") x = mx + width - ln.w + indent;
        else if (align === "center") x = mx + indent + (width - ln.w) / 2;

        let curFont = null, curCol = null;
        buf += "BT\n";
        if (tracking) buf += `${tracking} Tc\n`;
        for (let k = 0; k < ln.ws.length; k++) {
          const w = ln.ws[k];
          const f = w.b ? "/F2" : "/F1";
          if (f !== curFont) { buf += `${f} ${size} Tf\n`; curFont = f; }
          const col = rgb(w.c);
          if (col !== curCol) { buf += `${col} rg\n`; curCol = col; }
          buf += `1 0 0 1 ${x.toFixed(2)} ${(H - y).toFixed(2)} Tm (${esc(w.t)}) Tj\n`;
          x += w.w + spaceW(w) + gapExtra;
        }
        if (tracking) buf += "0 Tc\n";
        buf += "ET\n";
        y += leading - size;
      });
      y += c.after || 0;
      return api;
    };

    // colonnine label/valore della fascetta di testata
    api.columns = function (cols, o2) {
      const c = o2 || {};
      const labSize = c.labelSize || 6.6, valSize = c.valueSize || 10;
      need(labSize + valSize + 8);
      const colW = maxW / cols.length;
      const y0 = y;
      cols.forEach((col, i) => {
        y = y0;
        const x = mx + colW * i;
        api.text([{ t: col.label }], { size: labSize, leading: labSize * 1.3, tracking: 0.55,
          color: [0.42, 0.42, 0.44], width: colW - 6, indent: x - mx });
        y += 2.4;
        api.text([{ t: col.value, b: true, c: col.color }], { size: valSize, leading: valSize * 1.2,
          width: colW - 6, indent: x - mx });
      });
      return api;
    };

    api.page = () => { newPage(); return api; };

    // ---------- serializzazione ----------
    api.bytes = function () {
      if (buf) { pages.push(buf); buf = ""; }
      if (!pages.length) pages.push("");
      const objs = [];
      const nPages = pages.length;
      const kids = [];
      // 1 catalogo · 2 pages · 3..: per ogni pagina un oggetto Page + uno stream
      for (let i = 0; i < nPages; i++) kids.push(`${3 + i * 2} 0 R`);
      objs[1] = `<</Type/Catalog/Pages 2 0 R>>`;
      objs[2] = `<</Type/Pages/Kids[${kids.join(" ")}]/Count ${nPages}>>`;
      const fontA = 3 + nPages * 2, fontB = fontA + 1;
      for (let i = 0; i < nPages; i++) {
        objs[3 + i * 2] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W.toFixed(2)} ${H.toFixed(2)}]` +
          `/Resources<</Font<</F1 ${fontA} 0 R/F2 ${fontB} 0 R>>>>/Contents ${4 + i * 2} 0 R>>`;
        objs[4 + i * 2] = { stream: pages[i] };
      }
      objs[fontA] = `<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>`;
      objs[fontB] = `<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>`;

      let out = "%PDF-1.4\n";
      const offsets = [];
      for (let i = 1; i < objs.length; i++) {
        offsets[i] = out.length;
        const o2 = objs[i];
        out += `${i} 0 obj\n`;
        if (o2 && o2.stream != null) out += `<</Length ${o2.stream.length}>>\nstream\n${o2.stream}endstream\n`;
        else out += o2 + "\n";
        out += "endobj\n";
      }
      const xref = out.length;
      out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
      for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
      out += `trailer\n<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;

      const bytes = new Uint8Array(out.length);
      for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
      return bytes;
    };

    api.blob = () => new Blob([api.bytes()], { type: "application/pdf" });

    api.download = function (filename) {
      const url = URL.createObjectURL(api.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };

    api.W = W; api.H = H; api.mx = mx; api.maxW = maxW;
    return api;
  }

  // Converte l'HTML minimale generato dalla narrativa (<b>, entità) in
  // run tipografici. L'HTML lo produciamo noi: non serve un parser vero.
  function runs(html, base) {
    const out = [];
    const re = /<b>(.*?)<\/b>|([^<]+)/g;
    let m;
    const decode = s => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
                         .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (x, d) => String.fromCodePoint(+d));
    while ((m = re.exec(String(html)))) {
      if (m[1] != null) out.push({ t: decode(m[1]), b: true, c: base });
      else if (m[2]) out.push({ t: decode(m[2]), c: base });
    }
    return out.filter(r => r.t);
  }

  root.PDF = { doc, runs, A4, toWinAnsi, widthOf };
  if (typeof module === "object" && module.exports) module.exports = root.PDF;
})(typeof window !== "undefined" ? window : globalThis);
