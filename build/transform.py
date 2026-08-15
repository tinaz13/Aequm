"""
TINAZ QUANT — Trasformazione FMP -> schema del modello
=======================================================
Funzione pura (nessuna rete): riceve le risposte grezze di Financial
Modeling Prep per un ticker e produce l'oggetto "company" identico allo
schema di js/data.js, comprese le STIME degli input soggettivi
(profilo di business, 12 domande qualitative, ipotesi DCF, parametri WACC)
tramite euristiche sui dati reali.

Tutti i valori monetari vengono convertiti in MILIONI (come il modello).
"""
import json
import os

MLN = 1_000_000.0

# ---- parametri di mercato (Damodaran): rf, ERP, CRP, dati di settore ----
_MP_PATH = os.path.join(os.path.dirname(__file__), "market_params.json")
try:
    MARKET = json.load(open(_MP_PATH, encoding="utf-8"))
except Exception:
    MARKET = {"rf": 0.043, "erp": 0.046, "crp": {}, "sectors": {}}


def sector_params(industry):
    """Match per parola chiave tra industry FMP e tabella settori Damodaran."""
    ind = (industry or "").lower()
    best = None
    for kw, vals in MARKET.get("sectors", {}).items():
        if kw in ind and (best is None or len(kw) > best[0]):
            best = (len(kw), vals)
    return best[1] if best else None

# ---- mappe paese --------------------------------------------------------
COUNTRY_IT = {
    "US": "Stati Uniti", "IT": "Italia", "FR": "Francia", "DE": "Germania",
    "ES": "Spagna", "NL": "Paesi Bassi", "CH": "Svizzera", "GB": "Regno Unito",
    "SE": "Svezia", "DK": "Danimarca", "FI": "Finlandia", "BE": "Belgio",
    "IE": "Irlanda", "PT": "Portogallo", "AT": "Austria", "NO": "Norvegia", "CA": "Canada",
}
# Country risk premium (Damodaran ~2024, indicativo)
COUNTRY_CRP = {
    "US": 0.0, "DE": 0.0, "NL": 0.0, "CH": 0.0, "SE": 0.0, "DK": 0.0,
    "NO": 0.0, "FI": 0.0, "GB": 0.006, "FR": 0.006, "BE": 0.006, "IE": 0.008,
    "AT": 0.006, "ES": 0.012, "IT": 0.016, "PT": 0.018,
}
# Punteggio "rischio paese" del profilo di business (0-7)
COUNTRY_SCORE = {
    "US": 6, "DE": 6, "NL": 6, "CH": 7, "SE": 6, "DK": 6, "NO": 6, "FI": 6,
    "GB": 6, "FR": 5, "BE": 5, "IE": 5, "AT": 5, "ES": 4, "IT": 4, "PT": 4,
}
COLOR_PAIRS = [
    ("#0a84ff", "#0a3d7a"), ("#5e5ce6", "#2a2a6a"), ("#30d158", "#0a3d1f"),
    ("#ff9f0a", "#7a4a00"), ("#ff453a", "#7a0c0c"), ("#64d2ff", "#0a3d5a"),
    ("#bf5af2", "#3d0a5a"), ("#ffd60a", "#7a5c00"),
]

# ------------------------------------------------------------------------
def _num(v, default=0.0):
    try:
        if v is None:
            return default
        return float(v)
    except (TypeError, ValueError):
        return default


def _by_year(rows):
    """Lista di record FMP (annuali) -> dict {anno_int: record}, ordinati."""
    out = {}
    for r in rows or []:
        y = r.get("calendarYear") or (r.get("date") or "")[:4]
        try:
            out[int(y)] = r
        except (TypeError, ValueError):
            continue
    return out


