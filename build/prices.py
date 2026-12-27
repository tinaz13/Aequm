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

AGGIORNA ANCHE IL PREZZO DEL MODELLO
    build.py, quando Yahoo rifiuta i bilanci di un titolo, TIENE il dato
    vecchio invece di cancellarlo: è la scelta giusta per i fondamentali, che
    cambiano ogni trimestre. Ma trascina con sé anche il PREZZO, che cambia
    ogni giorno — il 7/8/2026 il job aveva fallito su 148 società su 193 e il
    modello lavorava su quotazioni del 3 agosto, con Nvidia sbagliata del 6%.
    Lo scarico delle serie storiche invece riesce (è un endpoint diverso e più
    leggero), quindi qui si riporta in companies.json l'ultima chiusura: i
    bilanci restano quelli dell'ultimo scarico riuscito, il prezzo no.
    Si disattiva con --no-price-update.

PERCHÉ SI RISCALA IL PREZZO — E COME NON FARLO
    Yahoo quota nella valuta di BORSA (Londra in penny), mentre companies.json
    tiene il prezzo nella valuta di BILANCIO, perché è lì che vivono i target
    price del modello. Confrontare una zona d'ingresso calcolata in penny con
    un target price in dollari darebbe numeri sbagliati di cento volte.

    Il fattore è quindi PURAMENTE VALUTARIO: sotto-unità (penny → sterline) per
    il cambio valuta-di-borsa → valuta-di-bilancio, esattamente lo stesso
    calcolo che yahoo.py applica al prezzo corrente. Per un titolo americano
    vale 1 e le candele coincidono al centesimo con quelle di Yahoo.

    ⚠️ NON si calcola come `prezzo_di_companies.json / ultima_chiusura`: quel
    rapporto contiene anche lo sfasamento fra il momento in cui build.py ha
    letto la quotazione e la chiusura dell'ultima seduta scaricata. Applicarlo
    allo storico trasla TUTTO il grafico: nella prima versione Nvidia usciva
    il 5,6% sotto i prezzi veri e Apple il 2,9%, su tutte e 193 le società.
    Il cambio è quello di oggi: la deriva valutaria dei tre anni passati non
    viene ricostruita, perché serve confrontare un livello col prezzo di oggi.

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

# Gli stessi helper che yahoo.py usa per portare il prezzo nella valuta di
# bilancio: riusarli (invece di riscriverli) è ciò che garantisce che le
# candele e il prezzo del modello siano nella stessa unità.
from yahoo import _normalize_ccy, _fx_rate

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


def currency_factor(ticker_obj, fin_ccy):
    """Fattore valuta-di-borsa → valuta-di-bilancio, o None se indeterminabile.

    È l'unico riscalamento ammesso sullo storico (vedi la nota in testa al
    file). Vale 1.0 quando le due valute coincidono, 0.01 × cambio per una
    quotazione in penny londinesi.
    """
    try:
        info = ticker_obj.info or {}
    except Exception:
        return None
    quote_ccy, sub = _normalize_ccy(info.get("currency"))
    fin = (fin_ccy or info.get("financialCurrency") or quote_ccy or "USD").upper()
    if quote_ccy == fin:
        return sub
    rate = _fx_rate(quote_ccy, fin)
    return sub * rate if rate else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tickers", help="elenco separato da virgole (default: companies.json)")
    ap.add_argument("--years", type=int, default=3)
    # 252 sedute = un anno di borsa: il grafico del piano non guarda più
    # indietro di così, e ogni seduta in più pesa ~10 KB sul file finale
    ap.add_argument("--daily-days", type=int, default=252, help="sedute di storico giornaliero per il grafico")
    ap.add_argument("--sleep", type=float, default=0.15)
    ap.add_argument("--no-price-update", action="store_true",
                    help="non riportare l'ultima chiusura in companies.json")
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

        # Riscalatura nella valuta di bilancio (vedi nota in testa al file):
        # SOLO valutaria, mai il rapporto col prezzo di companies.json.
        c = companies.get(tk) or {}
        price = _f(c.get("price"))
        k = currency_factor(t, c.get("currency"))
        if k is None or k <= 0 or not math.isfinite(k):
            print(f"   {tk}: cambio non determinabile, storico lasciato in valuta di borsa", file=sys.stderr)
            k = 1.0

        # Controllo di sanità: dopo la conversione l'ultima chiusura e il prezzo
        # del modello devono somigliarsi. Uno scarto grosso significa che le due
        # fonti non parlano della stessa cosa — non lo si corregge in silenzio
        # falsando lo storico, lo si segnala.
        ref = (dl or wk)["c"][-1] * k
        gap = abs(ref / price - 1) if price else 0
        if gap > 0.15:
            print(f"   ⚠  {tk}: ultima chiusura {ref:.4g} contro prezzo {price:.4g} ({gap*100:.0f}% di scarto)",
                  file=sys.stderr)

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
              f"{'' if abs(k - 1) < 1e-9 else f' · convertito ×{k:.6g}'}"
              f"{f' · scarto {gap*100:.1f}%' if gap > 0.03 else ''}")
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

    # ---- l'ultima chiusura torna in companies.json ----
    refreshed = []
    if not args.no_price_update and not args.tickers:
        for tk, rec in daily.items():
            c = companies.get(tk)
            if not c:
                continue
            close = rec["c"][-1]
            old = _f(c.get("price"))
            if not close or close <= 0:
                continue
            # Uno scarto enorme non è un movimento di mercato ma un dato
            # sbagliato (valuta, frazionamento): meglio lasciare il vecchio e
            # dirlo, che scrivere un prezzo che sfalserebbe rating e target.
            if old and (close / old > 3 or close / old < 1 / 3):
                print(f"   ⚠  {tk}: chiusura {close:.4g} contro prezzo {old:.4g}, prezzo NON aggiornato",
                      file=sys.stderr)
                continue
            if not old or abs(close / old - 1) > 1e-9:      # old può essere 0
                c["price"] = close
                refreshed.append(tk)
            c["priceAt"] = cals[rec["ci"]][-1]
        if refreshed:
            print(f"\nPrezzo aggiornato all'ultima chiusura per {len(refreshed)} società "
                  f"(i bilanci restano quelli dell'ultimo scarico riuscito di build.py)")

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

    if refreshed:
        doc["pricesAt"] = datetime.datetime.now().isoformat(timespec="seconds")
        with open(COMPANIES, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False)
        # la copia incorporata (per file://) la scrive build.py: va rigenerata
        # qui, altrimenti aprendo index.html col doppio click i prezzi restano
        # quelli vecchi e il sito mostra due verità diverse
        co_js = os.path.join(ROOT, "js", "companies-data.js")
        with open(co_js, "w", encoding="utf-8") as f:
            f.write("/* Generato da build/build.py — dati reali incorporati (per file://). Non modificare a mano. */\n"
                    "window.TQ_DATA = ")
            json.dump(doc, f, ensure_ascii=False)
            f.write(";\n")
        print(f"✅ Aggiornato {COMPANIES}")
        print(f"   e {co_js}")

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
