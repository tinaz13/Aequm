#!/usr/bin/env python3
"""
Aequm — Adattatore Yahoo Finance
--------------------------------
Scarica i dati da Yahoo (libreria yfinance) e li rimette nella STESSA forma
che produce l'API di Financial Modeling Prep, così `transform.py` funziona
identico senza toccarlo: tutta la logica del modello (riclassifiche, rating,
WACC, DCF, multipli) resta una sola, condivisa fra le due fonti.

Perché Yahoo: il piano gratuito FMP sblocca solo 44 dei 245 titoli
dell'universo (gli altri rispondono 402) e nessuna società europea. Yahoo è
gratuito, senza chiave e copre anche Milano/Parigi/Francoforte/Amsterdam/
Madrid/Zurigo/Londra.

ATTENZIONE: yfinance NON è un'API ufficiale, interroga gli endpoint interni di
Yahoo e può cambiare senza preavviso. Per questo build.py, se un titolo
fallisce, TIENE il dato vecchio invece di cancellarlo.

Uso diretto (diagnostica su un titolo):
    python3 yahoo.py AAPL
"""

import datetime
import math
import sys
import warnings

warnings.filterwarnings("ignore")

try:
    import yfinance as yf
except ImportError:                                     # pragma: no cover
    yf = None

MLN = 1e6

# ----------------------------------------------------------------------
# Nomi delle voci in Yahoo: si prova in ordine, si prende la prima presente.
# (i nomi variano da società a società, per questo servono le alternative)
# ----------------------------------------------------------------------
INC = {
    "revenue":                        ["Total Revenue", "Operating Revenue"],
    "operatingIncome":                ["Operating Income", "Total Operating Income As Reported", "EBIT"],
    "ebitda":                         ["EBITDA", "Normalized EBITDA"],
    "netIncome":                      ["Net Income", "Net Income Common Stockholders",
                                       "Net Income From Continuing Operation Net Minority Interest"],
    "interestExpense":                ["Interest Expense", "Interest Expense Non Operating"],
    "researchAndDevelopmentExpenses": ["Research And Development"],
    "incomeBeforeTax":                ["Pretax Income"],
    "incomeTaxExpense":               ["Tax Provision"],
    "depreciationAndAmortization":    ["Reconciled Depreciation"],
    "weightedAverageShsOutDil":       ["Diluted Average Shares", "Basic Average Shares"],
}
BAL = {
    "cashAndCashEquivalents":  ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"],
    "shortTermInvestments":    ["Other Short Term Investments"],
    "shortTermDebt":           ["Current Debt", "Current Debt And Capital Lease Obligation"],
    "longTermDebt":            ["Long Term Debt", "Long Term Debt And Capital Lease Obligation"],
    "totalStockholdersEquity": ["Stockholders Equity", "Common Stock Equity", "Total Equity Gross Minority Interest"],
    "minorityInterest":        ["Minority Interest"],
    "accountsReceivables":     ["Accounts Receivable", "Receivables"],
    "inventory":               ["Inventory"],
    "accountPayables":         ["Accounts Payable", "Payables"],
}
CF = {
    "operatingCashFlow":           ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"],
    "changeInWorkingCapital":      ["Change In Working Capital"],
    "capitalExpenditure":          ["Capital Expenditure"],
    "netDividendsPaid":            ["Cash Dividends Paid", "Common Stock Dividend Paid"],
    "commonStockRepurchased":      ["Repurchase Of Capital Stock"],
    "depreciationAndAmortization": ["Depreciation And Amortization", "Depreciation Amortization Depletion"],
}

# Yahoo dà il paese per esteso, il modello lavora con la sigla ISO a 2 lettere
# (serve per il country risk premium in market_params.json)
COUNTRY_ISO = {
    "United States": "US", "Italy": "IT", "France": "FR", "Germany": "DE",
    "Spain": "ES", "Netherlands": "NL", "Switzerland": "CH", "United Kingdom": "GB",
    "Sweden": "SE", "Denmark": "DK", "Finland": "FI", "Belgium": "BE",
    "Ireland": "IE", "Portugal": "PT", "Austria": "AT", "Norway": "NO",
    "Luxembourg": "LU", "Jersey": "GB", "Bermuda": "US", "Cayman Islands": "US",
}


def _f(v):
    """Valore numerico pulito: i NaN di pandas diventano None."""
    if v is None:
        return None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else x


def _pick(df, col, names):
    """Primo valore disponibile fra le righe `names` per la colonna `col`."""
    if df is None or df.empty:
        return None
    for n in names:
        if n in df.index:
            v = _f(df.loc[n, col])
            if v is not None:
                return v
    return None