def _avg(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else float("nan")


def _cagr(a, b, n):
    if a and b and a > 0 and b > 0 and n > 0:
        return (b / a) ** (1.0 / n) - 1.0
    return 0.0


def _color(ticker):
    return COLOR_PAIRS[sum(ord(c) for c in ticker) % len(COLOR_PAIRS)]


# ========================================================================
def transform(ticker, data):
    """data = dict con chiavi: income, balance, cashflow, ev, estimates,
    profile, quote, keymetrics (liste grezze FMP). Ritorna company dict
    oppure None se i dati minimi non sono disponibili."""
    inc = _by_year(data.get("income"))
    bal = _by_year(data.get("balance"))
    cf = _by_year(data.get("cashflow"))
    ev = _by_year(data.get("ev"))
    profile = (data.get("profile") or [{}])[0]
    quote = (data.get("quote") or [{}])[0]

    # anni consuntivi: gli ultimi 3 comuni a CE, SP, CF
    common = sorted(set(inc) & set(bal) & set(cf))
    if len(common) < 3:
        return None
    yrs = common[-3:]            # 3 consuntivi
    est_yrs = [yrs[-1] + 1, yrs[-1] + 2, yrs[-1] + 3]

    def I(y, f): return _num(inc.get(y, {}).get(f))
    def B(y, f): return _num(bal.get(y, {}).get(f))
    def C(y, f): return _num(cf.get(y, {}).get(f))

    # ---- CONTO ECONOMICO (consuntivi, in mln) ----
    rev = [I(y, "revenue") / MLN for y in yrs]
    da = [(_num(inc.get(y, {}).get("depreciationAndAmortization")) or _num(cf.get(y, {}).get("depreciationAndAmortization"))) / MLN for y in yrs]
    ebit = [I(y, "operatingIncome") / MLN for y in yrs]
    # Ebitda: la dispensa (Profilo finanziario, p18) dice come costruirlo —
    # «si calcola sommando all'EBIT (Operating Income) il valore degli
    # Ammortamenti indicati nel Rendiconto Finanziario». Prendere invece la
    # voce "EBITDA" quando Yahoo la espone dava in 23 società un Ebitda
    # INFERIORE all'Ebit, che è impossibile per costruzione: le due voci
    # seguono definizioni diverse (una esclude gli oneri non ricorrenti che
    # l'altra include). La voce riportata resta solo come ripiego, quando gli
    # ammortamenti non sono disponibili.
    ebitda = []
    for k, y in enumerate(yrs):
        e = _num(inc.get(y, {}).get("ebitda"))
        ebitda.append((ebit[k] + da[k]) if da[k] else ((e / MLN) if e else ebit[k]))
    net = [I(y, "netIncome") / MLN for y in yrs]
    gfe = [-I(y, "interestExpense") / MLN for y in yrs]           # oneri (negativi)
    rnd = [I(y, "researchAndDevelopmentExpenses") / MLN for y in yrs]
    pretax = [I(y, "incomeBeforeTax") / MLN for y in yrs]
    taxexp = [I(y, "incomeTaxExpense") / MLN for y in yrs]

    # ---- STATO PATRIMONIALE (consuntivi, in mln) ----
    cash = [B(y, "cashAndCashEquivalents") / MLN for y in yrs]
    stinv = [B(y, "shortTermInvestments") / MLN for y in yrs]
    stdebt = [B(y, "shortTermDebt") / MLN for y in yrs]
    ltdebt = [B(y, "longTermDebt") / MLN for y in yrs]
    equity = [B(y, "totalStockholdersEquity") / MLN for y in yrs]
    minor = [B(y, "minorityInterest") / MLN for y in yrs]
    # Capitale Circolante Core (riga 31 del foglio): Crediti commerciali +
    # Magazzino − Debiti commerciali. La dispensa lo definisce come «la parte
    # di fatturato e di costi ancora fermi in attesa di essere incassati o
    # pagati» e ne fissa la soglia di attenzione al 20% dei ricavi.
    ccn = [(B(y, "accountsReceivables") + B(y, "inventory") - B(y, "accountPayables")) / MLN for y in yrs]
    # Attivo fisso, righe 27-29: materiali, immateriali, finanziarie
    tang = [B(y, "tangibleAssets") / MLN for y in yrs]
    intang = [B(y, "intangibleAssets") / MLN for y in yrs]
    finass = [B(y, "financialAssets") / MLN for y in yrs]

    # ---- RENDICONTO (consuntivi, in mln) ----
    ocf = [C(y, "operatingCashFlow") / MLN for y in yrs]
    dwc = [C(y, "changeInWorkingCapital") / MLN for y in yrs]
    ffo = [ocf[k] - dwc[k] for k in range(3)]
    capex = [C(y, "capitalExpenditure") / MLN for y in yrs]       # negativo
    # API "stable": i dividendi sono in netDividendsPaid (fallback: commonDividendsPaid)
    div_only = [(_num(cf.get(y, {}).get("netDividendsPaid")) or _num(cf.get(y, {}).get("commonDividendsPaid"))) / MLN for y in yrs]
    buyback = [C(y, "commonStockRepurchased") / MLN for y in yrs]
    # Il rendiconto del foglio ha UNA riga sola, «Dividendi ed acqu. azioni
    # proprie»: dividendi e buyback stanno insieme, ed è da lì che escono il
    # pay-out, il flusso di cassa discrezionale e il dividend yield «incl.
    # buyback». I dividendi puri restano però disponibili a parte, perché
    # l'analisi di liquidità chiede quelli e non la remunerazione totale
    # (vedi `announcedDividends` più sotto).
    div = [div_only[k] + buyback[k] for k in range(3)]             # dividendi + buyback

    # ---- ratio strutturali dall'ultimo consuntivo ----
    i2 = 2
    rev2 = rev[i2] or 1.0
    ebitda_margin = _avg([ebitda[k] / (rev[k] or 1) for k in range(3)])
    ebit_margin = _avg([ebit[k] / (rev[k] or 1) for k in range(3)])
    net_margin = _avg([net[k] / (rev[k] or 1) for k in range(3)])
    da_pct = abs(_avg([da[k] / (rev[k] or 1) for k in range(3)]))
    capex_pct = abs(_avg([capex[k] / (rev[k] or 1) for k in range(3)]))
    ffo_ebitda = (ffo[i2] / ebitda[i2]) if ebitda[i2] else 0.7
    eff_tax = _avg([(taxexp[k] / pretax[k]) if pretax[k] else float("nan") for k in range(3)])
    if not (0.0 <= eff_tax <= 0.6):
        eff_tax = 0.25
    payout = 0.0
    payout_div = 0.0            # solo dividendi, senza buyback: serve alla liquidità
    if net[i2] > 0:
        payout = min(max(-div[i2] / net[i2], 0.0), 1.5)
        payout_div = min(max(-div_only[i2] / net[i2], 0.0), 1.5)

    # ---- STIME (indici 3,4,5) da analyst estimates + fallback crescita ----
    est = _by_year(data.get("estimates"))
    fwd_growth_default = max(min(_cagr(rev[0], rev[2], 2), 0.25), 0.0)

    est_rev, est_ebitda, est_ebit, est_net = [], [], [], []
    prev_rev = rev[2]
    for y in est_yrs:
        e = est.get(y, {})
        r = _num(e.get("revenueAvg")) / MLN if e.get("revenueAvg") else prev_rev * (1 + fwd_growth_default)
        if r <= 0:
            r = prev_rev * (1 + fwd_growth_default)
        eb = _num(e.get("ebitdaAvg")) / MLN if e.get("ebitdaAvg") else r * ebitda_margin
        ei = _num(e.get("ebitAvg")) / MLN if e.get("ebitAvg") else r * ebit_margin
        ni = _num(e.get("netIncomeAvg")) / MLN if e.get("netIncomeAvg") else r * net_margin
        est_rev.append(r); est_ebitda.append(eb); est_ebit.append(ei); est_net.append(ni)
        prev_rev = r

    # proiezione voci non stimate per gli anni futuri
    est_da = [est_rev[k] * da_pct for k in range(3)]
    est_gfe = [gfe[i2]] * 3
    est_rnd = [est_rev[k] * (rnd[i2] / rev2) for k in range(3)]
    est_pretax = [est_ebit[k] + est_gfe[k] for k in range(3)]
    est_taxexp = [-eff_tax * est_pretax[k] for k in range(3)]
    est_ccn = [r_ * (ccn[i2] / rev2) for r_ in est_rev] if rev2 else [ccn[i2]] * 3
    est_tang = [tang[i2]] * 3
    est_intang = [intang[i2]] * 3
    est_finass = [finass[i2]] * 3
    est_cash = [cash[i2]] * 3
    est_stinv = [stinv[i2]] * 3
    est_stdebt = [stdebt[i2]] * 3
    est_minor = [minor[i2]] * 3
    est_ffo = [est_ebitda[k] * ffo_ebitda for k in range(3)]
    est_dwc = [dwc[i2]] * 3
    est_capex = [-est_rev[k] * capex_pct for k in range(3)]
    # I dividendi sono un'uscita di cassa: su una società attesa in perdita
    # −payout × utile negativo li faceva diventare un incasso (Boeing, Micron,
    # Gilead uscivano con dividendi positivi negli anni di stima)
    est_div = [min(-payout * est_net[k], 0.0) for k in range(3)]

    # PFN e equity proiettati -> ltDebt e equity di stima
    #
    # La PFN prospettica è corretta (cassa generata meno dividendi), ma
    # scaricarla tutta sul debito a lungo lo faceva diventare NEGATIVO in 29
    # società su 191 — Meta chiudeva il 2028 con −67,7 mld di debito a lungo,
    # che non è un debito, è cassa messa nella riga sbagliata. Il debito ha un
    # pavimento a zero: quando la società rimborsa tutto, l'eccedenza si
    # accumula in cassa. La PFN totale non cambia di una unità, cambia solo il
    # fatto che lo stato patrimoniale riclassificato ora si può leggere.
    pfn2 = stdebt[i2] + ltdebt[i2] - cash[i2] - stinv[i2]
    est_ltdebt, est_equity = [], []
    pfn_prev, eq_prev = pfn2, equity[i2]
    for k in range(3):
        cfo_k = est_ffo[k] + est_dwc[k]
        fcf_k = cfo_k + est_capex[k]
        delta_pfn = fcf_k + est_div[k]         # dividendi negativi
        pfn_prev = pfn_prev - delta_pfn
        lt_k = pfn_prev + est_cash[k] + est_stinv[k] - est_stdebt[k]
        if lt_k < 0:                           # debito estinto: il resto è cassa
            est_cash[k] = est_cash[k] - lt_k
            lt_k = 0.0
        est_ltdebt.append(lt_k)
        eq_prev = eq_prev + est_net[k] + est_div[k]
        est_equity.append(eq_prev)

    fin = {
        "ccn":        ccn + est_ccn,
        "tangibles":  tang + est_tang,
        "intangibles": intang + est_intang,
        "finAssets":  finass + est_finass,
        "revenues":   rev + est_rev,
        "ebitda":     ebitda + est_ebitda,
        "ebit":       ebit + est_ebit,
        "grossFinExp": gfe + est_gfe,
        "netIncome":  net + est_net,
        "cash":       cash + est_cash,
        "stInv":      stinv + est_stinv,
        "stDebt":     stdebt + est_stdebt,
        "ltDebt":     ltdebt + est_ltdebt,
        "equity":     equity + est_equity,
        "minorities": minor + est_minor,
        "ffo":        ffo + est_ffo,
        "deltaWC":    dwc + est_dwc,
        "capex":      capex + est_capex,
        "dividends":  div + est_div,
        "rab": None,
    }

    # ---- prezzi e azioni storici (da enterprise-values) ----
    price_hist, shares_hist = [], []
    for y in yrs:
        e = ev.get(y, {})
        sp = _num(e.get("stockPrice"))
        sh = _num(e.get("numberOfShares")) / MLN
        price_hist.append(sp)
        shares_hist.append(sh if sh else _num(inc.get(y, {}).get("weightedAverageShsOutDil")) / MLN)
    price = _num(quote.get("price")) or _num(profile.get("price")) or (price_hist[-1] if price_hist else 0.0)
    shares = _num(quote.get("sharesOutstanding")) / MLN
    if not shares:
        # sharesOutstanding spesso assente nella API stable: da market cap / prezzo
        mcap = _num(quote.get("marketCap")) or _num(profile.get("marketCap"))
        if mcap and price:
            shares = (mcap / price) / MLN
    if not shares:
        shares = (shares_hist[-1] if shares_hist and shares_hist[-1] else
                  _num(inc.get(yrs[-1], {}).get("weightedAverageShsOutDil")) / MLN)

    # ---- multipli storici: medie separate 5 e 3 anni (come da slide) ----
    mult5, mult3 = _historical_multiples(inc, bal, cf, ev, common)

    # ---- parametri WACC ----
    # settore Damodaran (beta grezzo, D/E e tax di settore, come da slide);
    # in assenza di match si ripiega sul beta della singola società
    industry = profile.get("industry") or profile.get("sector") or ""
    sector = sector_params(industry)
    beta_co = _num(profile.get("beta")) or 1.0
    cc = (profile.get("country") or "US").upper()
    de_now = (stdebt[i2] + ltdebt[i2]) / (price * shares) if price * shares else 0.0
    # premio incrementale per small cap (slide: 1-4% se ricavi < $100mln
    # o scarsa liquidità degli scambi)
    extra = 0.02 if rev2 < 100 else 0.0
    crp_map = MARKET.get("crp") or COUNTRY_CRP
    wacc = {
        "sectorBeta": round(sector["beta"] if sector else beta_co, 3),
        "sectorDE": round(sector["de"] if sector else max(de_now, 0.0), 3),
        "sectorTax": round(sector["tax"] if sector else eff_tax, 3),
        "erp": MARKET.get("erp", 0.046),
        "crp": crp_map.get(cc, 0.01),
        "rf": MARKET.get("rf", 0.043),
        "extra": extra,
        "taxOverride": round(eff_tax, 3),
    }

    # ---- ipotesi DCF ----
    fwd_cagr = _cagr(est_rev[0], est_rev[2], 2)
    # crescita perpetua: tra il risk-free e la crescita nominale del PIL
    # mondiale (slide); default prudente = ~2% (sotto il rf attuale)
    # Crescita perpetua (slide 22-23). La convenzione della dispensa dà una
    # banda, non un numero: «il tasso di crescita perpetua dovrebbe avere un
    # limite massimo pari alla crescita nominale attesa di lungo periodo del
    # PIL globale (~2,5% reale + ~2,5-3% di inflazione = ~5-5,5%). Il limite
    # minimo invece è per convenzione il tasso risk free». E dice come sceglere
    # dentro la banda: «il valore più alto qualora la società sia
    # caratterizzata da forte crescita storica, il valore più basso qualora la
    # società sia ormai in fase di maturità».
    # Qui la scelta è una regola sulla crescita attesa dei ricavi: al 2% o meno
    # si sta sul minimo, al 10% o più sul massimo, in mezzo si interpola.
    # Prima era fissa al 2%, che non è né l'uno né l'altro estremo e che con un
    # risk free al 4,8% sta molto sotto il pavimento previsto dal metodo.
    g_min = wacc["rf"]
    g_max = 0.0525
    quota = min(max((fwd_cagr - 0.02) / 0.08, 0.0), 1.0)
    g_terminal = g_min + (g_max - g_min) * quota
    growth7 = _fade(fwd_cagr if fwd_cagr else fwd_growth_default, g_terminal, 7)
    exit_m = mult5.get("ltmEvEbitda") or 8.0
    # capex mai inferiori ai D&A (slide)
    capex_pct_dcf = max(capex_pct, da_pct)
    # CCN% reale (slide): media 3 anni di (crediti+magazzino−debiti comm.)/ricavi,
    # limitato tra -15% e +25% come indicato dal metodo
    ccn_pcts = [ccn[k] / rev[k] for k in range(3) if rev[k]]
    ccn_pct = _avg(ccn_pcts) if ccn_pcts else 0.01
    if ccn_pct != ccn_pct:      # nan
        ccn_pct = sector.get("wcSales", 0.01) if sector else 0.01
    ccn_pct = min(max(ccn_pct, -0.15), 0.25)
    dcf = {
        "growth": [round(x, 4) for x in growth7],
        "daPct": round(da_pct, 4), "ccnPct": round(ccn_pct, 4),
        "capexPct": round(capex_pct_dcf, 4), "g": round(g_terminal, 4),
        "exitMultiple": round(min(max(exit_m, 4.0), 30.0), 1),
        "sectorEvEbitda": sector.get("evEbitda") if sector else None,
        "payout": round(min(payout, 1.0), 3),
    }

    # ---- euristiche input soggettivi ----
    biz, biz_misure = _business_scores(cc, rev, ebitda, ebitda_margin, ebit_margin,
                                       net, equity, rnd, rev2, price * shares,
                                       est_rev, est_ebitda, data.get("quarters"),
                                       (inc.get(yrs[-1], {}) or {}).get("date"),
                                       stdebt, ltdebt, cash, stinv, industry, profile)
    # FCF atteso dei tre anni di stima: serve al driver dell'autonomia finanziaria
    fin["_fcfEst"] = [est_ffo[k] + est_capex[k] for k in range(3)]
    qual, qual_misure = _qualitative(fwd_cagr, ebitda_margin, beta_co, ffo, capex, net, equity,
                                     price_hist, fin, ebitda, cash, stinv, stdebt, ltdebt,
                                     est_ltdebt, profile, ccn)
    del fin["_fcfEst"]
    liq = {
        # Linee "committed" non tirate: la slide dice che «spesso questo dato
        # non viene fornito dalle società», e Yahoo non lo espone affatto.
        # Prima si stimava al 30% della cassa — su Boeing 3,3 miliardi su 32,7
        # di fonti totali, un decimo dell'indice di liquidità costruito su un
        # numero che non esiste da nessuna parte. Meglio zero, e l'indice
        # resta prudente: chi conosce le linee della società le inserisce.
        "committedLines": 0, "capitalIncrease": 0,
        "assetDisposals": 0, "otherSources": 0, "assetPurchases": 0,
        # La riga del foglio è «Eventuali dividendi annunciati»: dividendi, non
        # remunerazione totale. Lo stesso foglio, quando intende entrambi, lo
        # scrive per esteso nel rendiconto («Dividendi ed acqu. azioni
        # proprie») — qui no. Prima ci finiva il pay-out completo, buyback
        # compresi: su Alphabet 106 mld di «dividendi annunciati» quando i
        # dividendi veri sono una frazione, su 141 società su 192 questa riga
        # da sola valeva più della metà degli impieghi. Ma il buyback non è un
        # impegno: è discrezionale e si sospende in un giorno, mentre l'analisi
        # di liquidità misura la capacità di coprire ciò che si DEVE pagare.
        "announcedDividends": round(payout_div * est_net[0], 1) if est_net[0] > 0 else 0,
        "otherUses": 0,
    }

    col1, col2 = _color(ticker)
    return {
        "ticker": ticker,
        "name": profile.get("companyName") or quote.get("name") or ticker,
        "exchange": profile.get("exchange") or profile.get("exchangeShortName") or "",
        "sector": (profile.get("sector") or "") + (" — " + profile.get("industry") if profile.get("industry") else ""),
        "country": COUNTRY_IT.get(cc, profile.get("country") or ""),
        "_cc": cc,                      # sigla ISO: serve a raggruppare i peer per area
        "currency": profile.get("currency") or "USD",
        "color1": col1, "color2": col2,
        "price": round(price, 4), "shares": round(shares, 3),
        # cambio valuta di bilancio → euro: le soglie dimensionali del profilo
        # finanziario sono in euro («Dimensione dei Ricavi (EUR)», riga 4 del
        # foglio, e la slide 7 converte esplicitamente £11,752mld in €13,632mld)
        "eurRate": _num(profile.get("eurRate")) or None,
        "years": yrs, "estYears": est_yrs,
        # data di chiusura dell'ultimo esercizio pubblicato: serve al motore per
        # sapere quanta parte dell'anno in corso è già trascorsa e leggere LTM e
        # NTM alla data di oggi invece che all'ultima chiusura di bilancio
        # (senza, gli esercizi non solari vengono approssimati al 31 dicembre)
        "fiscalEnd": (inc.get(yrs[-1], {}) or {}).get("date") or "%d-12-31" % yrs[-1],
        "fin": {k: (v if v is None else [round(x, 4) for x in v]) for k, v in fin.items()},
        "priceHist": [round(x, 4) for x in price_hist],
        "sharesHist": [round(x, 3) for x in shares_hist],
        "business": biz,
        "businessInputs": biz_misure,      # grandezze misurate dietro ai driver
        "liquidity": liq,
        "qualitative": qual,
        "qualitativeInputs": qual_misure,   # grandezze misurate dietro ai driver
        "mult5": mult5, "mult3": mult3,
        "peers": [],                            # popolati a valle da build.py (peer di settore)
        "wacc": wacc, "dcf": dcf,
    }


# ========================================================================
def _fade(start, end, n):
    return [start + (end - start) * (i / (n - 1)) for i in range(n)]


def _historical_multiples(inc, bal, cf, ev, years):
    """Multipli medi storici su finestre di 5 e 3 anni (come da slide).
    LTM: EV (o MktCap) dell'anno t / grandezza dello stesso anno t.
    NTM: EV (o MktCap) dell'anno t / grandezza dell'anno t+1 realizzata —
    approssimazione dei multipli forward storici (le serie storiche delle
    stime di consensus non sono disponibili via FMP)."""
    def metric(y, what):
        i, b, c_ = inc.get(y, {}), bal.get(y, {}), cf.get(y, {})
        if what == "rev": return _num(i.get("revenue"))
        if what == "ebitda":
            return _num(i.get("ebitda")) or (_num(i.get("operatingIncome")) + _num(i.get("depreciationAndAmortization")))
        if what == "ebit": return _num(i.get("operatingIncome"))
        if what == "ni": return _num(i.get("netIncome"))
        if what == "eq": return _num(b.get("totalStockholdersEquity"))
        if what == "fcf":
            return _num(c_.get("freeCashFlow")) or (_num(c_.get("operatingCashFlow")) + _num(c_.get("capitalExpenditure")))
        return 0.0

    CAPS = {"ntmEvRev": (0.1, 40), "ntmEvEbitda": (1, 60), "ntmEvEbit": (1, 80), "ntmPe": (1, 80),
            "ltmEvRev": (0.1, 40), "ltmEvEbitda": (1, 60), "ltmEvEbit": (1, 80), "ltmPe": (1, 80),
            "ltmPbv": (0.2, 60), "ltmMcFcf": (1, 80)}

    def window_avgs(yrs):
        acc = {k: [] for k in CAPS}
        for y in yrs:
            e = ev.get(y, {})
            enterprise = _num(e.get("enterpriseValue"))
            mcap = _num(e.get("stockPrice")) * _num(e.get("numberOfShares"))
            for key, what, base in (("ltmEvRev", "rev", enterprise), ("ltmEvEbitda", "ebitda", enterprise),
                                    ("ltmEvEbit", "ebit", enterprise), ("ltmPe", "ni", mcap),
                                    ("ltmPbv", "eq", mcap), ("ltmMcFcf", "fcf", mcap)):
                v = metric(y, what)
                if base and v > 0:
                    acc[key].append(base / v)
            if (y + 1) in inc:   # NTM: grandezza dell'anno successivo
                for key, what, base in (("ntmEvRev", "rev", enterprise), ("ntmEvEbitda", "ebitda", enterprise),
                                        ("ntmEvEbit", "ebit", enterprise), ("ntmPe", "ni", mcap)):
                    v = metric(y + 1, what)
                    if base and v > 0:
                        acc[key].append(base / v)
        out = {}
        for k, xs in acc.items():
            v = _avg(xs)
            out[k] = 0 if v != v else round(min(max(v, CAPS[k][0]), CAPS[k][1]), 2)
        # fallback: se il NTM non è calcolabile (manca t+1) usa l'omologo LTM
        for nk, lk in (("ntmEvRev", "ltmEvRev"), ("ntmEvEbitda", "ltmEvEbitda"),
                       ("ntmEvEbit", "ltmEvEbit"), ("ntmPe", "ltmPe")):
            if not out[nk]:
                out[nk] = out[lk]
        return out

    m5 = window_avgs(years[-5:] if len(years) >= 5 else years)
    m3 = window_avgs(years[-3:] if len(years) >= 3 else years)
    return m5, m3


def _score_band(v, bands):
    """Assegna lo score dentro la fascia con la regola delle slide.

    Il foglio Excel non dà un punteggio secco per fascia: dà una coppia (o una
    terna) — «Molto Buono (7 or 6)» — e lascia all'analista la scelta dentro la
    fascia. La slide sul rischio paese spiega su quale criterio: il 68% dei
    ricavi in un'area vale 2 e non 3 «in quanto il 68% è più vicino al limite
    di 75% che del 51%». Quindi: individuata la fascia, si guarda dove cade il
    dato fra i suoi due estremi e si sceglie di conseguenza.

    `bands` è ordinata dal caso migliore al peggiore su una metrica in cui il
    valore BASSO è il migliore: (estremo_migliore, estremo_peggiore, [score...]).
    """
    last = len(bands) - 1
    for i, (lo, hi, scores) in enumerate(bands):
        if v <= hi or i == last:
            pos = 0.0 if hi <= lo else min(max((v - lo) / (hi - lo), 0.0), 1.0)
            return scores[int(round(pos * (len(scores) - 1)))]
    return bands[-1][2][-1]


# --- fasce del foglio "Profilo di business" -------------------------------
# Rischio paese      · ricavi della prima regione: <25% · 26-50% · 51-75% · >75%
BAND_PAESE      = [(0.0, 0.25, [7, 6]), (0.25, 0.50, [5, 4]),
                   (0.50, 0.75, [3, 2]), (0.75, 1.00, [1, 0])]
# Crescita settore   · >5% · 2-5% · 1-2% · <1%   (metrica = −CAGR: basso = meglio)
BAND_CRESCITA   = [(-0.15, -0.05, [7, 6]), (-0.05, -0.02, [5, 4]),
                   (-0.02, -0.01, [3, 2]), (-0.01, 0.05, [1, 0])]
# Volatilità        · <=5% · 5,1-10% · 10,1-20% · >20%
BAND_VOLATILITA = [(0.0, 0.05, [7, 6]), (0.05, 0.10, [5, 4]),
                   (0.10, 0.20, [3, 2]), (0.20, 0.40, [1, 0])]
# Stagionalità      · 45-55% · 56-62% · 63-70% · >70% (quota del semestre pesante)
BAND_STAGIONE   = [(0.50, 0.55, [7, 6]), (0.55, 0.62, [5, 4]),
                   (0.62, 0.70, [3, 2]), (0.70, 0.85, [1, 0])]
# Barriere all'entrata · Capitale Investito Netto in milioni di EURO, riga 27 del
# foglio: >5mld · 2-5mld · 500mln-2mld · <500mln, su scala 0-11.
# (metrica = −CIN, così anche qui il valore basso è il migliore)
BAND_BARRIERE   = [(-20000.0, -5000.0, [11, 10, 9]), (-5000.0, -2000.0, [8, 7, 6]),
                   (-2000.0, -500.0, [5, 4, 3]), (-500.0, 0.0, [2, 1, 0])]
# Rischio tecnologico · R&S/Ricavi: >8% · 6-8% · 4-6% · <4%  (metrica = −rapporto)
BAND_TECNOLOGIA = [(-0.20, -0.08, [7, 6]), (-0.08, -0.06, [5, 4]),
                   (-0.06, -0.04, [3, 2]), (-0.04, 0.0, [1, 0])]
# Diversificazione · ricavi del business principale: <25% · 26-50% · 51-75% · >75%
BAND_DIVERSIF   = [(0.0, 0.25, [7, 6]), (0.25, 0.50, [5, 4]),
                   (0.50, 0.75, [3, 2]), (0.75, 1.00, [1, 0])]

# Settori in cui la slide 14 dice che il rischio di sostituzione è trascurabile e
# che «si può quindi evitare di inserire un valore nella casella»: immobiliare,
# retail, trading, infrastrutture, utility. Il foglio calcola la media con
# MEDIA(), che salta le celle vuote, quindi il driver escluso non entra nella
# media e il profilo si costruisce su nove voci invece di dieci (slide 38).
NO_TECH_KEYWORDS = ("real estate", "reit", "retail", "utilities", "utility",
                    "capital markets", "asset management", "banks", "insurance",
                    "credit services", "airports", "railroads", "marine shipping",
                    "engineering & construction", "financial data")


# Settori in cui "cassa" non è liquidità in eccesso ma il bilancio stesso:
# sottrarla al capitale investito produce un numero senza significato
FINANZIARIE = ("banks", "insurance", "capital markets", "asset management")


def _capitale_investito_netto(equity, stdebt, ltdebt, cash, stinv, i2, eur_rate, industry):
    """CIN = Patrimonio Netto + Debiti finanziari − Cassa (slide 8).

    Verifica sull'esempio ENI 2020 della slide 9:
        36.533 + (3.003+1.206+856+23.156+4.472) − 6.879 = 62.347
    che è esattamente Equity + debiti a breve e lungo − cassa e titoli.
    Le soglie del foglio sono in euro: il valore va convertito dalla valuta di
    bilancio, altrimenti una società americana verrebbe misurata su un metro
    che non è il suo.

    Due casi in cui la formula non misura quello che il driver chiede — cioè
    quanto capitale servirebbe a replicare l'azienda (slide 4: «tanto più
    capital intensive sarà il settore, tante meno società saranno in grado di
    competere investendo simili capitali»):

    · banche e assicurazioni. La cassa non è liquidità in eccesso, è la materia
      prima del mestiere: sottrarla dava a Allianz un capitale investito di
      −504 miliardi. Il capitale che serve davvero per entrare nel settore è
      quello di vigilanza, cioè il patrimonio netto, e si usa quello.
    · capitale investito negativo fuori dalle finanziarie (Booking, Airbnb,
      Fortinet: cassa netta e patrimonio eroso dai buyback). Lì il numero non
      dice "nessuna barriera", non dice nulla: la casella resta vuota, come il
      foglio prevede per i driver non applicabili.

    Ritorna (cin_in_euro, motivo_esclusione).
    """
    if not eur_rate:
        return None, "cambio"
    ind = (industry or "").lower()
    if any(k in ind for k in FINANZIARIE):
        return equity[i2] * eur_rate, "patrimonio"
    cin = equity[i2] + stdebt[i2] + ltdebt[i2] - cash[i2] - stinv[i2]
    if cin <= 0:
        return cin * eur_rate, "negativo"
    return cin * eur_rate, None


def _rnd_su_ricavi(rnd, rev):
    """R&S su ricavi. La slide 14 chiede di verificare che il rapporto sia
    stabile e, se le percentuali divergono in modo rilevante, di prendere la
    media dei tre esercizi: qui la media dei tre si usa sempre, che è il caso
    generale di cui il singolo anno è il caso particolare."""
    quozienti = [rnd[k] / rev[k] for k in range(3) if rev[k]]
    return _avg(quozienti) if quozienti else 0.0


def _score_azionariato(insiders, mktcap_eur, ltdebt):
    """Riga 39 del foglio, su scala 0-7. Le due dimensioni che la slide chiede
    sono: c'è una proprietà forte alle spalle (famiglia, Stato, fondatore), e
    la società ha accesso al mercato dei capitali.

    · L'ancoraggio si legge dalla quota in mano a insider e soci strategici:
      Ferrari 30% (Exor, famiglia Agnelli), Eni 36% (Stato italiano) contro lo
      0,09% di Microsoft, che è ad azionariato diffuso.
    · L'accesso ai mercati la slide 26 lo verifica cercando obbligazioni della
      società scambiate sul mercato: qui è la presenza di debito a lungo unita
      alla dimensione, perché una società da decine di miliardi colloca
      un'emissione quando vuole.

    Quello che NON si misura è la ricchezza del proprietario, che è metà della
    definizione del foglio, e la regola della slide 31 sui fondi di private
    equity: i dati di Yahoo non distinguono un fondo attivista da un ETF
    indicizzato."""
    if insiders is None:
        return None, None
    accesso = 2 if (mktcap_eur or 0) >= 10000 and ltdebt > 0 else \
              1 if (mktcap_eur or 0) >= 1000 or ltdebt > 0 else 0
    ancora = 2 if insiders >= 0.25 else 1 if insiders >= 0.05 else 0
    tabella = {                      # (ancoraggio, accesso) → score
        (2, 2): 7, (2, 1): 6, (2, 0): 5,
        (1, 2): 6, (1, 1): 5, (1, 0): 3,
        (0, 2): 5, (0, 1): 3, (0, 0): 1,
    }
    return tabella[(ancora, accesso)], accesso


def _score_management(gov_risk):
    """Riga 35 del foglio. CV del CEO, track record e giudizio Glassdoor non
    sono esposti da nessuna fonte gratuita; la slide 22 aggiunge però al driver
    la stabilità della corporate governance, e quella si misura: ISS
    Shareholder Rights Risk, da 1 (migliore) a 10 (peggiore). Il punteggio
    parte dal valore neutro e si muove solo su quella componente, perché è
    l'unica delle due che i dati coprono."""
    if gov_risk is None:
        return 5
    if gov_risk <= 2: return 6
    if gov_risk <= 4: return 5
    if gov_risk <= 6: return 4
    if gov_risk <= 8: return 3
    return 2


def _volatilita_settore(rev, ebitda, est_rev, est_ebitda):
    """Indice di volatilità del foglio, celle K16:Q16.

        Ebitda margin(t) = Ebitda(t) / Ricavi(t)   per t-2, t-1, t, t+1
        Indice = DEV.ST(margini) / MEDIA(margini)

    Nota: sono QUATTRO anni, tre consuntivi più il primo di stima, ed è la
    volatilità del MARGINE, non quella dei ricavi. Prima il sito misurava la
    deviazione standard dei ricavi, che su una società in crescita regolare
    risulta altissima pur senza alcuna instabilità dei margini."""
    import statistics
    margini = []
    for r, e in list(zip(rev, ebitda))[:3] + [(est_rev[0], est_ebitda[0])]:
        if r:
            margini.append(e / r)
    if len(margini) < 2:
        return None, False
    media = _avg(margini)
    if not media:
        return None, False
    indice = statistics.stdev(margini) / abs(media)
    # Il rapporto perde significato quando il margine medio passa per lo zero:
    # Boeing, con margini da +8,2% a −11,5%, ha una media di −0,1% e l'indice
    # esce a 8.404%. Non è una misura di volatilità, è una divisione per quasi
    # zero. Il giudizio però non cambia — un margine che cambia segno è il caso
    # limite dell'instabilità — quindi lo score resta il minimo e si segnala
    # che il numero non va letto.
    affidabile = media > 0 and indice <= 1.0
    return indice, affidabile


def _stagionalita(quarters, fiscal_end, growth):
    """Quota di ricavi del semestre più pesante, celle J20:L20 del foglio.

    Il foglio chiede i ricavi di un semestre sul totale dell'anno; qui i due
    semestri si ricostruiscono da quattro trimestri consecutivi allineati
    all'ultimo esercizio chiuso.

    La slide avverte di applicare l'indice «con buonsenso»: in una growth stock
    il secondo semestre è più alto del primo solo perché la società cresce, e
    questo non la rende stagionale. Il buonsenso è qui una regola: ogni
    trimestre viene riportato al centro dell'anno con il tasso di crescita
    della società, così resta la sola oscillazione infra-annuale."""
    if not quarters or len(quarters) < 4:
        return None
    scelti = [q for q in quarters if fiscal_end and q["date"] <= fiscal_end][-4:]
    if len(scelti) < 4:
        scelti = quarters[-4:]
    v = [_num(q.get("revenue")) for q in scelti]
    if any(x is None or x <= 0 for x in v):
        return None
    g = max(min(growth or 0.0, 1.0), -0.5)
    adj = [v[i] * (1.0 + g) ** (-(i - 1.5) / 4.0) for i in range(4)]
    h1, h2 = adj[0] + adj[1], adj[2] + adj[3]
    tot = h1 + h2
    return max(h1, h2) / tot if tot > 0 else None


def _business_scores(cc, rev, ebitda, em, eim, net, equity, rnd, rev2, mktcap_abs,
                     est_rev, est_ebitda, quarters, fiscal_end,
                     stdebt, ltdebt, cash, stinv, industry, profile):
    """Dieci driver del foglio "Profilo di business".

    I cinque sector-specific sono calcolati sui dati; dei company-specific
    restano per ora le euristiche precedenti (arrivano con le prossime slide).
    Ritorna (scores, misure) dove `misure` sono le grandezze intermedie che il
    foglio mostra a fianco della tabella e che il sito espone a schermo."""
    i2 = 2
    eur = _num(profile.get("eurRate")) or None
    # mktcap_abs arriva come price × shares con le azioni già in milioni: è
    # quindi ESSO STESSO in milioni, e dividerlo ancora per un milione lo
    # riduceva di un fattore 1.000.000 (Microsoft usciva con una
    # capitalizzazione di 3,5 milioni di euro invece di 3.500 miliardi, e
    # l'accesso ai mercati risultava "limitato")
    mktcap_eur = mktcap_abs * eur if eur else None               # in milioni di euro

    # 6 · Barriere all'entrata — il CIN, unico dei tre criteri della riga 27 che
    # sia leggibile dai dati (gli altri due, concessioni e brevetti, stanno nella
    # relazione sulla gestione). La riga li lega con una "o": bastarne uno per
    # entrare nella fascia, quindi calcolare sul solo CIN può sottostimare la
    # barriera di chi ha brevetti forti e poco capitale, mai sovrastimarla.
    cin, cin_nota = _capitale_investito_netto(equity, stdebt, ltdebt, cash, stinv, i2, eur, industry)
    cin_escluso = cin is None or cin_nota in ("cambio", "negativo")

    # 7 · Rischio tecnologico — media dei tre esercizi (slide 14)
    rnd_ratio = _rnd_su_ricavi(rnd, rev)
    ind = (industry or "").lower()
    # Due modi di restare in bianco, ed è la stessa casella vuota del foglio:
    #  · il settore in cui la slide dice che il rischio è trascurabile;
    #  · la società che non espone affatto la voce R&S nel conto economico —
    #    Eni non la pubblica, e leggere quel vuoto come "zero spese in ricerca"
    #    le assegnava il punteggio minimo per un dato che semplicemente non c'è.
    tech_settore = any(k in ind for k in NO_TECH_KEYWORDS)
    tech_assente = all(not rnd[k] for k in range(3))
    tech_escluso = tech_settore or tech_assente

    # 9 · Azionariato e accesso ai mercati
    insiders = _num(profile.get("insidersPct")) if profile.get("insidersPct") is not None else None
    az_score, az_accesso = _score_azionariato(insiders, mktcap_eur, ltdebt[i2])

    # 8 · Qualità del management
    gov = _num(profile.get("governanceRisk")) if profile.get("governanceRisk") else None

    # 2 · Crescita del settore. La slide indica il CAGR di mercato e, quando non
    # reperibile, autorizza esplicitamente il CAGR dei ricavi della società
    # come proxy: «(528.931/280.522)^(1/3)-1 = 23,5%, valore molto simile al 20%
    # indicato da Nielsen». Cioè ultimo consuntivo → terzo anno di stima, 3 anni.
    # In build.py questo valore viene sostituito, dove possibile, dal CAGR
    # aggregato del settore sull'universo coperto, che è il dato che la slide
    # chiede davvero.
    cagr_co = _cagr(rev[2], est_rev[2], 3)

    # 3 · Volatilità del settore
    vol, vol_ok = _volatilita_settore(rev, ebitda, est_rev, est_ebitda)

    # 4 · Stagionalità del settore. Il trend con cui si scorpora la crescita è
    # la media geometrica fra crescita consuntiva (t-1 → t) e attesa (t → t+1):
    # i quattro trimestri usati stanno a cavallo dei due esercizi, e prendere
    # solo quella passata sottocorregge le società in accelerazione — Micron
    # usciva "stagionale al 68%" per un ciclo dei semiconduttori in salita.
    g_indietro = _cagr(rev[1], rev[2], 1)
    g_avanti = _cagr(rev[2], est_rev[0], 1)
    g_centro = ((1 + g_indietro) * (1 + g_avanti)) ** 0.5 - 1
    stag = _stagionalita(quarters, fiscal_end, g_centro)

    scores = {
        # 1 · Rischio paese. Il foglio vuole la quota di ricavi della prima
        # regione, che sta nel segment reporting e non è esposta da nessuna
        # fonte gratuita: resta il rischio del paese di domicilio, dichiarato
        # come approssimazione e non come il driver.
        "paese": COUNTRY_SCORE.get(cc, 4),
        "crescita": _score_band(-cagr_co, BAND_CRESCITA),
        "volatilita": (_score_band(vol, BAND_VOLATILITA) if vol_ok else 0) if vol is not None else 3,
        "stagionalita": _score_band(stag, BAND_STAGIONE) if stag is not None else 5,
        # 5 · Situazione competitiva: sostituita in build.py con la quota di
        # mercato e la concentrazione del settore sull'universo coperto
        "concentrazione": 5,
        "barriere": None if cin_escluso else _score_band(-cin, BAND_BARRIERE),
        # None = casella lasciata vuota nel foglio: il driver esce dalla media
        "tecnologia": None if tech_escluso else _score_band(-rnd_ratio, BAND_TECNOLOGIA),
        "management": _score_management(gov),
        "azionariato": az_score if az_score is not None else 5,
        # 10 · Diversificazione: vuole i ricavi della divisione principale, che
        # stanno nel segment reporting e non sono esposti da fonti gratuite
        "diversificazione": 4,
    }
    misure = {
        "paeseFonte": "domicilio",
        "cagrSocieta": round(cagr_co, 4),
        "volatilita": round(vol, 4) if vol is not None else None,
        "volatilitaAffidabile": vol_ok,
        "stagionalita": round(stag, 4) if stag is not None else None,
        "rndSuRicavi": round(rnd_ratio, 4),
        "cinEur": round(cin, 1) if cin is not None else None,
        "cinNota": cin_nota,
        "techEscluso": tech_escluso,
        "techMotivo": "settore" if tech_settore else ("nonRiportata" if tech_assente else None),
        "insiders": round(insiders, 4) if insiders is not None else None,
        "accessoMercati": az_accesso,
        "governanceRisk": gov,
    }
    return scores, misure


def _qualitative(fwd_cagr, em, beta, ffo, capex, net, equity, price_hist, fin,
                 ebitda, cash, stinv, stdebt, ltdebt, est_ltdebt, profile, cc):
    """I dodici driver della «check list» del profilo di mercato qualitativo.
    Ritorna (valori, misure): le misure sono le grandezze da cui ogni giudizio
    è ricavato, che il sito espone sotto la domanda."""
    i2 = 2
    fcf = [ffo[k] + capex[k] for k in range(3)]

    # 7 · FCF conversion (slide 17): «si calcola rapportando il Free Cash Flow
    # all'Ebitda» — media degli ultimi 3 anni. Prima si rapportava all'UTILE
    # NETTO, che è un altro indice: su Microsoft dava 68% per pura coincidenza,
    # su una società con molti ammortamenti o molte imposte no.
    conv = _avg([fcf[k] / ebitda[k] for k in range(3) if ebitda[k] > 0])
    if conv != conv:
        q7 = 0
    elif conv > 0.80: q7 = 2
    elif conv > 0.40: q7 = 1
    elif conv > 0: q7 = 0
    else: q7 = -1

    # 6 · Autonomia finanziaria (slide 14-15): due verifiche in sequenza —
    # il FCF atteso è mediamente positivo? se non lo è, il leverage regge o il
    # FCF negativo rischia di assorbire tutta la cassa a bilancio?
    fcf_att = _avg(fin["_fcfEst"]) if fin.get("_fcfEst") else 0.0
    liquidita = cash[i2] + stinv[i2]
    brucia = -sum(x for x in (fin.get("_fcfEst") or []) if x < 0)
    lev_peggiora = (est_ltdebt[2] + stdebt[i2] - cash[i2] - stinv[i2]) > \
                   (ltdebt[i2] + stdebt[i2] - cash[i2] - stinv[i2]) * 1.5
    if fcf_att > 0:
        q6 = 0
    elif brucia > liquidita or lev_peggiora:
        q6 = -2                       # servirà un aumento di capitale
    else:
        q6 = -1                       # FCF negativo ma leverage in equilibrio

    roe = _avg([net[k] / equity[k] if equity[k] else float("nan") for k in range(3)])
    q9 = 1 if roe > 0.15 else (0 if roe >= 0.04 else -1)

    # 11 · TSR a 5 anni, dividendi inclusi (slide 26). Prima si usava la
    # crescita del solo PREZZO su tre chiusure d'esercizio, cioè due anni
    # senza dividendi: su un titolo ad alto dividendo sottostimava di parecchio.
    tsr = _num(profile.get("tsr5y")) if profile.get("tsr5y") is not None else None
    if tsr is None:
        tsr = _cagr(price_hist[0], price_hist[-1], len(price_hist) - 1) if len(price_hist) > 1 and price_hist[0] else 0.0
        tsr_fonte = "prezzo"
    else:
        tsr_fonte = "tsr5y"
    q11 = 1 if tsr > 0.15 else (0 if tsr >= 0 else -1)

    # 5 · Short interest (slide 11-12): sopra il 15% del flottante penalizza.
    # Yahoo lo espone solo sugli americani, che è anche l'unico mercato in cui
    # la slide dice che il driver abbia senso.
    short = _num(profile.get("shortPctFloat")) if profile.get("shortPctFloat") is not None else None
    q5 = -1 if (short is not None and short > 0.15) else 0

    valori = [
        1 if fwd_cagr > 0.25 else 0,   # 1 CAGR>25%
        1 if em > 0.40 else 0,         # 2 brand/tech forte (proxy: margine alto)
        0,                             # 3 concentrazione critica (n.d.)
        0 if beta < 1.3 else -1,       # 4 beta<1.3
        q5,                            # 5 short interest
        q6,                            # 6 autonomia finanziaria
        q7,                            # 7 FCF conversion
        0,                             # 8 fondatore >5% (n.d.)
        q9,                            # 9 ROE medio
        0,                             # 10 ESG (n.d.)
        q11,                           # 11 TSR 5y
        0,                             # 12 chiarezza bilancio (n.d.)
    ]
    misure = {
        "cagrAtteso": round(fwd_cagr, 4),
        "ebitdaMargin": round(em, 4),
        "beta": round(beta, 3),
        "shortPctFloat": round(short, 4) if short is not None else None,
        "fcfAtteso": round(fcf_att, 1),
        "cassa": round(liquidita, 1),
        "fcfConversion": round(conv, 4) if conv == conv else None,
        "roe": round(roe, 4) if roe == roe else None,
        "tsr5y": round(tsr, 4) if tsr is not None else None,
        "tsrFonte": tsr_fonte,
    }
    return valori, misure
