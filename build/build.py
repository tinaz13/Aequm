#!/usr/bin/env python3
"""
TINAZ QUANT — Build dei dati reali
==================================
Scarica i fondamentali da Financial Modeling Prep per S&P 500 + principali
europee, li trasforma nello schema del modello (con stima automatica degli
input soggettivi) e scrive ../data/companies.json che il sito carica.

USO:
    export FMP_API_KEY="la_tua_chiave"
    python3 build/build.py                 # universo completo
    python3 build/build.py --limit 30      # prova su 30 titoli
    python3 build/build.py --tickers AAPL,MSFT,RACE.MI

Richiede solo la libreria standard di Python (urllib, json).
Il piano gratuito FMP (250 richieste/giorno) basta per ~40 società;
per l'universo completo serve un piano a pagamento (Starter o superiore).
"""
import argparse
import datetime
import json
import math
import os
import ssl
import sys
import time
import urllib.request
import urllib.error

import transform as tf                     # il modulo: bande e helper del profilo di business
from transform import transform            # la funzione di trasformazione
from config import US_TICKERS, EUROPE_TICKERS, EUROPE_BLUE_CHIPS, PEERS_PER_COMPANY
from yahoo import fetch_company as yahoo_fetch

# API "stable" di FMP (le vecchie /api/v3 sono dismesse per le chiavi nuove)
BASE = "https://financialmodelingprep.com/stable"
API_KEY = os.environ.get("FMP_API_KEY", "")
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "companies.json")
OUT_JS = os.path.join(os.path.dirname(__file__), "..", "js", "companies-data.js")
# Simboli bloccati dal piano free (HTTP 402): li memorizziamo per non sprecare
# quota richiamandoli ogni giorno. Ricontrollati periodicamente (se passi a un
# piano a pagamento, si sbloccano da soli entro RECHECK_DAYS).
LOCK = os.path.join(os.path.dirname(__file__), "premium_locked.json")
RECHECK_DAYS = 30

# Contesto SSL non verificato (Python di python.org su macOS spesso senza CA)
SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE


def http_json(url, retries=2):
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(url, timeout=30, context=SSL_CTX) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < retries:      # rate limit: attende e riprova
                time.sleep(2.0)
                continue
            if e.code == 402:                            # endpoint/simbolo premium
                return {"_premium": True}
            print(f"   HTTP {e.code} su {url.split('?')[0]}", file=sys.stderr)
            return None
        except Exception as e:
            if attempt < retries:
                time.sleep(1.0)
                continue
            print(f"   errore {e} su {url.split('?')[0]}", file=sys.stderr)
    return None


def fmp(endpoint, signal_premium=False, **params):
    params["apikey"] = API_KEY
    q = "&".join(f"{k}={v}" for k, v in params.items())
    res = http_json(f"{BASE}/{endpoint}?{q}")
    if isinstance(res, dict) and res.get("_premium"):
        # con signal_premium propaghiamo il 402 (per distinguerlo da un errore)
        return {"_premium": True} if signal_premium else None
    return res


def load_locked():
    """Mappa {ticker: data-ISO ultimo 402} dei simboli bloccati dal piano free."""
    try:
        return json.load(open(LOCK, encoding="utf-8")) or {}
    except Exception:
        return {}


