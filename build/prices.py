#!/usr/bin/env python3
"""
Aequm — Storico dei prezzi (barre settimanali)
==============================================
Scarica da Yahoo tre anni di barre SETTIMANALI (chiusura, massimo, minimo)
per tutte le società già presenti in data/companies.json, più due indici di
riferimento. È la base della vista "Piano operativo": senza uno storico non
esistono supporti, medie mobili, volatilità né massimo a 52 settimane, cioè
non esiste alcun livello di ingresso o di uscita da calcolare.

PERCHÉ SETTIMANALI E NON GIORNALIERE
    L'orizzonte del piano è 6-18 mesi. Su quella scala la barra giornaliera è
    rumore: non cambia un supporto né una media a 40 settimane, ma moltiplica
    per cinque il peso del file che il browser deve caricare. Tre anni di
    settimane sono 157 barre, abbastanza per un massimo a 52 settimane, una
    media a 40 e una stima di volatilità stabile.

PERCHÉ SI RISCALA IL PREZZO
    Yahoo quota nella valuta di BORSA (Londra in penny), mentre companies.json
    tiene il prezzo nella valuta di BILANCIO, perché è lì che vivono i target
    price del modello. Confrontare una zona d'ingresso calcolata in penny con
    un target price in dollari darebbe numeri sbagliati di cento volte. Qui si
    applica all'intera serie lo stesso fattore che allinea l'ultima barra al
    prezzo di companies.json: così storico, prezzo e target parlano tutti la
    stessa lingua. Il fattore è al cambio di oggi (la deriva valutaria dei tre
    anni passati non viene ricostruita): per confrontare un livello con il
    prezzo di oggi è quello che serve.

Uso:
    python3 build/prices.py                  # tutte le società di companies.json
    python3 build/prices.py --tickers AAPL,ENI.MI
    python3 build/prices.py --years 5
"""

import argparse
import datetime
import json
import math
import os
import sys
import time
import warnings

warnings.filterwarnings("ignore")

try:
    import yfinance as yf
except ImportError:                                      # pragma: no cover
    yf = None

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
COMPANIES = os.path.join(ROOT, "data", "companies.json")
OUT = os.path.join(ROOT, "data", "prices.json")
OUT_JS = os.path.join(ROOT, "js", "prices-data.js")

# Indici di riferimento: servono alla forza relativa (un titolo che sale meno
# del suo mercato non è un titolo che sale). Chiave = area, valore = simbolo.
BENCH = {"US": "^GSPC", "EU": "^STOXX50E"}

MIN_BARS = 60          # meno di ~14 mesi di storico: niente medie affidabili


