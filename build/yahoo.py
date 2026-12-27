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
    # Risultato operativo. L'ordine conta: Yahoo espone spesso DUE righe
    # diverse, e solo "EBIT" riconcilia con l'EBITDA che pubblica —
    # Eni 2025: EBIT 13.948 + ammortamenti 7.349 = 21.297 = EBITDA riportato,
    # mentre "Operating Income" vale 4.506 perché è al netto di svalutazioni e
    # oneri non ricorrenti. Prendendo quest'ultimo, l'Ebitda ricostruito come
    # Ebit + ammortamenti usciva più BASSO dell'Ebit stesso in 23 società.
    # Ultimo ripiego "Pretax Income": nelle banche Yahoo non pubblica alcuna
    # riga operativa, perché per una banca non esiste un "sotto la linea"
    # finanziario — il risultato ante imposte È il risultato della gestione.
    "operatingIncome":                ["EBIT", "Operating Income",
                                       "Total Operating Income As Reported", "Pretax Income"],
    "ebitda":                         ["EBITDA", "Normalized EBITDA"],
    # «Utile/Perdita della Capogruppo (Net Income attributable to Company's
    # Shareholders): è il risultato finale di esercizio che spetta agli
    # azionisti dell'azienda» — quindi la voce già al netto delle minoranze
    # viene per prima, non dopo il generico "Net Income"
    "netIncome":                      ["Net Income Common Stockholders", "Net Income",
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
    # Attivo fisso, righe 27-29 del foglio "Riclassifiche": la dispensa lo
    # definisce come gli investimenti di lungo periodo in attivi materiali,
    # immateriali e finanziari, e ne fa una grandezza da leggere per sé
    # («un elevato Attivo Fisso, es. >€10mld, è sintomatico di un vantaggio
    # competitivo importante, ma implica elevati investimenti di mantenimento»)
    "tangibleAssets":          ["Net PPE", "Gross PPE"],
    "intangibleAssets":        ["Goodwill And Other Intangible Assets", "Other Intangible Assets", "Goodwill"],
    "financialAssets":         ["Investments And Advances", "Long Term Equity Investment", "Financial Assets"],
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

    # ---- trimestrali: servono alla STAGIONALITÀ del profilo di business ----
    # La slide chiede il fatturato (o l'Ebitda) di un semestre rapportato
    # all'anno intero. Yahoo pubblica il conto economico trimestrale: quattro
    # trimestri consecutivi bastano a ricostruire i due semestri.
    quarters = []
    try:
        qdf = t.quarterly_income_stmt
        for r in _statement_rows(qdf, {"revenue": INC["revenue"], "ebitda": INC["ebitda"],
                                       "operatingIncome": INC["operatingIncome"]}):
            if r.get("revenue"):
                quarters.append(r)
        quarters.sort(key=lambda r: r["date"])
    except Exception:
        quarters = []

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

    # Total Shareholder Return a 5 anni (slide 26): rendimento annuo composto
    # DIVIDENDI INCLUSI. Con auto_adjust i prezzi di Yahoo sono già rettificati
    # per dividendi e frazionamenti, quindi il rapporto fra estremi è il TSR.
    tsr5y = None
    try:
        adj = t.history(period="5y", interval="1mo", auto_adjust=True)
        if adj is not None and len(adj) > 24:
            p0, p1 = _f(adj["Close"].iloc[0]), _f(adj["Close"].iloc[-1])
            anni = (len(adj) - 1) / 12.0
            if p0 and p1 and p0 > 0 and anni >= 2:
                tsr5y = (p1 / p0) ** (1.0 / anni) - 1.0
    except Exception:
        tsr5y = None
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

    # Yahoo a volte risponde a metà: i bilanci arrivano, anagrafica, quotazione
    # o storico no. Senza questo controllo la società passava per aggiornata e
    # SOVRASCRIVEVA il dato buono con prezzo 0, zero azioni e settore vuoto (il
    # 27/12/2026 è successo a nove, Alphabet compresa). Sollevando l'errore,
    # build.py la ritenta e nel frattempo tiene il dato precedente.
    mancanti = [nome for nome, ok in (
        ("quotazione", price),
        ("azioni", mktcap or shares_now),
        ("settore", info.get("sector")),
        ("storico prezzi", hist is not None and not hist.empty),
    ) if not ok]
    if mancanti:
        raise RuntimeError("risposta incompleta di Yahoo: manca " + ", ".join(mancanti))

    # Azioni: nelle società con più categorie di titoli Yahoo riporta in
    # `sharesOutstanding` le sole azioni della linea quotata, mentre la
    # capitalizzazione copre TUTTA la società — lo stesso perimetro dei bilanci
    # e degli EV storici. Usare il numero parziale gonfia il target price per
    # azione dello stesso rapporto: Meta (Classe A 2.205 mln quotata, Classe B
    # 369 mln non quotata) usciva con target price più alti del 17%.
    # La vecchia regola preferiva capitalizzazione/prezzo solo oltre il 20% di
    # scarto, e Meta stava al 14,3%: passava sotto la soglia. Ora la
    # capitalizzazione è la fonte PRIMARIA — è il dato coerente col perimetro
    # dei bilanci — e `sharesOutstanding` resta solo come ripiego.
    # (va fatto QUI: il conteggio serve subito dopo per enterprise value e stime)
    if mktcap and price:
        implied = mktcap / price
        if implied > 0:
            shares_now = implied

    ev_rows = []
    for r in income:
        y = r["calendarYear"]
        px = to_fin(_fiscal_year_price(hist, r["date"]), r["date"])
        shares = r.get("weightedAverageShsOutDil") or shares_now
        # Il numero medio diluito arriva a volte in un'unità diversa dal resto
        # (Philip Morris: 12.464 mln contro 1.559 mln reali, un fattore 8). Se
        # si scosta di oltre 3 volte dal conteggio attuale non è un buyback né
        # un aumento di capitale, è un dato sbagliato: gli EV storici che ne
        # derivano sfalsano tutti i multipli medi. Meglio il conteggio attuale.
        if shares_now and shares and not (shares_now / 3 <= shares <= shares_now * 3):
            shares = shares_now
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
        # cambio valuta di bilancio → euro: le soglie del Capitale Investito
        # Netto per le barriere all'entrata sono in euro (500 mln, 2 mld, 5 mld)
        "eurRate": _fx_rate(fin_ccy, "EUR") or (1.0 if fin_ccy == "EUR" else None),
        # struttura dell'azionariato, per il driver "Azionariato e accesso ai mercati"
        "insidersPct": _f(info.get("heldPercentInsiders")),
        "institutionsPct": _f(info.get("heldPercentInstitutions")),
        # ISS Shareholder Rights Risk (1 = migliore, 10 = peggiore): unica parte
        # misurabile del driver "Qualità del management", che la slide 22
        # estende alla stabilità della corporate governance
        "governanceRisk": _f(info.get("shareHolderRightsRisk")),
        # Short interest sul flottante: la slide 12 lo vuole sopra il 15% per
        # penalizzare. Yahoo lo espone solo per i titoli americani, che è anche
        # l'unico mercato in cui la slide 11 dice che il driver abbia valore
        # («in Europa è relativamente poco utilizzata e alle volte vietata»).
        "shortPctFloat": _f(info.get("shortPercentOfFloat")),
        "tsr5y": tsr5y,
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
        "quarters": quarters,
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
    print(f"  trimestri: {[(r['date'], round((r.get('revenue') or 0)/MLN)) for r in d.get('quarters', [])]}")


if __name__ == "__main__":
    for sym in (sys.argv[1:] or ["AAPL"]):
        _diagnostica(sym)
        print()
