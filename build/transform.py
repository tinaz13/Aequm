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
    ebitda = []
    for k, y in enumerate(yrs):
        e = _num(inc.get(y, {}).get("ebitda"))
        ebitda.append((e / MLN) if e else (ebit[k] + da[k]))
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
    # CCN vero (slide): Crediti commerciali + Magazzino − Debiti commerciali
    ccn = [(B(y, "accountsReceivables") + B(y, "inventory") - B(y, "accountPayables")) / MLN for y in yrs]

    # ---- RENDICONTO (consuntivi, in mln) ----
    ocf = [C(y, "operatingCashFlow") / MLN for y in yrs]
    dwc = [C(y, "changeInWorkingCapital") / MLN for y in yrs]
    ffo = [ocf[k] - dwc[k] for k in range(3)]
    capex = [C(y, "capitalExpenditure") / MLN for y in yrs]       # negativo
    # API "stable": i dividendi sono in netDividendsPaid (fallback: commonDividendsPaid)
    div = [(_num(cf.get(y, {}).get("netDividendsPaid")) or _num(cf.get(y, {}).get("commonDividendsPaid"))) / MLN for y in yrs]
    buyback = [C(y, "commonStockRepurchased") / MLN for y in yrs]
    div = [div[k] + buyback[k] for k in range(3)]                 # dividendi + buyback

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
    if net[i2] > 0:
        payout = min(max(-div[i2] / net[i2], 0.0), 1.5)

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
    est_cash = [cash[i2]] * 3
    est_stinv = [stinv[i2]] * 3
    est_stdebt = [stdebt[i2]] * 3
    est_minor = [minor[i2]] * 3
    est_ffo = [est_ebitda[k] * ffo_ebitda for k in range(3)]
    est_dwc = [dwc[i2]] * 3
    est_capex = [-est_rev[k] * capex_pct for k in range(3)]
    est_div = [-payout * est_net[k] for k in range(3)]

    # PFN e equity proiettati -> ltDebt e equity di stima
    pfn2 = stdebt[i2] + ltdebt[i2] - cash[i2] - stinv[i2]
    est_ltdebt, est_equity = [], []
    pfn_prev, eq_prev = pfn2, equity[i2]
    for k in range(3):
        cfo_k = est_ffo[k] + est_dwc[k]
        fcf_k = cfo_k + est_capex[k]
        delta_pfn = fcf_k + est_div[k]         # dividendi negativi
        pfn_prev = pfn_prev - delta_pfn
        est_ltdebt.append(pfn_prev + est_cash[k] + est_stinv[k] - est_stdebt[k])
        eq_prev = eq_prev + est_net[k] + est_div[k]
        est_equity.append(eq_prev)

    fin = {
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
    g_terminal = min(max(0.02 + wacc["crp"] * 0.0, 0.015), 0.03)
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
    biz = _business_scores(cc, rev, ebitda, ebitda_margin, ebit_margin,
                           net, equity, rnd, rev2, price * shares)
    qual = _qualitative(fwd_cagr, ebitda_margin, beta_co, ffo, capex, net, equity,
                        price_hist, fin)
    liq = {
        "committedLines": round(cash[i2] * 0.3, 1), "capitalIncrease": 0,
        "assetDisposals": 0, "otherSources": 0, "assetPurchases": 0,
        "announcedDividends": round(-est_div[0], 1) if est_div[0] < 0 else 0,
        "otherUses": 0,
    }

    col1, col2 = _color(ticker)
    return {
        "ticker": ticker,
        "name": profile.get("companyName") or quote.get("name") or ticker,
        "exchange": profile.get("exchange") or profile.get("exchangeShortName") or "",
        "sector": (profile.get("sector") or "") + (" — " + profile.get("industry") if profile.get("industry") else ""),
        "country": COUNTRY_IT.get(cc, profile.get("country") or ""),
        "currency": profile.get("currency") or "USD",
        "color1": col1, "color2": col2,
        "price": round(price, 4), "shares": round(shares, 3),
        "years": yrs, "estYears": est_yrs,
        "fin": {k: (v if v is None else [round(x, 4) for x in v]) for k, v in fin.items()},
        "priceHist": [round(x, 4) for x in price_hist],
        "sharesHist": [round(x, 3) for x in shares_hist],
        "business": biz,
        "liquidity": liq,
        "qualitative": qual,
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


def _business_scores(cc, rev, ebitda, em, eim, net, equity, rnd, rev2, mktcap_abs):
    import statistics
    def band(v, cuts, scores):
        for c, s in zip(cuts, scores):
            if v >= c:
                return s
        return scores[-1]
    # volatilità ricavi (dev.std/media)
    vol = (statistics.pstdev(rev) / (sum(rev) / len(rev))) if len(rev) > 1 and sum(rev) else 0.1
    growth = _cagr(rev[0], rev[2], 2)
    rnd_ratio = rnd[2] / rev2 if rev2 else 0.0
    roe = _avg([net[k] / equity[k] if equity[k] else float("nan") for k in range(3)])
    size_mld = (rev2 * 1_000_000) / 1e9  # rev2 è in mln
    return {
        "paese": COUNTRY_SCORE.get(cc, 4),
        "crescita": band(growth, [0.05, 0.02, 0.01, 0.0], [7, 5, 3, 2, 1]),
        "volatilita": band(-vol, [-0.05, -0.10, -0.20, -1], [7, 5, 3, 1]),
        "stagionalita": 5,
        "concentrazione": band(em, [0.35, 0.22, 0.12, 0.05], [10, 8, 6, 4, 2]),
        "barriere": band(eim, [0.30, 0.20, 0.12, 0.06], [11, 9, 6, 4, 2]),
        "tecnologia": band(rnd_ratio, [0.08, 0.06, 0.04, 0.0], [7, 6, 5, 4, 3]),
        "management": 5,
        "azionariato": 5,
        "diversificazione": 4,
    }


def _qualitative(fwd_cagr, em, beta, ffo, capex, net, equity, price_hist, fin):
    # cash conversion ~ (FFO+capex)/utile netto sull'ultimo anno
    i2 = 2
    fcf2 = ffo[i2] + capex[i2]
    cc_ratio = fcf2 / net[i2] if net[i2] else 0.0
    if cc_ratio > 0.8: q7 = 2
    elif cc_ratio > 0.4: q7 = 1
    elif cc_ratio > 0: q7 = 0
    else: q7 = -1
    # autonomia finanziaria
    if fcf2 > 0: q6 = 0
    elif fcf2 < 0: q6 = -1
    else: q6 = 0
    roe = _avg([net[k] / equity[k] if equity[k] else float("nan") for k in range(3)])
    q9 = 1 if roe > 0.15 else (0 if roe >= 0.04 else -1)
    # TSR ~ crescita prezzo storico
    tsr = _cagr(price_hist[0], price_hist[-1], len(price_hist) - 1) if len(price_hist) > 1 and price_hist[0] else 0.0
    q11 = 1 if tsr > 0.15 else (0 if tsr >= 0 else -1)
    return [
        1 if fwd_cagr > 0.25 else 0,   # 1 CAGR>25%
        1 if em > 0.40 else 0,         # 2 brand/tech forte (proxy: margine alto)
        0,                             # 3 concentrazione critica (n.d.)
        0 if beta < 1.3 else -1,       # 4 beta<1.3
        0,                             # 5 short interest (n.d.)
        q6,                            # 6 autonomia finanziaria
        q7,                            # 7 cash conversion
        0,                             # 8 fondatore >5% (n.d.)
        q9,                            # 9 ROE medio
        0,                             # 10 ESG (n.d.)
        q11,                           # 11 TSR 5y
        0,                             # 12 chiarezza bilancio (n.d.)
    ]