def _f(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else x


def _round(v):
    """Cifre decimali in base alla scala: un titolo da 300 non ha bisogno di
    quattro decimali, uno da 0,80 sì. Tiene il file piccolo senza perdere
    precisione dove conta."""
    if v is None:
        return None
    a = abs(v)
    d = 2 if a >= 100 else 3 if a >= 10 else 4
    return round(v, d)


def fetch_weekly(symbol, years):
    """Barre settimanali: (date ISO, chiusure, massimi, minimi). None se vuoto."""
    t = yf.Ticker(symbol)
    h = t.history(period=f"{years}y", interval="1wk", auto_adjust=False)
    if h is None or h.empty:
        return None
    h = h.dropna(subset=["Close"])
    if len(h) < MIN_BARS:
        return None
    try:
        h.index = h.index.tz_localize(None)
    except (TypeError, AttributeError):
        pass
    dates, close, high, low = [], [], [], []
    for ts, row in h.iterrows():
        c = _f(row.get("Close"))
        if c is None or c <= 0:
            continue
        hi = _f(row.get("High")) or c
        lo = _f(row.get("Low")) or c
        dates.append(ts.date().isoformat())
        close.append(c)
        high.append(max(hi, c))
        low.append(min(lo, c))
    return (dates, close, high, low) if len(close) >= MIN_BARS else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tickers", help="elenco separato da virgole (default: companies.json)")
    ap.add_argument("--years", type=int, default=3)
    ap.add_argument("--sleep", type=float, default=0.15)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if yf is None:
        sys.exit("✗ prices.py: yfinance non installato (pip3 install yfinance)")
    if not os.path.exists(COMPANIES):
        sys.exit(f"✗ prices.py: manca {COMPANIES} — esegui prima build.py")

    doc = json.load(open(COMPANIES, encoding="utf-8"))
    companies = doc.get("companies", {})
    tickers = ([s.strip() for s in args.tickers.split(",") if s.strip()]
               if args.tickers else sorted(companies.keys()))

    # I calendari settimanali sono quasi sempre identici fra titoli della stessa
    # borsa: memorizzarli una volta sola e referenziarli per indice evita di
    # ripetere 157 date per ognuna delle 193 società (~350 KB risparmiati).
    cals, cal_index = [], {}

    def calendar_id(dates):
        key = "|".join(dates)
        if key not in cal_index:
            cal_index[key] = len(cals)
            cals.append(dates)
        return cal_index[key]

    prices, ok, ko = {}, 0, 0
    for i, tk in enumerate(tickers, 1):
        try:
            res = fetch_weekly(tk, args.years)
        except Exception as e:                            # yfinance non è un'API ufficiale
            print(f"   {tk}: errore {e}", file=sys.stderr)
            res = None
        if not res:
            ko += 1
            print(f"[{i}/{len(tickers)}] {tk}: nessuno storico utile")
            time.sleep(args.sleep)
            continue

        dates, close, high, low = res
        # Riscalatura nella valuta di bilancio (vedi nota in testa al file).
        c = companies.get(tk) or {}
        price = _f(c.get("price"))
        k = 1.0
        if price and close[-1] > 0:
            k = price / close[-1]
        if k <= 0 or not math.isfinite(k):
            k = 1.0

        prices[tk] = {
            "ci": calendar_id(dates),
            "c": [_round(v * k) for v in close],
            "h": [_round(v * k) for v in high],
            "l": [_round(v * k) for v in low],
            "k": round(k, 8),
            "ccy": c.get("currency") or "",
        }
        ok += 1
        print(f"[{i}/{len(tickers)}] {tk}: {len(close)} settimane"
              f"{'' if abs(k - 1) < 1e-9 else f' · riscalato ×{k:.6g}'}")
        time.sleep(args.sleep)

    # ---- indici di riferimento ----
    bench = {}
    for area, sym in BENCH.items():
        try:
            res = fetch_weekly(sym, args.years)
        except Exception:
            res = None
        if res:
            dates, close, _h, _l = res
            bench[area] = {"symbol": sym, "ci": calendar_id(dates), "c": [_round(v) for v in close]}
            print(f"benchmark {area} ({sym}): {len(close)} settimane")
        else:
            print(f"benchmark {area} ({sym}): non disponibile", file=sys.stderr)

    if not ok:
        sys.exit("✗ prices.py: nessuno storico scaricato — file non scritto")

    out = {
        "generatedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        "source": "yahoo",
        "interval": "1wk",
        "years": args.years,
        "count": ok,
        "cals": cals,
        "bench": bench,
        "prices": prices,
    }

    print(f"\n{ok} società con storico · {ko} senza · {len(cals)} calendari distinti")
    if args.dry_run:
        print("(--dry-run: nessun file scritto)")
        return

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("/* Generato da build/prices.py — storico settimanale (per file://). "
                "Non modificare a mano. */\nwindow.TQ_PRICES = ")
        json.dump(out, f, ensure_ascii=False)
        f.write(";\n")
    size = os.path.getsize(OUT) / 1024
    print(f"✅ Scritto {OUT} ({size:.0f} KB)")
    print(f"   e {OUT_JS}")


if __name__ == "__main__":
    main()