def _statement_rows(df, mapping):
    """DataFrame Yahoo -> lista di record in stile FMP (uno per esercizio)."""
    rows = []
    if df is None or df.empty:
        return rows
    for col in df.columns:
        try:
            date = col.date().isoformat()
            year = col.year
        except AttributeError:
            continue
        rec = {"date": date, "calendarYear": str(year)}
        for field, names in mapping.items():
            v = _pick(df, col, names)
            if v is not None:
                rec[field] = v
        rows.append(rec)
    return rows


# ----------------------------------------------------------------------
# Cambi valutari
# ----------------------------------------------------------------------
# Molte società europee QUOTANO in una valuta e pubblicano i BILANCI in
# un'altra: AstraZeneca quota in penny inglesi ma redige i conti in dollari,
# Equinor quota in corone norvegesi con conti in dollari. Senza conversione il
# confronto prezzo/target price sarebbe privo di senso (per Londra sbagliato
# di ~100 volte, visto che il penny è 1/100 di sterlina).
# Si converte quindi il prezzo NELLA valuta di bilancio, usando il cambio
# storico alla data di ciascun esercizio (non quello di oggi) perché i
# multipli storici pesano sul target price.
# ----------------------------------------------------------------------
_FX_CACHE = {}


def _fx_hist(base, quote):
    """Serie mensile del cambio base->quote (None se non disponibile)."""
    key = (base, quote)
    if key in _FX_CACHE:
        return _FX_CACHE[key]
    series = None
    try:
        h = yf.Ticker(f"{base}{quote}=X").history(period="10y", interval="1mo", auto_adjust=False)
        if h is not None and not h.empty:
            h.index = h.index.tz_localize(None)
            series = h
    except Exception:
        series = None
    _FX_CACHE[key] = series
    return series


def _fx_rate(base, quote, when=None):
    """Cambio base->quote alla data indicata (o l'ultimo disponibile)."""
    if base == quote:
        return 1.0
    h = _fx_hist(base, quote)
    if h is None or h.empty:
        return None
    try:
        if when is not None:
            upto = h.loc[:when]
            if not upto.empty:
                return _f(upto["Close"].iloc[-1])
        return _f(h["Close"].iloc[-1])
    except Exception:
        return None


def _normalize_ccy(ccy):
    """GBp (penny) -> GBP con il fattore di conversione da applicare."""
    if ccy == "GBp" or ccy == "GBX":
        return "GBP", 0.01
    return (ccy or "USD").upper(), 1.0


def _fiscal_year_price(hist, when):
    """Prezzo di chiusura all'ultima seduta utile della data di bilancio."""
    if hist is None or hist.empty:
        return None
    try:
        upto = hist.loc[:when]
        if upto.empty:
            return None
        return _f(upto["Close"].iloc[-1])
    except Exception:
        return None


