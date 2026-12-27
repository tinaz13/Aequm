#!/usr/bin/env python3
"""
TINAZ QUANT — Indicatori macro e fase del ciclo economico (USA)
================================================================
Scarica le serie pubbliche FRED (CSV, nessuna chiave richiesta), calcola gli
indicatori chiave e classifica la fase del ciclo con regole TRASPARENTI
(ogni segnale è mostrato nel sito con valore e contributo). Scrive
data/macro.json + js/macro-data.js (window.TQ_MACRO, per file://).

Regole della lancetta (euristiche classiche, non oracoli):
  - regola di Sahm scattata (media 3m disoccupazione ≥ +0,50pp dal minimo 12m)
      → CONTRAZIONE già in corso
  - curva 10Y-3M invertita (<0)                → PICCO / RALLENTAMENTO
  - curva tornata positiva dopo un'inversione recente + Fed in taglio
      → RIPRESA
  - altrimenti                                  → ESPANSIONE

Uso:  python3 macro.py            (lanciato ogni giorno da refresh_daily.sh)
Solo libreria standard. Fail-soft: se una serie non risponde diventa "n.d.".
"""
import datetime
import json
import os
import ssl
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "data", "macro.json")
OUT_JS = os.path.join(HERE, "..", "js", "macro-data.js")

FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id="
SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE   # Python di python.org senza CA (come build.py)


def series(sid):
    """Serie FRED → lista [(data, valore)] (i '.' mancanti vengono saltati)."""
    try:
        with urllib.request.urlopen(FRED + sid, timeout=30, context=SSL_CTX) as r:
            rows = r.read().decode("utf-8", "ignore").strip().split("\n")[1:]
        out = []
        for line in rows:
            d, _, v = line.partition(",")
            try:
                out.append((d, float(v)))
            except ValueError:
                pass
        return out
    except Exception as e:
        print(f"  ⚠️  {sid}: {e}", file=sys.stderr)
        return []


def last(s, n=1):
    return s[-n][1] if len(s) >= n else None


def spark(vals, n=60):
    """Ricampiona una serie a ~n punti per la sparkline nel sito."""
    vals = [v for v in vals if v is not None]
    if len(vals) <= n:
        return [round(v, 2) for v in vals]
    step = len(vals) / n
    out = [round(vals[int(i * step)], 2) for i in range(n - 1)]
    out.append(round(vals[-1], 2))
    return out