def save_locked(locked):
    try:
        json.dump(locked, open(LOCK, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    except Exception:
        pass


def locked_recently(locked, ticker):
    """True se il ticker è stato visto premium negli ultimi RECHECK_DAYS giorni."""
    d = locked.get(ticker)
    if not d:
        return False
    try:
        return (datetime.date.today() - datetime.date.fromisoformat(d)).days < RECHECK_DAYS
    except Exception:
        return False


def fetch_company(ticker):
    """Raccoglie tutte le risposte FMP necessarie per un ticker (API stable).
    Il piano gratuito limita 'limit' a 5 sui bilanci e blocca molti simboli
    (HTTP 402): proviamo prima il conto economico e, se è premium, evitiamo le
    altre 6 chiamate (risparmio di quota)."""
    income = fmp("income-statement", signal_premium=True,
                 symbol=ticker, period="annual", limit=5)
    if isinstance(income, dict) and income.get("_premium"):
        return {"_premium": True}
    return {
        "income":    income,
        "balance":   fmp("balance-sheet-statement", symbol=ticker, period="annual", limit=5),
        "cashflow":  fmp("cash-flow-statement", symbol=ticker, period="annual", limit=5),
        "ev":        fmp("enterprise-values", symbol=ticker, period="annual", limit=5),
        "estimates": fmp("analyst-estimates", symbol=ticker, period="annual", limit=10),
        "profile":   fmp("profile", symbol=ticker),
        "quote":     fmp("quote", symbol=ticker),
    }


def update_risk_free():
    """Aggiorna il risk-free (Treasury 10Y) in market_params.json, se
    l'endpoint è disponibile sul piano corrente. Fallisce in silenzio."""
    mp_path = os.path.join(os.path.dirname(__file__), "market_params.json")
    try:
        data = fmp("treasury-rates", limit=1)
        if not isinstance(data, list) or not data:
            return
        y10 = None
        for k in ("year10", "10year", "year_10"):
            if data[0].get(k) is not None:
                y10 = float(data[0][k]) / 100.0
                break
        if y10 is None or not (0.005 <= y10 <= 0.10):
            return
        mp = json.load(open(mp_path, encoding="utf-8"))
        mp["rf"] = round(y10, 4)
        mp["updatedAt"] = datetime.date.today().isoformat()
        json.dump(mp, open(mp_path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print(f"Risk-free aggiornato: {y10:.2%} (Treasury 10Y)")
    except Exception:
        pass


# Aree geografiche: la slide 15 chiede peer «soprattutto in mercati geografici
# similari, per evitare distorsioni da country risk premium», ed esclude a mano
# un comparabile cinese da un confronto fra società europee e americane.
# Qui la regola è per aree, non per singoli nomi.
AREA = {
    "US": "NORDAM", "CA": "NORDAM",
    "IT": "EU", "FR": "EU", "DE": "EU", "ES": "EU", "NL": "EU", "BE": "EU",
    "IE": "EU", "PT": "EU", "AT": "EU", "FI": "EU", "LU": "EU",
    "GB": "UK", "CH": "CH", "SE": "NORD", "DK": "NORD", "NO": "NORD",
}


def _area(c):
    return AREA.get((c.get("_cc") or ""), "ALTRO")


def assign_peers(companies):
    """Associa a ogni società alcuni comparabili, con i loro multipli NTM
    correnti e i CAGR attesi, per la regressione della peer analysis.

    La selezione segue la slide 15: stessa industria, dimensione vicina e
    «soprattutto mercati geografici similari, per evitare distorsioni da
    country risk premium». L'area conta più della dimensione — un peer dello
    stesso continente vale più di uno di taglia simile dall'altra parte del
    mondo — ma non è un vincolo: se nell'area non c'è abbastanza gente, si
    allarga, perché una regressione su due punti non è una regressione."""
    by_ind, by_sec = {}, {}
    for t, c in companies.items():
        by_ind.setdefault(c["sector"] or "Other", []).append(t)
        by_sec.setdefault((c["sector"] or "Other").split(" — ")[0], []).append(t)

    for t, c in companies.items():
        pool = [x for x in by_ind.get(c["sector"] or "Other", []) if x != t]
        if len(pool) < 3:                       # industria troppo sottile
            pool = [x for x in by_sec.get((c["sector"] or "Other").split(" — ")[0], []) if x != t]
        cap = c["price"] * c["shares"]
        area = _area(c)
        def chiave(x):
            pc = companies[x]
            pcap = pc["price"] * pc["shares"] or 1.0
            # distanza dimensionale in ordini di grandezza, più una penalità
            # se il peer sta in un'altra area valutaria e di rischio paese
            dist = abs(math.log10(pcap / cap)) if cap > 0 and pcap > 0 else 9.0
            return (0 if _area(pc) == area else 1, dist)
        pool.sort(key=chiave)
        scelti = pool[:PEERS_PER_COMPANY]
        # Normalizzazione (slide 19-20): «raccomandata quando abbiamo pochi
        # peer, perché rischieremmo di fornire valori troppo ottimistici o
        # pessimistici». Riporta il multiplo del comparabile allo sconto o
        # sovrapprezzo che ha tenuto storicamente rispetto alla nostra società:
        #   (multiplo medio 5Y del peer / multiplo medio 5Y nostra) × multiplo attuale nostro
        normalizza = len(scelti) < 5
        mio = _current_multiples(c)
        peers = []
        for x in scelti:
            pc = companies[x]
            fwd = lambda arr: _cagr(arr[3], arr[5], 2)
            m = _current_multiples(pc)
            if normalizza:
                m = _normalizza(m, pc, c, mio)
            peers.append({
                "name": pc["name"].split(" ")[0][:14],
                "revCagr": round(fwd(pc["fin"]["revenues"]), 4),
                "ebitdaCagr": round(fwd(pc["fin"]["ebitda"]), 4),
                "epsCagr": round(fwd(pc["fin"]["netIncome"]), 4),
                "evRev": m["evRev"],
                "evEbitda": m["evEbitda"],
                "pe": m["pe"],
            })
        c["peers"] = peers
        c.setdefault("peerInfo", {})["normalizzati"] = normalizza
        c["peerInfo"]["stessaArea"] = sum(1 for x in scelti if _area(companies[x]) == area)


def _normalizza(m, pc, c, mio):
    """Formula della slide 19, applicata multiplo per multiplo."""
    coppie = (("evRev", "ltmEvRev"), ("evEbitda", "ltmEvEbitda"), ("pe", "ltmPe"))
    out = dict(m)
    for chiave, storico in coppie:
        a = (pc.get("mult5") or {}).get(storico) or 0
        b = (c.get("mult5") or {}).get(storico) or 0
        if a > 0 and b > 0 and mio.get(chiave):
            lo, hi = MULT_CAPS[chiave]
            out[chiave] = round(min(max((a / b) * mio[chiave], lo), hi), 2)
    return out


def sector_drivers(companies):
    """Driver del profilo di business che si misurano sul SETTORE, non sulla
    singola società: vanno calcolati qui, dove l'universo è tutto in memoria.

    · Crescita del settore (slide 9-13). La slide chiede il CAGR di mercato e
      ripiega sul CAGR dei ricavi della società solo quando quello di mercato
      non è reperibile. Il CAGR aggregato dei ricavi di tutte le società
      coperte della stessa industria è più vicino al dato richiesto: è la
      crescita del mercato misurata su chi lo compone, non su un solo player.

    · Situazione competitiva (slide 23-29). La slide vuole due cose insieme: se
      il mercato è concentrato o frammentato, e che peso ha la società dentro
      di esso. Entrambe si leggono dalle quote di fatturato: l'indice di
      Herfindahl sulle quote dice quanto il mercato è concentrato (sopra 0,18
      concentrato, sotto 0,10 frammentato, le soglie antitrust standard), la
      quota della società e il distacco dal primo dicono il posizionamento.

    Il raggruppamento parte dall'INDUSTRIA («Auto Manufacturers»), non dal
    macro-settore («Consumer Cyclical»), che metterebbe Ferrari, Amazon e
    Chipotle nello stesso mercato. Sotto le tre società coperte l'industria non
    fa statistica e si risale al macro-settore; sotto le tre anche lì, per la
    crescita resta il ripiego che la slide autorizza — il CAGR della società.
    """
    per_industria, per_settore = {}, {}
    for t, c in companies.items():
        per_industria.setdefault(c["sector"] or "Other", []).append(t)
        per_settore.setdefault((c["sector"] or "Other").split(" — ")[0], []).append(t)

    for t, c in companies.items():
        gruppo = per_industria.get(c["sector"] or "Other", [])
        livello = "industria"
        if len(gruppo) < 3:
            gruppo = per_settore.get((c["sector"] or "Other").split(" — ")[0], [])
            livello = "settore"
        mis = c.setdefault("businessInputs", {})
        mis["gruppo"] = livello
        mis["societaCoperte"] = len(gruppo)
        if len(gruppo) < 3:
            continue

        # --- crescita aggregata: ultimo consuntivo → 3° anno di stima, 3 anni
        # La società si esclude dal proprio aggregato: la crescita del mercato
        # deve essere un termine di paragone indipendente da chi si sta
        # valutando. Nvidia pesa così tanto nei semiconduttori che il CAGR del
        # settore era in pratica il suo, e il DCF finiva per ancorare la sua
        # crescita futura a sé stessa.
        vivi = [x for x in gruppo if x != t and companies[x]["fin"]["revenues"][2] > 0]
        base = sum(companies[x]["fin"]["revenues"][2] for x in vivi)
        avanti = sum(companies[x]["fin"]["revenues"][5] for x in vivi)
        cagr_gruppo = _cagr(base, avanti, 3) if len(vivi) >= 2 else None
        if cagr_gruppo:
            mis["cagrSettore"] = round(cagr_gruppo, 4)
            c["business"]["crescita"] = tf._score_band(-cagr_gruppo, tf.BAND_CRESCITA)
            _riancora_crescita_dcf(c, cagr_gruppo)

        # --- concentrazione del mercato e posizionamento (qui la società
        # rientra: la sua quota si misura sul mercato di cui fa parte)
        ricavi = {x: companies[x]["fin"]["revenues"][2] for x in gruppo
                  if companies[x]["fin"]["revenues"][2] > 0}
        totale = sum(ricavi.values())
        if totale <= 0:
            continue
        quote = sorted((v / totale for v in ricavi.values()), reverse=True)
        hhi = sum(q * q for q in quote)
        quota = (ricavi.get(t, 0.0) / totale)
        mis["quotaSettore"] = round(quota, 4)
        mis["hhiSettore"] = round(hhi, 4)
        c["business"]["concentrazione"] = _score_competitiva(quota, quote[0], hhi)


def _riancora_crescita_dcf(c, cagr_settore):
    """Crescita dei ricavi nella seconda fase del DCF (slide 5-7 del modulo DCF).

    La dispensa è esplicita su dove guardare dopo il terzo anno di piano:
    «cercheremo su Google nome del settore + market CAGR, in maniera da avere
    una previsione degli economisti sulla crescita di quell'industria specifica
    sul medio periodo», e nell'esempio J&J riduce la crescita «così che il
    tasso medio 2022-2026 sia del 4%, in linea con le attese degli economisti».
    Cioè: dal quarto anno si segue il MERCATO, non l'estrapolazione della
    singola società.

    Prima la sfumatura partiva dal CAGR atteso della società stessa: Oracle,
    che gli analisti danno al 28% sui tre anni di piano, proseguiva al 28% anche
    al quarto e arrivava al decimo anno con ricavi 6,4 volte quelli di oggi.
    Ora il punto di partenza della seconda fase è il minore fra la crescita
    della società e quella del suo settore — mai sotto la crescita perpetua,
    che è il punto di arrivo."""
    dcf = c.get("dcf") or {}
    g_fin = dcf.get("g")
    growth = dcf.get("growth")
    if not growth or g_fin is None:
        return
    fwd = _cagr(c["fin"]["revenues"][3], c["fin"]["revenues"][5], 2)
    partenza = max(min(fwd, cagr_settore), g_fin)
    dcf["growth"] = [round(x, 4) for x in tf._fade(partenza, g_fin, 7)]
    dcf["crescitaFase2"] = "settore" if cagr_settore < fwd else "societa"


def _score_competitiva(quota, leader, hhi):
    """Le quattro fasce del foglio, riga 23, su scala 0-11:
       Monopolio (11,10,9) · Oligopolio o (co-)leadership in un mercato
       concentrato (8,7,6) · (Co-)leadership in un mercato frammentato o
       posizionamento intermedio (5,4,3) · Posizionamento debole (2,1,0)."""
    concentrato = hhi >= 0.18
    frammentato = hhi < 0.10
    coleader = leader > 0 and quota >= 0.5 * leader     # il primo o chi gli sta a ridosso
    if quota >= 0.70:
        scale, lo, hi = [11, 10, 9], 0.70, 1.00
    elif coleader and concentrato:
        scale, lo, hi = [8, 7, 6], 0.5 * leader, leader
    elif coleader or not frammentato:
        scale, lo, hi = [5, 4, 3], 0.0, leader
    else:
        scale, lo, hi = [2, 1, 0], 0.0, max(0.5 * leader, 1e-9)
    pos = 0.0 if hi <= lo else min(max((quota - lo) / (hi - lo), 0.0), 1.0)
    return scale[int(round((1.0 - pos) * (len(scale) - 1)))]


# Multipli usati nella peer analysis: quelli a cui il peer tratta ADESSO, e
# FORWARD. Le colonne L, M, N del foglio "Profilo di mkt (peer analysis)" si
# chiamano «NTM EV/Revenues», «NTM EV/Ebitda», «NTM P/E»: sono i multipli
# correnti di ciascun comparabile, letti sulle grandezze dei prossimi dodici
# mesi, non medie storiche.
# Prima il build passava le medie a 5 anni del peer (mult5), con due
# conseguenze: due dei tre metodi — multipli storici e peer analysis —
# poggiavano sullo stesso identico dato, quindi non erano due valutazioni
# indipendenti che si controllano a vicenda ma la stessa mean reversion contata
# due volte; e il test che scarta il metodo «fuori scala rispetto alla mediana
# degli altri» ne usciva cieco.
NO_EV_SECTORS = ("Banks", "Insurance", "Capital Markets", "Asset Management")
# bande di sicurezza: un peer con Ebitda quasi nullo produce un multiplo di
# centinaia di volte che da solo ribalta la pendenza della regressione
MULT_CAPS = {"evRev": (0.1, 40.0), "evEbitda": (1.0, 60.0), "pe": (1.0, 80.0)}


def _current_multiples(pc):
    """EV e capitalizzazione di oggi sulle grandezze dei prossimi dodici mesi,
    cioè il primo anno di stima: è la definizione di multiplo NTM."""
    f = pc["fin"]
    def ntm(k):
        a = f[k]
        return a[3] if len(a) > 3 else a[2]
    mcap = pc["price"] * pc["shares"]
    pfn = f["stDebt"][2] + f["ltDebt"][2] - f["cash"][2] - f["stInv"][2]
    evn = mcap + pfn
    # nelle finanziarie la PFN non è debito operativo: i multipli su EV non
    # hanno significato e vengono lasciati a 0, che il motore scarta dalla retta
    ev_ok = evn > 0 and not any(k in (pc.get("sector") or "") for k in NO_EV_SECTORS)
    rev, ebitda, ni = ntm("revenues"), ntm("ebitda"), ntm("netIncome")
    def band(key, v):
        lo, hi = MULT_CAPS[key]
        return round(min(max(v, lo), hi), 2)
    return {
        "evRev":    band("evRev", evn / rev) if ev_ok and rev > 0 else 0,
        "evEbitda": band("evEbitda", evn / ebitda) if ev_ok and ebitda > 0 else 0,
        "pe":       band("pe", mcap / ni) if mcap > 0 and ni > 0 else 0,
    }



def _cagr(a, b, n):
    if a and b and a > 0 and b > 0 and n > 0:
        return (b / a) ** (1.0 / n) - 1.0
    return 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="numero massimo di titoli")
    ap.add_argument("--tickers", type=str, default="", help="lista ticker separati da virgola")
    ap.add_argument("--sleep", type=float, default=0.25, help="pausa tra le richieste (s)")
    # Recupero: Yahoo rifiuta a ondate, non per titolo. Ritentare la stessa
    # lista più lentamente recupera quasi tutto; chi fallisce anche qui ha un
    # problema suo (delisting, bilanci mancanti) e tiene il dato precedente.
    ap.add_argument("--retries", type=int, default=2, help="passate di recupero sulle società fallite")
    ap.add_argument("--retry-sleep", type=float, default=3.0, help="pausa fra i titoli nelle passate di recupero (s)")
    ap.add_argument("--europe-only", action="store_true")
    ap.add_argument("--us-only", action="store_true")
    ap.add_argument("--fresh", action="store_true",
                    help="riparte da zero (default: accumula sulle società già salvate)")
    ap.add_argument("--add-new", action="store_true",
                    help="scarica solo le società NON ancora salvate (per aggiungerne di nuove)")
    ap.add_argument("--source", choices=["fmp", "yahoo"], default="fmp",
                    help="fonte dati: fmp (chiave, solo 44 titoli sul free) "
                         "oppure yahoo (gratis, senza chiave, anche Europa)")
    ap.add_argument("--rotate", type=int, default=0,
                    help="ogni giorno elabora una finestra rotante di N titoli (per l'aggiornamento quotidiano automatico)")
    args = ap.parse_args()

    # la chiave serve solo alla fonte FMP: Yahoo è gratuito e senza chiave
    if args.source == "fmp" and not API_KEY:
        print("⚠️  Imposta la variabile d'ambiente FMP_API_KEY con la tua chiave.")
        print('    export FMP_API_KEY="..."')
        sys.exit(1)

    if API_KEY:
        update_risk_free()   # Treasury 10Y → market_params.json (se disponibile)

    if args.tickers:
        tickers = [t.strip() for t in args.tickers.split(",") if t.strip()]
    else:
        tickers = []
        if not args.europe_only:
            tickers += US_TICKERS
        if not args.us_only:
            # con Yahoo l'Europa è accessibile: si prendono le blue chip
            # (le società che contano). Con FMP servirebbe il piano a pagamento.
            tickers += EUROPE_BLUE_CHIPS if args.source == "yahoo" else EUROPE_TICKERS

    # accumula sulle società già scaricate (utile col piano gratuito, che ha
    # un limite giornaliero: così più run in giorni diversi si sommano)
    companies = {}
    if not args.fresh and os.path.exists(OUT):
        try:
            prev = json.load(open(OUT, encoding="utf-8"))
            companies = prev.get("companies", prev) or {}
            print(f"Riparto da {len(companies)} società già salvate (usa --fresh per azzerare).")
        except Exception:
            companies = {}

    # --add-new: salta le società già salvate e scarica solo quelle NUOVE
    # (così ogni giorno aggiungi titoli diversi senza rifare i vecchi)
    if args.add_new:
        tickers = [t for t in tickers if t not in companies]
        print(f"Solo nuove: {len(tickers)} titoli non ancora presenti.")
    # Salta i simboli bloccati dal piano free (402) visti di recente: non
    # sprechiamo quota su dati che non arriveranno. Ogni RECHECK_DAYS li
    # ricontrolliamo (se passi a un piano a pagamento, tornano da soli). Con
    # --tickers espliciti proviamo comunque (l'utente li ha chiesti apposta).
    locked = load_locked()
    # il blocco 402 riguarda solo FMP: su Yahoo quei simboli si scaricano
    if not args.tickers and args.source == "fmp":
        before = len(tickers)
        tickers = [t for t in tickers if not locked_recently(locked, t)]
        skipped = before - len(tickers)
        if skipped:
            print(f"Salto {skipped} simboli premium (piano free); ricontrollo dopo {RECHECK_DAYS} giorni.")
    # --rotate: finestra giornaliera che cicla su tutto l'universo nel tempo
    # (aggiorna i prezzi esistenti e aggiunge i nuovi, restando nel budget free)
    if args.rotate and tickers:
        chunks = [tickers[i:i + args.rotate] for i in range(0, len(tickers), args.rotate)]
        idx = datetime.date.today().toordinal() % len(chunks)
        tickers = chunks[idx]
        print(f"Rotazione giornaliera: finestra {idx + 1}/{len(chunks)} ({len(tickers)} titoli).")
    if args.limit:
        tickers = tickers[:args.limit]

    today_iso = datetime.date.today().isoformat()

    # ------------------------------------------------------------
    # Un titolo per volta. Ritorna "ok" | "premium" | "fail".
    # Il fallimento NON cancella il dato vecchio (scelta storica: meglio un
    # bilancio di tre mesi fa che nessun bilancio) — ma lascia la società
    # ferma, quindi va contato e ritentato, non ignorato.
    # ------------------------------------------------------------
    def process(t, label):
        print(label, end=" ")
        try:
            disp = t.split(".")[0]                 # simbolo mostrato (es. RACE)
            if args.source == "yahoo":
                data = yahoo_fetch(t)
            else:
                data = fetch_company(t)
                if isinstance(data, dict) and data.get("_premium"):
                    locked[t] = today_iso          # bloccato: ricorda la data
                    print("🔒 premium (piano free)")
                    return "premium"               # 1 sola chiamata spesa, salta il resto
            company = transform(disp, data) if data else None
            if company and company["fin"]["revenues"][2]:
                # data dello scarico: senza, una società ferma da settimane è
                # indistinguibile da una aggiornata stamattina
                company["dataAt"] = today_iso
                companies[t] = company             # chiave = ticker completo (univoco)
                locked.pop(t, None)                # caricato: se era bloccato, sbloccalo
                print("✓  rating input pronto")
                return "ok"
            print("—  dati insufficienti")
            return "fail"
        except Exception as e:
            print(f"✗  {e}")
            return "fail"

    print(f"Elaboro {len(tickers)} titoli…\n")
    ok, prem = 0, 0
    failed = []
    streak = 0
    for i, t in enumerate(tickers, 1):
        r = process(t, f"[{i}/{len(tickers)}] {t}")
        if r == "ok":
            ok += 1
            streak = 0
        elif r == "premium":
            prem += 1
            streak = 0
        else:
            failed.append(t)
            streak += 1
            # Yahoo non è un'API ufficiale e quando decide di rifiutare lo fa a
            # ondate: il 7/8/2026 sono fallite le prime 148 società di fila e
            # poi hanno funzionato tutte. Continuare a martellare alla stessa
            # cadenza spreca l'intera run — meglio fermarsi e lasciar passare
            # l'ondata. Le pause sono lunghe di proposito: il job gira di notte
            # e nessuno lo sta aspettando.
            if streak and streak % 5 == 0:
                pausa = 30 if streak < 15 else 90
                print(f"   ⏸  {streak} fallimenti di fila: pausa di {pausa}s (Yahoo sta rifiutando)")
                time.sleep(pausa)
        time.sleep(args.sleep)

    # ---- passate di recupero ----
    # Stessa lista, più lenta. Se il rifiuto era temporaneo qui rientra;
    # se è un problema del titolo (delisting, dati mancanti) fallisce di nuovo
    # e resta con l'ultimo dato buono, che è esattamente ciò che si vuole.
    for attempt in range(1, args.retries + 1):
        if not failed:
            break
        pausa = 60 * attempt
        print(f"\n↻ Recupero {attempt}/{args.retries}: {len(failed)} società da ritentare "
              f"(pausa di {pausa}s, poi {args.retry_sleep}s fra un titolo e l'altro)")
        time.sleep(pausa)
        again, failed = failed, []
        for i, t in enumerate(again, 1):
            r = process(t, f"[{attempt}·{i}/{len(again)}] {t}")
            if r == "ok":
                ok += 1
            elif r == "premium":
                prem += 1
            else:
                failed.append(t)
            time.sleep(args.retry_sleep)

    ko = len(failed)
    save_locked(locked)

    print(f"\nAssocio i peer di settore e calcolo i driver settoriali…")
    assign_peers(companies)
    sector_drivers(companies)

    out = {
        "generatedAt": datetime.datetime.now().isoformat(),
        "source": "Yahoo Finance" if args.source == "yahoo" else "Financial Modeling Prep",
        "count": len(companies),
        "companies": companies,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    # versione incorporabile via <script> (funziona anche aprendo con file://)
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("/* Generato da build/build.py — dati reali incorporati (per file://). Non modificare a mano. */\n")
        f.write("window.TQ_DATA = ")
        json.dump(out, f, ensure_ascii=False)
        f.write(";\n")
    print(f"\n✅ Scritto {os.path.abspath(OUT)}")
    print(f"   e {os.path.abspath(OUT_JS)}")
    print(f"   {ok} società OK · {prem} premium (piano free) · {ko} scartate")
    if failed:
        print(f"   non aggiornate: {', '.join(failed[:20])}{'…' if len(failed) > 20 else ''}")

    # ---- quanto è vecchio ciò che il sito sta mostrando ----
    # Senza questa riga una società ferma da tre settimane è indistinguibile da
    # una scaricata stamattina, e il modello lavora su bilanci vecchi in
    # silenzio. (I PREZZI invece li rinfresca build/prices.py a ogni run.)
    oggi = datetime.date.today()
    eta, senza_data = [], 0
    for c in companies.values():
        d = c.get("dataAt")
        if d:
            eta.append((oggi - datetime.date.fromisoformat(d)).days)
        else:
            senza_data += 1
    fresche = sum(1 for e in eta if e == 0)
    parti = [f"{fresche}/{len(companies)} aggiornati oggi"]
    vecchi = [e for e in eta if e > 0]
    if vecchi:
        parti.append(f"il più vecchio risale a {max(vecchi)} giorni fa")
    if senza_data:
        parti.append(f"{senza_data} senza data (scaricati prima che venisse registrata)")
    print("   bilanci: " + " · ".join(parti))

    # Orfani: società rimaste in companies.json ma non più (o non ancora) negli
    # elenchi di config.py. build.py itera SOLO sugli elenchi, quindi i loro
    # bilanci non li aggiorna nessuno e restano fermi per sempre in silenzio.
    universo = set(US_TICKERS) | set(EUROPE_TICKERS) | set(EUROPE_BLUE_CHIPS)
    orfani = [t for t in companies if t not in universo]
    if orfani:
        print(f"   ⚠  {len(orfani)} società nei dati ma fuori da config.py "
              f"(i bilanci non verranno più aggiornati): {', '.join(sorted(orfani))}")


if __name__ == "__main__":
    main()