def fetch_company(ticker):
    """Ritorna il dict nel formato atteso da transform.transform(), o None."""
    if yf is None:
        raise RuntimeError("yfinance non installato: pip3 install yfinance")

    t = yf.Ticker(ticker)
    inc_df, bal_df, cf_df = t.income_stmt, t.balance_sheet, t.cash_flow
    if inc_df is None or inc_df.empty:
        return None

    income = _statement_rows(inc_df, INC)
    balance = _statement_rows(bal_df, BAL)
    cashflow = _statement_rows(cf_df, CF)
    if len(income) < 3 or len(balance) < 3 or len(cashflow) < 3:
        return None

    # D&A: se manca nel conto economico si prende dal rendiconto
    da_by_year = {r["calendarYear"]: r.get("depreciationAndAmortization") for r in cashflow}
    for r in income:
        if not r.get("depreciationAndAmortization"):
            v = da_by_year.get(r["calendarYear"])
            if v:
                r["depreciationAndAmortization"] = v

    try:
        info = t.info or {}
    except Exception:
        info = {}

    # ---- prezzi e azioni per esercizio (FMP li dà in "enterprise-values") ----
    try:
        hist = t.history(period="10y", interval="1mo", auto_adjust=False)
    except Exception:
        hist = None
    if hist is not None and not hist.empty:
        hist.index = hist.index.tz_localize(None)

    # valuta di quotazione vs valuta di bilancio: si porta tutto sulla seconda
    fin_ccy = (info.get("financialCurrency") or info.get("currency") or "USD").upper()
    quote_ccy, sub_unit = _normalize_ccy(info.get("currency"))

    def _convert(value, when, sub):
        if value is None:
            return None
        v = value * sub
        if quote_ccy == fin_ccy:
            return v
        rate = _fx_rate(quote_ccy, fin_ccy, when)
        return v * rate if rate else None

    def to_fin(value, when=None):
        """PREZZI: quotati nella sotto-unità (penny) -> valuta di bilancio."""
        return _convert(value, when, sub_unit)

    def to_fin_cap(value, when=None):
        """CAPITALIZZAZIONE: Yahoo la dà già nell'unità PRINCIPALE (sterline,
        non penny) anche quando il prezzo è in penny. Applicarle la stessa
        divisione per 100 del prezzo la sottostimava di 100 volte e, di
        conseguenza, faceva sbagliare di 100 volte il numero di azioni."""
        return _convert(value, when, 1.0)

    bal_by_year = {r["calendarYear"]: r for r in balance}
    shares_now = _f(info.get("sharesOutstanding"))
    price = to_fin(_f(info.get("currentPrice")) or _f(info.get("regularMarketPrice")))
    mktcap = to_fin_cap(_f(info.get("marketCap")))

    # Azioni: nelle società con più categorie di titoli (es. Volkswagen, che ha
    # ordinarie VOW.DE e privilegiate VOW3.DE) Yahoo riporta in
    # `sharesOutstanding` le sole azioni della linea quotata, mentre la
    # capitalizzazione copre TUTTA la società — la stessa a cui si riferiscono i
    # bilanci. Usare il numero parziale gonfierebbe il target price per azione.
    # Se i due dati divergono di oltre il 20%, si preferisce mercato/prezzo.
    # (va fatto QUI: il conteggio serve subito dopo per enterprise value e stime)
    if mktcap and price:
        implied = mktcap / price
        if implied > 0 and (not shares_now or abs(implied - shares_now) / implied > 0.20):
            shares_now = implied

    ev_rows = []
    for r in income:
        y = r["calendarYear"]
        px = to_fin(_fiscal_year_price(hist, r["date"]), r["date"])
        shares = r.get("weightedAverageShsOutDil") or shares_now
        b = bal_by_year.get(y, {})
        net_debt = ((b.get("shortTermDebt") or 0) + (b.get("longTermDebt") or 0)
                    - (b.get("cashAndCashEquivalents") or 0) - (b.get("shortTermInvestments") or 0))
        rec = {"date": r["date"], "calendarYear": y}
        if px and shares:
            rec["stockPrice"] = px
            rec["numberOfShares"] = shares
            rec["enterpriseValue"] = px * shares + net_debt
        ev_rows.append(rec)

    # ---- stime analisti: Yahoo copre l'anno in corso (0y) e il successivo (+1y) ----
    estimates = []
    try:
        last_year = max(int(r["calendarYear"]) for r in income)
        rev_est = t.revenue_estimate
        eps_est = t.earnings_estimate
        for offset, key in ((1, "0y"), (2, "+1y")):
            rec = {"calendarYear": str(last_year + offset)}
            if rev_est is not None and key in rev_est.index:
                v = _f(rev_est.loc[key, "avg"])
                if v:
                    rec["revenueAvg"] = v
            if eps_est is not None and key in eps_est.index and shares_now:
                eps = _f(eps_est.loc[key, "avg"])
                if eps:
                    rec["netIncomeAvg"] = eps * shares_now
            if len(rec) > 1:
                estimates.append(rec)
    except Exception:
        pass          # senza stime transform.py usa le sue euristiche di crescita

    country = COUNTRY_ISO.get(info.get("country") or "", (info.get("country") or "US")[:2].upper())
    if not price and ev_rows and ev_rows[0].get("stockPrice"):
        price = ev_rows[0].get("stockPrice")

    profile = [{
        "companyName": info.get("longName") or info.get("shortName") or ticker,
        "exchange": info.get("fullExchangeName") or info.get("exchange") or "",
        "sector": info.get("sector") or "",
        "industry": info.get("industry") or "",
        "country": country,
        "currency": fin_ccy,
        "beta": _f(info.get("beta")) or 1.0,
        "price": price,
        "marketCap": mktcap,
    }]
    quote = [{
        "price": price,
        "sharesOutstanding": shares_now,
        "marketCap": mktcap,
        "name": profile[0]["companyName"],
    }]

    return {
        "income": income,
        "balance": balance,
        "cashflow": cashflow,
        "ev": ev_rows,
        "estimates": estimates,
        "profile": profile,
        "quote": quote,
    }


def _diagnostica(ticker):
    d = fetch_company(ticker)
    if not d:
        print(f"{ticker}: nessun dato")
        return
    p = d["profile"][0]
    print(f"{ticker} — {p['companyName']} · {p['exchange']} · {p['sector']} · {p['country']} · {p['currency']}")
    print(f"  prezzo {p['price']} · beta {p['beta']} · azioni {d['quote'][0]['sharesOutstanding']}")
    print(f"  esercizi: {[r['calendarYear'] for r in d['income']]}")
    print(f"  ricavi (mln): {[round((r.get('revenue') or 0)/MLN) for r in d['income']]}")
    print(f"  stime: {[(r['calendarYear'], round((r.get('revenueAvg') or 0)/MLN)) for r in d['estimates']]}")
    print(f"  EV per anno: {[round((r.get('enterpriseValue') or 0)/MLN) for r in d['ev']]}")


if __name__ == "__main__":
    for sym in (sys.argv[1:] or ["AAPL"]):
        _diagnostica(sym)
        print()