def main():
    print("Scarico le serie FRED…")
    t10y3m = series("T10Y3M")      # spread 10Y - 3M (giornaliero)
    dgs10  = series("DGS10")       # Treasury 10Y
    dgs2   = series("DGS2")        # Treasury 2Y
    unrate = series("UNRATE")      # disoccupazione (mensile)
    cpi    = series("CPIAUCSL")    # CPI indice (mensile)
    fedfunds = series("FEDFUNDS")  # fed funds effettivo (mensile)
    vix    = series("VIXCLS")      # VIX (giornaliero)
    wti    = series("DCOILWTICO")  # petrolio WTI (giornaliero)
    hy     = series("BAMLH0A0HYM2")      # spread creditizio High Yield (OAS, giornaliero)
    recp   = series("RECPROUSM156N")     # probabilità di recessione USA (mensile)
    # serie per curva dei rendimenti, regime, classi di attivo e indicatori
    # (framework ispirato a "Global Macro Trading" di G. Gliner)
    dgs3mo = series("DGS3MO")            # Treasury 3 mesi
    dgs5   = series("DGS5")              # Treasury 5 anni
    dgs30  = series("DGS30")             # Treasury 30 anni
    dxy    = series("DTWEXBGS")          # dollaro USA (indice broad)
    bei10  = series("T10YIE")            # inflazione attesa a 10 anni (breakeven TIPS)
    indpro = series("INDPRO")            # produzione industriale (mensile, coincidente)
    permit = series("PERMIT")            # permessi edilizi (mensile, anticipatore)
    icsa   = series("ICSA")              # nuove richieste di sussidio (settimanale, anticipatore)
    umich  = series("UMCSENT")           # fiducia dei consumatori Michigan (mensile)
    copper = series("PCOPPUSDM")         # rame (mensile, "Dr. Copper")
    sp500  = series("SP500")             # S&P 500 (giornaliero)

    # ---- indicatori derivati ----
    spread = last(t10y3m)
    # inversione recente: minimo dello spread negli ultimi ~18 mesi (378 sedute)
    spread_min18m = min((v for _, v in t10y3m[-378:]), default=None)

    # regola di Sahm: media mobile 3m vs minimo della media nei 12 mesi precedenti
    sahm = None
    if len(unrate) >= 15:
        vals = [v for _, v in unrate]
        ma3 = [sum(vals[i-2:i+1]) / 3 for i in range(2, len(vals))]
        sahm = round(ma3[-1] - min(ma3[-13:-1]), 2)

    cpi_yoy = cpi_yoy_prev = None
    if len(cpi) >= 19:
        cpi_yoy = (cpi[-1][1] / cpi[-13][1] - 1) * 100
        cpi_yoy_prev = (cpi[-7][1] / cpi[-19][1] - 1) * 100   # 6 mesi fa

    fed_now, fed_6m = last(fedfunds), (fedfunds[-7][1] if len(fedfunds) >= 7 else None)
    fed_dir = None
    if fed_now is not None and fed_6m is not None:
        fed_dir = "taglio" if fed_now < fed_6m - 0.1 else ("rialzo" if fed_now > fed_6m + 0.1 else "ferma")

    # ---- classificazione della fase (regole in ordine di priorità) ----
    phase, why = "n.d.", ""
    if sahm is not None and spread is not None:
        if sahm >= 0.50:
            phase, why = "Contrazione", "la regola di Sahm è scattata: la disoccupazione sta accelerando"
        elif spread < 0:
            phase, why = "Picco / rallentamento", "curva dei tassi invertita: storicamente anticipa il rallentamento"
        elif spread_min18m is not None and spread_min18m < 0 and fed_dir == "taglio":
            phase, why = "Ripresa", "curva tornata positiva dopo l'inversione e Fed in taglio"
        else:
            phase, why = "Espansione", "curva positiva, occupazione stabile: ciclo in corso"
    phases = ["Espansione", "Picco / rallentamento", "Contrazione", "Ripresa"]

    def st(ok):     # stato semaforo
        return "ok" if ok else "bad"

    # storici per le sparkline (~3 anni: 756 sedute o 36 mesi)
    yoy_hist = []
    if len(cpi) >= 13:
        for i in range(max(12, len(cpi) - 36), len(cpi)):
            yoy_hist.append((cpi[i][1] / cpi[i - 12][1] - 1) * 100)

    signals = []
    if spread is not None:
        signals.append({
            "key": "curve",
            "label": "Curva dei tassi (10Y − 3M)",
            "value": f"{spread:+.2f} pp",
            "state": st(spread > 0),
            "note": "positiva = normale; invertita (<0) = segnale classico di picco"
                    + (f" · minimo 18 mesi: {spread_min18m:+.2f}" if spread_min18m is not None else ""),
            "spark": spark([v for _, v in t10y3m[-756:]]),
        })
    if sahm is not None:
        signals.append({
            "key": "sahm",
            "label": "Regola di Sahm (disoccupazione)",
            "value": f"{sahm:+.2f} pp",
            "state": "bad" if sahm >= 0.5 else ("warn" if sahm >= 0.3 else "ok"),
            "note": "scatta a +0,50pp dal minimo: recessione già in corso"
                    + (f" · disoccupazione {last(unrate):.1f}%" if last(unrate) is not None else ""),
            "spark": spark([v for _, v in unrate[-36:]]),
        })
    if cpi_yoy is not None:
        trend = "in discesa" if cpi_yoy_prev is not None and cpi_yoy < cpi_yoy_prev else "in salita"
        signals.append({
            "key": "cpi",
            "label": "Inflazione (CPI a/a)",
            "value": f"{cpi_yoy:.1f}%",
            "state": "ok" if cpi_yoy < 2.5 else ("warn" if cpi_yoy < 4 else "bad"),
            "note": f"{trend} (6 mesi fa: {cpi_yoy_prev:.1f}%)" if cpi_yoy_prev is not None else trend,
            "spark": spark(yoy_hist),
        })
    if fed_dir is not None:
        signals.append({
            "key": "fed",
            "label": "Direzione della Fed",
            "value": f"{fed_now:.2f}% · {fed_dir}",
            "state": "warn" if fed_dir == "rialzo" else "ok",
            "note": f"fed funds 6 mesi fa: {fed_6m:.2f}%",
            "spark": spark([v for _, v in fedfunds[-36:]]),
        })
    hy_now = last(hy)
    if hy_now is not None:
        hy_6m = hy[-126][1] if len(hy) >= 126 else None
        signals.append({
            "key": "hy",
            "label": "Spread creditizio High Yield",
            "value": f"{hy_now:.2f} pp",
            "state": "ok" if hy_now < 4 else ("warn" if hy_now < 5.5 else "bad"),
            "note": "sotto 4pp = credito tranquillo; oltre 5,5pp = stress"
                    + (f" · 6 mesi fa: {hy_6m:.2f} pp" if hy_6m is not None else ""),
            "spark": spark([v for _, v in hy[-756:]]),
        })
    rp_now = last(recp)
    if rp_now is not None:
        signals.append({
            "key": "recession",
            "label": "Probabilità di recessione (USA)",
            "value": f"{rp_now:.0f}%",
            "state": "ok" if rp_now < 15 else ("warn" if rp_now < 40 else "bad"),
            "note": "modello smoothed della St. Louis Fed; mensile, arriva con ~2 mesi di ritardo",
            "spark": spark([v for _, v in recp[-36:]]),
        })

    # ---- curva dei rendimenti: oggi vs 6 mesi fa (cap. 9: steepening/flattening) ----
    def at(s, back):                      # valore corrente e ~6 mesi fa (126 sedute / 6 mesi)
        return last(s), (s[-(back + 1)][1] if len(s) > back else None)
    curve = None
    tenors = [("3M", dgs3mo, 126), ("2Y", dgs2, 126), ("5Y", dgs5, 126),
              ("10Y", dgs10, 126), ("30Y", dgs30, 126)]
    now_pts, prev_pts = [], []
    for _, s, back in tenors:
        n, p = at(s, back)
        now_pts.append(round(n, 2) if n is not None else None)
        prev_pts.append(round(p, 2) if p is not None else None)
    if all(v is not None for v in now_pts):
        s2s10_now = round(now_pts[3] - now_pts[1], 2)
        s2s10_prev = round(prev_pts[3] - prev_pts[1], 2) if all(v is not None for v in prev_pts) else None
        verdict = "stabile"
        if s2s10_prev is not None:
            if s2s10_now > s2s10_prev + 0.05: verdict = "in irripidimento"
            elif s2s10_now < s2s10_prev - 0.05: verdict = "in appiattimento"
        curve = {"labels": [t for t, _, _ in tenors], "now": now_pts, "prev": prev_pts,
                 "s2s10_now": s2s10_now, "s2s10_prev": s2s10_prev, "verdict": verdict}

    # ---- regime crescita/inflazione (cap. 12: leggere i dati per direzione) ----
    regime = None
    if len(indpro) >= 19 and cpi_yoy is not None and cpi_yoy_prev is not None:
        g_now = (indpro[-1][1] / indpro[-13][1] - 1) * 100
        g_prev = (indpro[-7][1] / indpro[-19][1] - 1) * 100
        g_up = g_now > g_prev + 0.2
        g_dn = g_now < g_prev - 0.2
        i_up = cpi_yoy > cpi_yoy_prev + 0.2
        g_dir = "su" if g_up else ("giù" if g_dn else "stabile")
        i_dir = "su" if i_up else ("giù" if cpi_yoy < cpi_yoy_prev - 0.2 else "stabile")
        # quadrante: crescita (su/non su) × inflazione (su/non su)
        if not g_dn and not i_up:  name, quad = "Goldilocks", 0
        elif not g_dn and i_up:    name, quad = "Surriscaldamento", 1
        elif g_dn and i_up:        name, quad = "Stagflazione", 2
        else:                      name, quad = "Raffreddamento", 3
        regime = {"name": name, "quad": quad,
                  "growth": {"yoy": round(g_now, 1), "dir": g_dir},
                  "inflation": {"yoy": round(cpi_yoy, 1), "dir": i_dir}}

    # ---- le quattro classi di attivo (cap. 4), con variazione 6 mesi ----
    def asset(label, s, unit="", dec=1, pct_chg=True):
        # valori numerici: la formattazione la fa il sito nella lingua attiva
        n, p = at(s, 126)
        if n is None: return None
        chg = None
        if p:
            chg = (n / p - 1) * 100 if pct_chg else (n - p)
        return {"label": label, "v": round(n, dec), "dec": dec, "unit": unit,
                "chg": (round(chg, 2) if chg is not None else None), "chgPct": pct_chg,
                "spark": spark([v for _, v in s[-756:]])}
    assets = [a for a in [
        asset("Azioni · S&P 500", sp500),
        asset("Tassi · Treasury 10Y", dgs10, "%", 2, pct_chg=False),
        asset("Valute · Dollaro (broad)", dxy, "", 1),
        asset("Commodity · Petrolio WTI", wti, " $", 1),
    ] if a]

    def ind(label, v, unit="", dec=2, tag=""):
        return {"label": label, "value": (f"{v:.{dec}f}{unit}" if v is not None else "n.d."), "tag": tag}

    # tag: A = anticipatore, C = coincidente, R = ritardatario, M = mercato/attese
    indicators = [
        ind("Permessi edilizi", last(permit), "", 0, "A"),
        ind("Sussidi disoccupazione", (last(icsa) / 1000 if last(icsa) is not None else None), "k", 0, "A"),
        ind("Fiducia consumatori", last(umich), "", 1, "A"),
        ind("Spread 10Y−3M", spread, " pp", 2, "A"),
        ind("Produzione industriale", last(indpro), "", 1, "C"),
        ind("Rame", last(copper), " $", 0, "C"),
        ind("CPI a/a", cpi_yoy, "%", 1, "R"),
        ind("Disoccupazione", last(unrate), "%", 1, "R"),
        ind("Treasury 10Y", last(dgs10), "%", 2, "M"),
        ind("Treasury 2Y", last(dgs2), "%", 2, "M"),
        ind("Inflazione attesa 10Y", last(bei10), "%", 2, "M"),
        ind("Fed funds", fed_now, "%", 2, "M"),
        ind("VIX", last(vix), "", 1, "M"),
        ind("Petrolio WTI", last(wti), " $", 1, "M"),
    ]

    out = {
        "updatedAt": datetime.date.today().isoformat(),
        "phase": phase,
        "phaseIdx": phases.index(phase) if phase in phases else -1,
        "phases": phases,
        "why": why,
        "signals": signals,
        "curve": curve,
        "regime": regime,
        "assets": assets,
        "indicators": indicators,
    }
    # FRED a volte rifiuta le richieste (403): senza le serie della fase il
    # risultato è un guscio vuoto, e scriverlo cancellerebbe la lettura buona
    # del giorno prima. Si tiene quella, con la sua data.
    if phase == "n.d." and os.path.exists(OUT):
        sys.exit("✗ macro.py: serie FRED non disponibili, tengo i dati precedenti")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("/* Generato da build/macro.py — dati FRED incorporati (per file://). Non modificare a mano. */\n")
        f.write("window.TQ_MACRO = ")
        json.dump(out, f, ensure_ascii=False)
        f.write(";\n")
    print(f"✅ Macro aggiornata: fase «{phase}» · {len(signals)} segnali · {len(indicators)} indicatori")


if __name__ == "__main__":
    main()
