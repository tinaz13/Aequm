#!/usr/bin/env python3
"""
Aequm — Storico dei prezzi
==========================
Scarica da Yahoo, per tutte le società già presenti in data/companies.json,
DUE serie con due mestieri diversi, più due indici di riferimento:

  · SETTIMANALE, tre anni (chiusura/massimo/minimo) → la usa il MOTORE del
    piano. Su un orizzonte di 6-18 mesi la barra giornaliera è rumore: non
    sposta un supporto né una media a 40 settimane, ma moltiplicherebbe per
    cinque il peso del file. 157 barre bastano per il massimo a 52 settimane,
    la media a 40 e una stima stabile della volatilità.

  · GIORNALIERA, un anno (apertura/massimo/minimo/chiusura/volume) → la usa il
    GRAFICO a candele. Qui invece la barra settimanale non basta: una candela
    a settimana non è un grafico di prezzo leggibile.

Senza storico non esistono supporti, medie, volatilità né massimo a 52
settimane: cioè non esiste alcun livello di ingresso o di uscita da calcolare.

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


def fetch_bars(ticker_obj, period, interval, min_bars, with_open=False):
    """Barre OHLC(V) da Yahoo -> dict di liste parallele, o None.

    `with_open` serve solo alle giornaliere: le candele del grafico hanno
    bisogno dell'apertura e del volume, le settimanali (usate dal motore per
    medie, ATR e supporti) no — e ometterli dimezza il peso del file.
    """
    h = ticker_obj.history(period=period, interval=interval, auto_adjust=False)
    if h is None or h.empty:
        return None
    h = h.dropna(subset=["Close"])
    if len(h) < min_bars:
        return None
    try:
        h.index = h.index.tz_localize(None)
    except (TypeError, AttributeError):
        pass
    out = {"d": [], "c": [], "h": [], "l": []}
    if with_open:
        out["o"] = []
        out["v"] = []
    for ts, row in h.iterrows():
        c = _f(row.get("Close"))
        if c is None or c <= 0:
            continue
        hi = _f(row.get("High")) or c
        lo = _f(row.get("Low")) or c
        out["d"].append(ts.date().isoformat())
        out["c"].append(c)
        out["h"].append(max(hi, c))
        out["l"].append(min(lo, c))
        if with_open:
            o = _f(row.get("Open")) or c
            out["o"].append(min(max(o, min(lo, c)), max(hi, c)))
            v = _f(row.get("Volume")) or 0
            out["v"].append(v)
    return out if len(out["c"]) >= min_bars else None


def fetch_weekly(symbol, years):
    """Compatibilità: barre settimanali di un simbolo (usata per gli indici)."""
    return fetch_bars(yf.Ticker(symbol), f"{years}y", "1wk", MIN_BARS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tickers", help="elenco separato da virgole (default: companies.json)")
    ap.add_argument("--years", type=int, default=3)
    # 252 sedute = un anno di borsa: il grafico del piano non guarda più
    # indietro di così, e ogni seduta in più pesa ~10 KB sul file finale
    ap.add_argument("--daily-days", type=int, default=252, help="sedute di storico giornaliero per il grafico")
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

    prices, daily, ok, ko = {}, {}, 0, 0
    for i, tk in enumerate(tickers, 1):
        t = None
        wk = dl = None
        try:
            t = yf.Ticker(tk)
            wk = fetch_bars(t, f"{args.years}y", "1wk", MIN_BARS)
            # Le giornaliere coprono un anno: bastano al grafico a candele
            # sull'orizzonte del piano, e tre anni di giornaliere peserebbero
            # quanto tutto il resto del sito messo insieme.
            dl = fetch_bars(t, f"{args.daily_days}d", "1d", 60, with_open=True)
        except Exception as e:                            # yfinance non è un'API ufficiale
            print(f"   {tk}: errore {e}", file=sys.stderr)
        if not wk:
            ko += 1
            print(f"[{i}/{len(tickers)}] {tk}: nessuno storico utile")
            time.sleep(args.sleep)
            continue

        # Riscalatura nella valuta di bilancio (vedi nota in testa al file).
        # Il fattore si calcola sulla barra più recente disponibile — la
        # giornaliera quando c'è — e si applica a ENTRAMBE le serie, altrimenti
        # candele e medie racconterebbero due prezzi diversi.
        c = companies.get(tk) or {}
        price = _f(c.get("price"))
        ref = (dl or wk)["c"][-1]
        k = 1.0
        if price and ref > 0:
            k = price / ref
        if k <= 0 or not math.isfinite(k):
            k = 1.0

        prices[tk] = {
            "ci": calendar_id(wk["d"]),
            "c": [_round(v * k) for v in wk["c"]],
            "h": [_round(v * k) for v in wk["h"]],
            "l": [_round(v * k) for v in wk["l"]],
            "k": round(k, 8),
            "ccy": c.get("currency") or "",
        }
        if dl:
            daily[tk] = {
                "ci": calendar_id(dl["d"]),
                "o": [_round(v * k) for v in dl["o"]],
                "h": [_round(v * k) for v in dl["h"]],
                "l": [_round(v * k) for v in dl["l"]],
                "c": [_round(v * k) for v in dl["c"]],
                # volumi in migliaia di azioni: la precisione al singolo pezzo
                # non serve a nulla e triplicherebbe le cifre da scrivere
                "v": [int(round(v / 1000.0)) for v in dl["v"]],
            }
        ok += 1
        print(f"[{i}/{len(tickers)}] {tk}: {len(wk['c'])} settimane"
              f"{f' · {len(dl['c'])} giorni' if dl else ' · nessuna giornaliera'}"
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
            bench[area] = {"symbol": sym, "ci": calendar_id(res["d"]),
                           "c": [_round(v) for v in res["c"]]}
            print(f"benchmark {area} ({sym}): {len(res['c'])} settimane")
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
        "prices": prices,      # settimanali: le usa il motore del piano
        "daily": daily,        # giornaliere OHLC+volumi: le usa il grafico a candele
    }

    print(f"\n{ok} società con storico · {ko} senza · {len(daily)} con giornaliere · {len(cals)} calendari distinti")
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
