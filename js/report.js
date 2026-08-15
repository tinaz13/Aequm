/* ============================================================
   Aequm — Nota di valutazione (PDF)
   ------------------------------------------------------------
   Un documento di prosa, non un cruscotto stampato. Niente
   grafici, niente tabelle, niente colore: un solo inchiostro in
   due intensità, titoli numerati, e sotto ogni titolo un testo
   continuo. La regola che tiene insieme tutto è una sola:

     ogni sezione dice PRIMA che cosa misura e perché, POI che
     cosa ha trovato su questa società.

   L'obiettivo dichiarato è che una persona che non conosce il
   metodo lo capisca leggendo solo questo file, senza aprire il
   sito e senza che nessuno glielo spieghi a voce.

   Il documento è in inglese anche quando il sito è in italiano:
   è una cosa che si allega e si gira a qualcun altro.

   Autonomo per scelta: dipende solo da PDF (js/pdf.js), Engine
   (js/engine.js) e window.TQ_tpEn (js/i18n.js). Chi lo legge non
   deve inseguire funzioni dentro la chiusura di app.js.
   ============================================================ */

(function (root) {
  "use strict";

  // ---------- un solo inchiostro, due intensità ----------
  // Nero neutro per il testo, la stessa tinta schiarita per ciò
  // che è secondario (occhielli, filetti, piede). Nessun secondo
  // colore: su un documento che deve sembrare una nota di ricerca
  // il colore è rumore, e in fotocopia sparisce comunque.
  const INK = [0.10, 0.10, 0.11];
  const SOFT = [0.42, 0.42, 0.44];
  const HAIR = [0.78, 0.78, 0.80];

  // ---------- gabbia ----------
  // Margini larghi: la misura di riga scende a ~450 punti, che a
  // 9,8pt fa circa 80 battute. È la larghezza a cui un testo lungo
  // si legge senza perdere il rigo.
  const PAGE = { marginX: 72, marginTop: 58, marginBottom: 64 };
  const BODY = { size: 9.8, leading: 15.2, align: "justify", color: INK, after: 8 };

  // ---------- numeri, sempre in inglese ----------
  const EN = "en-GB";
  const CUR_SYM = { USD: "$", EUR: "€", GBP: "£", CHF: "CHF", SEK: "SEK",
                    DKK: "DKK", NOK: "NOK", JPY: "¥", GBp: "p" };
  const isNum = v => typeof v === "number" && isFinite(v);
  const n0 = (v, dec = 0) => !isNum(v) ? "n/a"
    : v.toLocaleString(EN, { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const num = v => !isNum(v) ? "n/a" : n0(v, Math.abs(v) < 100 ? 1 : 0);
  const pct = (v, dec = 1) => !isNum(v) ? "n/a" : n0(v * 100, dec) + "%";
  const mult = (v, dec = 1) => !isNum(v) ? "n/a" : n0(v, dec) + "x";
  const price = (v, cur, dec = 2) => !isNum(v) ? "n/a" : (CUR_SYM[cur] || cur || "$") + " " + n0(v, dec);
  const signed = v => !isNum(v) ? "n/a" : (v >= 0 ? "+" : "") + pct(v);
  const tpEn = t => (root.TQ_tpEn ? root.TQ_tpEn(t) : t);

  // "a", "a and b", "a, b and c"
  const list = a => !a.length ? "" : a.length === 1 ? a[0]
    : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  const plural = (k, one, many) => k === 1 ? one : many;

  // i giudizi del motore sono italiani
  const GIU = {
    "Eccellente": "excellent", "Ottimo": "very good", "Buono": "good",
    "Sufficiente": "sufficient", "Insufficiente": "insufficient",
    "Gravemente insufficiente": "severely insufficient", "Grav. insufficiente": "severely insufficient",
    "Soddisfacente": "satisfactory", "Critica": "critical", "Molto buono": "very good",
    "Discreto": "fair", "Debole": "weak", "Rischioso": "risky", "Critico": "critical",
    "Molto solido": "very solid", "Solido": "solid", "Stabile": "stable",
    "Poco stabile": "shaky", "Logoro": "worn", "Pericolante": "precarious",
    "Evitare l'investimento (liquidità critica)": "avoid, liquidity is critical",
  };
  const g = t => GIU[t] || String(t || "").toLowerCase();

  // ---------- nomi inglesi dei driver ----------
  const BUS = {
    paese: "country exposure", crescita: "sector growth", volatilita: "earnings stability",
    stagionalita: "seasonality", concentrazione: "competitive position",
    barriere: "barriers to entry", tecnologia: "technology risk",
    management: "management quality", azionariato: "ownership and access to capital",
    diversificazione: "business diversification",
  };
  const FIN = ["revenue scale", "Ebitda margin", "return on capital employed",
               "interest coverage", "leverage", "cash generation on debt",
               "debt on capital employed"];
  const QUAL = [
    "revenue growth above 25% a year", "a brand or technology that lasts",
    "dependence on a single market, client or supplier", "a five-year beta below 1.3",
    "short interest below 15% of the shares", "the ability to self-fund for three years",
    "cash conversion", "a founder holding at least 5%", "return on equity above 15%",
    "the ESG rating", "five-year total shareholder return", "clarity of disclosure",
  ];

  // ============================================================
  // Impaginazione
  // ============================================================

  // Titolo di sezione: filetto, numero e titolo. `keep` impedisce
  // che un titolo resti orfano in fondo alla pagina con il suo
  // testo che comincia in quella dopo.
  function head(doc, n, title) {
    doc.keep(74).gap(15);
    doc.rule({ thickness: 0.5, color: HAIR }).gap(7);
    doc.text([{ t: n + ".   " + title, b: true }],
      { size: 11, leading: 14, color: INK, after: 6 });
  }

  // Un paragrafo. Il titoletto interno è in linea, in neretto, in
  // testa alla frase: divide il discorso senza aprire elenchi.
  function p(doc, text, o) {
    if (!text) return;
    doc.text(PDF.runs(text), Object.assign({}, BODY, o || {}));
  }

  // ============================================================
  // Il testo: metodo e risultati, sezione per sezione
  // ============================================================
  function build(doc, D) {
    const c = D.company, r = D.r, f = c.fin;
    const cur = c.currency;
    const M = v => num(v) + " " + cur + " mln";
    const y0 = c.years[0], y2 = c.years[2], e2 = c.estYears[2];

    // ---------------------------------------------------------
    head(doc, 1, "What this document is");
    p(doc, "This note is produced by a rules-based model, not by an analyst. Every figure in it is computed from published accounts and market prices by the same set of rules applied to every company covered, and it is recomputed each morning. No number here is entered by hand, no sentence is written for this company alone, and there is no judgement anywhere in the document that is not the output of a rule stated in the document itself.");
    p(doc, "<b>The chain.</b> The rating is built in four steps. First the published accounts are restated into a common form, so that companies reporting under different conventions can be compared at all. Second, two profiles are scored independently: the business profile, which asks how solid the business is in itself, and the financial profile, which asks what the accounts say about its finances. Third, those two profiles are crossed in a fixed matrix, which returns a base rating out of ten. Fourth, three adjustments move that base up or down — liquidity, market quality and valuation — each worth a third of a point. Nothing else enters the final number.");
    p(doc, "<b>How to read what follows.</b> Each section below takes one step of that chain, says first what it measures and why it is in the model, then what it found for this company. The order of the sections is the order of the calculation, so the document can be read from front to back as the model runs.");

    // ---------------------------------------------------------
    head(doc, 2, "How the accounts are restated");
    p(doc, "<b>Why restate at all.</b> Published statements are not directly comparable. Companies classify the same item differently, some report an operating result net of impairments and some do not, and the line called \"cash\" may or may not include securities that could be sold tomorrow. Before anything can be scored, the accounts have to be pushed into one shape.");
    p(doc, "<b>What the model builds.</b> Four quantities carry most of the work. Net capital employed is the money actually tied up in the business, against which returns are measured. The net financial position is gross financial debt less cash and readily liquid short-term investments, which is what leverage is measured on rather than gross debt. Funds from operations is the cash the business generates before movements in working capital, and free cash flow is that figure after working capital and capital expenditure. Dividends and share buybacks are kept on one line, as the method treats both as returns to shareholders, though only dividends are treated as a commitment in the liquidity test in section six.");
    p(doc, "<b>What it found.</b> Revenue in " + y2 + " was " + M(f.revenues[2]) + ", having grown at " + pct(r.cagrRev) + " a year since " + y0 + "; the model's own extrapolation implies " + pct(r.cagrRevFwd) + " a year to " + e2 + ". The Ebitda margin was " + pct(r.ebitdaMargin[2]) + ", the Ebit margin " + pct(r.ebitMargin[2]) + " and the net margin " + pct(r.niMargin[2]) + ". " +
      (D.fp.netCash
        ? "The company holds a net cash position of " + M(-r.pfn[2]) + ", so it owes less than it holds."
        : "Net financial debt stood at " + M(r.pfn[2]) + ", equal to " + mult(r.leverage[2]) + " Ebitda and " + pct(r.pfnCin[2]) + " of capital employed.") +
      " Free cash flow was " + M(r.fcf[2]) + ".");

    // ---------------------------------------------------------
    head(doc, 3, "The business profile");
    p(doc, "<b>What it measures.</b> Ten judgements about the business itself, made without looking at the share price at all. They ask, in order: how much of revenue comes from a single country; how fast the sector it sells into is growing; how erratic its revenue and Ebitda have been; how unevenly they fall across the year; how concentrated its market is and where it sits in it; what stops a new competitor from entering; how quickly its product could be made obsolete; the quality of the people running it; how solid its ownership is and how easily it could raise money; and how much of revenue depends on the single main business.");
    p(doc, "<b>How it is scored.</b> Each driver is scored on its own maximum. Most are worth seven points; competitive position and barriers to entry are worth eleven, because the method weights those two more heavily than the rest. Where a driver genuinely does not apply to a sector the method allows it to be left blank, and the average is then taken over the drivers that remain rather than counting the blank as a zero. The average is rebased onto a seven-point scale and sets the row of the rating matrix.");
    p(doc, businessFindings(D));

    // ---------------------------------------------------------
    head(doc, 4, "The financial profile");
    p(doc, "<b>What it measures.</b> Seven ratios drawn from the restated accounts. Revenue scale asks how big the company is, converted into euro so that companies reporting in different currencies are ranked on one scale. The Ebitda margin asks how much of each unit of sales the business keeps. Return on capital employed asks what the money tied up in the business earns, which is the test of whether growth creates value or destroys it. Interest coverage asks how many times operating cash covers the interest bill. Leverage asks how many years of Ebitda it would take to repay net debt. Cash generation on debt asks how fast free cash flow could actually retire that debt. Debt on capital employed asks how much of the capital running the business is borrowed rather than owned.");
    p(doc, "<b>How it is scored.</b> Each ratio is scored from zero to six against thresholds that are fixed in advance and do not change from company to company or from sector to sector. That is deliberate, and it is what makes the score mean something: a utility and a software company are held to the same bar, so the number says where a company sits on an absolute scale rather than against its own history. Ratios are averaged over the three reported years, except where the method calls for the forecast year instead, which it does for companies growing faster than thirty per cent a year. A company in net cash scores the maximum on the three debt ratios by construction, since there is no net debt for them to measure. The average sets the column of the rating matrix.");
    p(doc, financialFindings(D));

    // ---------------------------------------------------------
    head(doc, 5, "The rating matrix");
    p(doc, "<b>Why a matrix rather than an average.</b> The two profiles are not interchangeable, and averaging them would hide the difference that matters most. A very solid business with strained finances and a fragile business with a clean balance sheet can produce the same average and are not the same investment. The matrix crosses them instead: the business profile picks the row, the financial profile picks the column, and the cell where they meet is the base rating. The grid is fixed and published, so the same pair of profiles always produces the same cell.");
    p(doc, "<b>What it found.</b> A business profile of " + n0(D.bp.media, 2) + " places the company on the row the method calls " + g(D.matrix.matrix[D.matrix.rowIdx].label) + ", and a financial profile of " + n0(D.fp.media, 2) + " places it in the column the method calls " + g(String(D.matrix.cols[D.matrix.colIdx]).replace(/\s*\(.*\)$/, "")) + ". The cell is " + D.matrix.cell + ", worth " + n0(D.synth.matrixScore, 2) + " out of ten. That is the base score, before the three adjustments described in the sections that follow.");

    // ---------------------------------------------------------
    head(doc, 6, "Liquidity");
    p(doc, "<b>What it measures.</b> Whether the money to meet the commitments falling due over the next twelve to eighteen months is actually there. This is kept deliberately separate from the leverage ratios above, because the two answer different questions. Leverage asks how much debt there is; liquidity asks whether it comes due before the cash arrives. A company can carry modest debt and fail this test if the maturities are close, and carry heavy debt and pass it comfortably.");
    p(doc, "<b>How it is scored.</b> Sources are cash on the balance sheet, short-term financial investments where they can reasonably be liquidated at their carrying value, expected free cash flow where it is positive, undrawn committed credit lines, and any announced capital increase or asset disposal. Uses are short-term financial debt, expected free cash flow where it is negative, announced dividends, and any announced asset purchase. Sources divided by uses gives the cover ratio: at or above 1.40 the method calls it excellent and adds a notch; 1.20 is satisfactory and 1.10 adequate, both leaving the rating unchanged; below 1.10 costs a notch; and below 0.80 the method stops rating the company and says the investment should be avoided, whatever the valuation looks like.");
    p(doc, "<b>A limit worth stating.</b> Undrawn committed lines, announced disposals, announced capital increases and announced acquisitions are not in the financial statements. They live in the notes to the accounts and in company announcements, and no market data provider publishes them as structured figures. The model therefore carries them at zero unless they are entered by hand, which makes the cover ratio conservative rather than optimistic: a company with a large unused credit facility will look tighter here than it is.");
    p(doc, liquidityFindings(D));

    // ---------------------------------------------------------
    head(doc, 7, "Market quality");
    p(doc, "<b>What it measures.</b> Twelve questions about the stock rather than about the business: whether growth is fast enough to matter, whether the brand or technology lasts, whether the company depends on one market or one customer, how the share price moves against the market, how heavily it is sold short, whether it can fund itself without returning to shareholders, how much of its profit converts into cash, whether a founder still owns a meaningful stake, what it earns on equity, how it is rated on environmental and social measures, what it has returned to shareholders over five years, and how clearly it explains itself.");
    p(doc, "<b>How it is scored.</b> Each question carries a small weight, positive or negative, and the twelve are summed. That sum is divided by three before it touches the rating. The division is the point: these are the softest judgements in the model, several of them resting on measures that are proxies rather than facts, and the method deliberately limits how far they can move the verdict. Where a question cannot be answered from public machine-readable data — the ESG rating is the clearest case, and short interest outside the United States is another — the model answers it neutrally rather than guessing, and the neutral answer is visible on the site.");
    p(doc, qualityFindings(D));

    // ---------------------------------------------------------
    head(doc, 8, "Valuation");
    p(doc, "<b>What it measures.</b> Everything above describes the company. This is the only part of the model that looks at what the company costs. Three methods are attempted independently. Historical multiples value the share by applying the multiples the market has itself paid for this company over the past five and three years to the figures expected next year. Peer regression values it against comparable companies drawn from the covered universe, relating what the market pays to the profitability actually delivered. The discounted cash flow values it from the cash the business is expected to produce, discounted at its own cost of capital.");
    p(doc, "<b>The relevance test.</b> Each method is tested before it is allowed to count. A multiple built on a loss-making year means nothing; a peer regression with too few genuinely comparable companies means little; a discounted cash flow on a company whose cash flows are negative throughout the forecast is arithmetic without content. A method that fails its test is dropped rather than averaged in, and the reason is stated. Only the survivors form the target price, which is their simple average.");
    p(doc, "<b>How the gap becomes a notch.</b> The distance between that target and today's price is scored on a fixed scale. Below minus ten per cent the model takes two notches off; between minus ten and zero, one. Between zero and plus twenty per cent nothing happens, on the view that a modest discount is well inside the error of any valuation model and should not be treated as a signal. Between twenty and thirty-five per cent the model adds a notch, and above thirty-five per cent two.");
    p(doc, valuationFindings(D));

    // ---------------------------------------------------------
    head(doc, 9, "The cost of capital and the discounted cash flow");
    p(doc, "<b>Why the discount rate is set out in full.</b> A discounted cash flow is only as good as the rate that discounts it, and a change of a percentage point there usually moves the answer further than any plausible change to the forecast. The rate is therefore built in the open. A sector beta is stripped of the debt of the companies that produced it, relevered on this company's own ratio of debt to equity, and turned into a cost of equity. The cost of debt is taken from what the company actually pays, and reduced for the tax relief on interest. The two are then weighted by how much of the company's capital each represents.");
    p(doc, "<b>How the cash flows are valued.</b> Ten years of free cash flow to the firm are discounted at that rate. What happens after year ten is handled twice over, because no single assumption about it deserves to be trusted: once by assuming the cash flows grow forever at a modest rate, and once by assuming the business is sold at a multiple of its Ebitda. The two answers are averaged. Where they diverge widely, that divergence is itself the finding.");
    p(doc, waccFindings(D));

    // ---------------------------------------------------------
    head(doc, 10, "What would change the verdict");
    p(doc, triggerFindings(D));

    // ---------------------------------------------------------
    head(doc, 11, "Data, method and limits");
    p(doc, "<b>Where the figures come from.</b> Accounts, share prices and share counts are taken from " + ((root.TQ_DATA && root.TQ_DATA.source) || "a public market data source") + " and rebuilt daily. Statements are as currently reported rather than as reported at the time, so a restatement changes history here as it does in the accounts themselves. Peers are drawn from the companies this model already covers, not from the whole market, which means a company in a thinly covered sector is compared against fewer and less similar businesses than one in a crowded sector.");
    p(doc, "<b>What the forecast years are.</b> The three forecast years are the model's own extrapolation from the reported accounts and from what analyst estimates are available through the data source. They are not a consensus, they are not guidance, and they carry no more authority than the assumptions printed in section nine. Where an input cannot be read from public machine-readable sources the model uses a declared neutral value rather than an estimate, and says so on the line concerned rather than burying it.");
    p(doc, "<b>What this document is not.</b> It is the automated output of a valuation model, produced for research and educational purposes. It is not investment advice, not a personal recommendation, and not a solicitation to buy or sell any security. It takes no account of the circumstances, objectives or risk tolerance of whoever is reading it. Figures may contain errors and carry no warranty.",
      { size: 8.6, leading: 13.4, color: SOFT, after: 0 });
  }

  // ============================================================
  // I risultati, sezione per sezione
  // ============================================================

  function businessFindings(D) {
    const all = D.bp.scores.filter(b => BUS[b.key]);
    const live = all.filter(b => !b.excluded);
    const gone = all.filter(b => b.excluded);
    const nm = b => BUS[b.key] + " (" + b.score + " of " + b.max + ")";
    const byRatio = live.slice().sort((a, b) => (b.score / b.max) - (a.score / a.max));
    const top = byRatio.slice(0, 3), bot = byRatio.slice(-3).reverse();
    const mid = byRatio.slice(3, -3);
    let out = "<b>What it found.</b> The business scores highest on " + list(top.map(nm)) + ".";
    if (bot.length) out += " It scores lowest on " + list(bot.map(nm)) + ", and those are the drivers that would have to improve for the profile to move up a row of the matrix.";
    if (mid.length) out += " The remaining drivers — " + list(mid.map(nm)) + " — sit between the two.";
    if (gone.length) out += " " + list(gone.map(b => BUS[b.key])).replace(/^./, ch => ch.toUpperCase()) + " " + plural(gone.length, "is", "are") + " left out of the average, as the method allows where the driver does not apply to the sector, so the profile is built on " + (live.length === 9 ? "nine" : String(live.length)) + " drivers rather than ten.";
    out += " Rebased onto a seven-point scale the business profile is " + n0(D.bp.media, 2) + ", which the method reads as " + g(D.bp.giudizio) + ".";
    return out;
  }

  function financialFindings(D) {
    const m = D.fp.metrics;
    const sc = i => " (" + m[i].score + " of 6)";
    let out = "<b>What it found.</b> On size and profitability, revenue scores " + m[0].score + " of 6, the Ebitda margin averages " +
      pct(m[1].value) + sc(1) + " and return on capital employed " + pct(m[2].value) + sc(2) + ".";
    if (D.fp.netCash) {
      out += " On the debt side the company is in net cash, which means leverage, cash generation on debt and debt on capital employed all score six by construction: there is no net debt for them to measure, and the maximum score here records an absence rather than an achievement. Interest coverage is " +
        (isNum(m[3].value) ? mult(m[3].value) + sc(3) : "not meaningful, financial charges being immaterial, and scores " + m[3].score + " of 6") + ".";
    } else {
      out += " On the debt side, net debt is " + mult(m[4].value) + " Ebitda" + sc(4) + ", interest coverage is " +
        (isNum(m[3].value) ? mult(m[3].value) + sc(3) : "not meaningful, financial charges being immaterial" + sc(3)) +
        ", free cash flow covers " + pct(m[5].value) + " of net debt" + sc(5) + " and borrowed money funds " +
        pct(m[6].value) + " of capital employed" + sc(6) + ".";
    }
    out += " The seven average " + n0(D.fp.media, 2) + " out of six, which the method reads as " + g(D.fp.giudizio) + ".";
    return out;
  }

  function liquidityFindings(D) {
    const L = D.liq, s = D.synth, cur = D.company.currency;
    // le voci del foglio portano incisi fra parentesi ("se positivo", "se
    // ragionevolmente liquidabili"): utili in tabella, ingombranti dentro una
    // frase, dove la condizione è già spiegata sopra
    const say = t => tpEn(t).replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const named = arr => arr.filter(x => x.v).map(x => say(x.label) + " of " + num(x.v));
    const zeros = arr => arr.filter(x => !x.v).map(x => say(x.label));
    const zs = zeros(L.fonti).concat(zeros(L.impieghi));
    const src = named(L.fonti), use = named(L.impieghi);
    // le enumerazioni possono essere vuote (una società senza debito a breve
    // non ha nemmeno un impiego): in quel caso la frase deve reggersi lo stesso
    let out = "<b>What it found.</b> Against the next twelve to eighteen months the company can call on " +
      num(L.totFonti) + " million " + cur + " of sources" + (src.length ? " — " + list(src) + " —" : "") +
      " against " + num(L.totImpieghi) + " million of uses" + (use.length ? ", being " + list(use) : ", none of which the accounts record") + ".";
    if (zs.length) out += " The remaining lines — " + list(zs) + " — are carried at zero for the reason given above.";
    out += " The cover ratio is therefore " + mult(L.index) + ", which the method reads as " + g(L.giudizio) +
      (L.notch ? " and which moves the rating by " + (s.liqNotch > 0 ? "+" : "") + s.liqNotch + " " + plural(Math.abs(s.liqNotch), "notch", "notches") : ", leaving the rating unchanged") + ".";
    if (L.avoid) out += " Below 0.80 the method's verdict is not a notch but a conclusion: the investment is to be avoided until the funding gap is closed, and that conclusion replaces the rating rather than adjusting it.";
    if (L.covenant) out += " Two thresholds typical of loan agreements are both missed, net debt at " + mult(L.covenant.lev, 2) + " Ebitda against a common ceiling of 3.5 and interest coverage at " + mult(L.covenant.cov) + " against a common floor of 4.5. Whether the company's actual contracts carry those terms is not public, but where both are missed long-term debt can in practice fall due at short notice, which is a liquidity question rather than a leverage one.";
    return out;
  }

  function qualityFindings(D) {
    const it = D.qual.items;
    const pos = it.map((q, i) => ({ q, i })).filter(x => x.q.value > 0);
    const neg = it.map((q, i) => ({ q, i })).filter(x => x.q.value < 0);
    const neu = it.length - pos.length - neg.length;
    let out = "<b>What it found.</b> ";
    out += pos.length
      ? "The model answers " + pos.length + " of the twelve positively, on " + list(pos.map(x => QUAL[x.i])) + "."
      : "None of the twelve is answered positively.";
    out += neg.length
      ? " It answers " + neg.length + " negatively, on " + list(neg.map(x => QUAL[x.i])) + "."
      : " None is answered negatively.";
    out += " The remaining " + neu + " " + plural(neu, "is", "are") + " neutral, either because the answer genuinely is neutral or because the input cannot be read from public machine-readable sources. The twelve sum to " +
      n0(D.qual.total, 0) + ", which divided by three moves the final score by " + n0(D.qual.notch, 2) + ".";
    return out;
  }

  function valuationFindings(D) {
    const s = D.synth, cur = D.company.currency, P = D.company.price;
    const NAME = { mult: "Historical multiples", peer: "The peer regression", dcf: "The discounted cash flow" };
    let out = "<b>What it found.</b> ";
    out += s.targets.map(t => {
      const nm = NAME[t.key] || t.key;
      if (!isNum(t.tp)) return nm + " cannot be computed on this company.";
      if (!t.relevant) return nm + " values the share at " + price(t.tp, cur) +
        " but is excluded, because " + (t.reason ? tpEn(t.reason).toLowerCase().replace(/\.$/, "") : "the method is not applicable here") + ".";
      return nm + " values the share at " + price(t.tp, cur) + ", " + signed(t.up) + " against the current price.";
    }).join(" ");
    out += isNum(s.avgTarget)
      ? " Averaging the " + (s.targets.filter(t => t.relevant).length === 1 ? "single method that survives" : "methods that survive") +
        " the relevance test gives " + price(s.avgTarget, cur) + " against a market price of " + price(P, cur) + ", a gap of " +
        signed(s.avgUp) + ", worth " + (s.quantNotch >= 0 ? "+" : "") + s.quantNotch + " " + plural(Math.abs(s.quantNotch), "notch", "notches") + " on the scale above."
      : " No method survives the relevance test, so no target price is published and the valuation adjustment is zero.";
    return out;
  }

  function waccFindings(D) {
    const w = D.wacc, d = D.dcf, cur = D.company.currency, P = D.company.price;
    let out = "<b>What it found.</b> The sector beta relevers to " + n0(w.releveredBeta, 2) +
      " on this company's own capital structure, which gives a cost of equity of " + pct(w.ke) +
      ". The cost of debt is " + pct(w.kd) + " before tax, at an effective tax rate of " + pct(w.tax) +
      ". Weighting the two at " + pct(w.eW) + " equity and " + pct(w.dW) + " debt gives a weighted average cost of capital of " +
      pct(w.wacc) + ".";
    if (isNum(d.fairGordon) && isNum(d.fairExit)) {
      out += " Discounting ten years of cash flow at that rate and assuming perpetual growth of " + pct(d.g, 2) +
        " thereafter values the share at " + price(d.fairGordon, cur) + "; assuming instead a sale at " + mult(d.exitM) +
        " Ebitda values it at " + price(d.fairExit, cur) + ". The average of the two, " + price(d.fair, cur) + ", is what enters the valuation above.";
      const lo2 = Math.min(d.fairGordon, d.fairExit);
      const spread = lo2 > 0 ? Math.max(d.fairGordon, d.fairExit) / lo2 - 1 : NaN;
      if (isNum(spread) && spread > 0.35) out += " The two terminal assumptions differ by " + pct(spread, 0) +
        ", which is wide enough that the average should be read as a midpoint between two weakly held views rather than as a fair value.";
    }
    if (Engine.dcfScenarios && isNum(d.fair)) {
      const sc = Engine.dcfScenarios(D);
      if (sc.every(x => isNum(x.fair))) {
        const lo = Math.min.apply(null, sc.map(x => x.fair)), hi = Math.max.apply(null, sc.map(x => x.fair));
        out += " Moving the cost of capital, the perpetual growth rate and the exit multiple together — as they move in reality, rather than one at a time — the valuation runs from " +
          price(lo, cur) + " to " + price(hi, cur) + ", against " + price(P, cur) + " today" +
          (P > hi ? ". The shares trade above even the most favourable of those cases." :
           P < lo ? ". The shares trade below even the least favourable of those cases." : ".");
      }
    }
    return out;
  }

  function triggerFindings(D) {
    const s = D.synth, m = D.fp.metrics, cur = D.company.currency, P = D.company.price;
    const bits = [];
    const worst = m.map((x, i) => ({ x, i })).sort((a, b) => a.x.score - b.x.score)[0];
    if (worst && worst.x.score <= 3) bits.push("On the financial side " + FIN[worst.i] + " is the weakest of the seven at " + worst.x.score + " of six, and it is the one that would move the matrix column.");
    const bw = D.bp.scores.filter(b => BUS[b.key] && !b.excluded).sort((a, b) => (a.score / a.max) - (b.score / b.max))[0];
    if (bw) bits.push("On the business side " + BUS[bw.key] + " is the weakest of the ten at " + bw.score + " of " + bw.max + ", and it is the one that would move the matrix row.");
    if (D.liq.notch <= 0) bits.push("Liquidity cover of " + mult(D.liq.index) + " would have to reach 1.40 to earn a positive notch.");
    if (isNum(s.avgUp) && s.avgUp < 0.20) bits.push("The average target would have to reach " + price(P * 1.20, cur) + ", a gap of twenty per cent, before the valuation adjustment turns positive.");
    else if (isNum(s.avgUp) && s.avgUp <= 0.35) bits.push("A gap above thirty-five per cent would add a second valuation notch.");
    if (isNum(D.dcf.fair) && D.dcf.fair < P) bits.push("The discounted cash flow alone justifies only " + price(D.dcf.fair, cur) + ", which means the current price embeds either a lower cost of capital or faster lasting growth than the model is willing to assume.");
    if (!bits.length) return "<b>What it found.</b> No single driver dominates the current score, and no one change would move the rating on its own.";
    return "<b>What it found.</b> The rating is not a fixed judgement; it is the output of inputs that move. " + bits.join(" ") +
      " Each of these is recomputed every morning, so the rating in this note is a reading on the date printed below it and not a position held over time.";
  }

  // ============================================================
  // Il documento
  // ============================================================
  function reportDoc(D) {
    const c = D.company, s = D.synth, cur = c.currency, P = c.price;
    const doc = PDF.doc(PAGE);
    const today = new Date().toLocaleDateString(EN, { day: "numeric", month: "long", year: "numeric" });
    const gen = root.TQ_DATA && root.TQ_DATA.generatedAt ? new Date(root.TQ_DATA.generatedAt) : null;

    doc.footer(function (n, tot) {
      return { left: c.name + " (" + c.ticker + ") · Aequm · " + today, right: n + " / " + tot };
    });

    // ---- testata ----
    doc.text([{ t: "AEQUM" }], { size: 8, color: SOFT, tracking: 2.4, after: 4 });
    doc.text([{ t: "Fundamental analysis and equity valuation" }], { size: 8, color: SOFT, after: 7 });
    doc.rule({ thickness: 1.2, color: INK }).gap(16);

    doc.text([{ t: c.name, b: true }], { size: 20, leading: 24, color: INK, after: 3 });
    doc.text([{ t: tpEn(c.ticker + " · " + c.exchange + " · " + c.sector.replace(" — ", ", ") + " · " + c.country) }],
      { size: 9, leading: 13, color: SOFT, after: 12 });
    doc.rule({ thickness: 0.5, color: HAIR }).gap(12);

    // ---- sommario: il verdetto in prosa, prima di ogni spiegazione ----
    const notches = [];
    if (s.liqNotch) notches.push((s.liqNotch > 0 ? "+" : "") + s.liqNotch + " for liquidity");
    if (s.qualNotch) notches.push((s.qualNotch > 0 ? "+" : "") + n0(s.qualNotch, 2) + " for market quality");
    if (s.quantNotch) notches.push((s.quantNotch > 0 ? "+" : "") + s.quantNotch + " for valuation");
    p(doc, c.name + " is rated <b>" + s.finalLabel + "</b>" + (s.avoid ? "" : ", " + g(s.giudizio)) +
      ", a final score of " + n0(s.finalScore, 2) + " out of ten. The rating matrix returns a base of " +
      n0(s.matrixScore, 2) + " from a business profile of " + n0(D.bp.media, 2) + " and a financial profile of " +
      n0(D.fp.media, 2) + ", and " + (notches.length
        ? (notches.length === 1 ? "one adjustment follows, " : notches.length === 2 ? "two adjustments follow, " : "three adjustments follow, ") +
          list(notches) + ", " + plural(notches.length, "worth", "each worth") + " a third of a point"
        : "no adjustment applies") + ". " +
      (isNum(s.avgUp)
        ? "At " + price(P, cur) + " the shares trade " + signed(s.avgUp) + " against an average target of " + price(s.avgTarget, cur) + "."
        : "No target price is published, because no valuation method passes its relevance test.") +
      (D.liq.avoid ? " <b>The liquidity test overrides the rating</b>: the cash available over the next twelve to eighteen months does not cover the commitments falling due, and on the method's own terms the investment is to be avoided until that changes." : ""),
      { size: 10.4, leading: 16, after: 10 });
    doc.rule({ thickness: 0.5, color: HAIR });

    build(doc, D);

    // ---- colophon ----
    doc.gap(14).rule({ thickness: 0.5, color: HAIR }).gap(7);
    doc.text([{ t: "Generated " + today + (gen ? " · accounts and prices as at " + gen.toLocaleDateString(EN) : "") +
                   " · amounts in millions of " + cur + " unless stated otherwise · rules-based model, no analyst input" }],
      { size: 7.6, leading: 11, color: SOFT });

    return doc;
  }

  root.TQ_reportDoc = reportDoc;
})(typeof window !== "undefined" ? window : globalThis);
