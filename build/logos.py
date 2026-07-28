#!/usr/bin/env python3
"""
Aequm — Download dei loghi societari
------------------------------------
Scarica il logo di ogni società presente in data/companies.json e lo salva in
assets/logos/<TICKER>.png, così il sito resta autonomo (funziona anche offline
e aprendo index.html con doppio click, senza dipendere da un server esterno).

Il CDN dei loghi di Financial Modeling Prep è pubblico: NON serve la chiave API
e risponde anche per i titoli che il piano gratuito blocca (402) e per le borse
europee. Quindi i loghi si possono avere per l'intero universo, non solo per le
44 società attualmente scaricabili.

Uso:
    python3 logos.py                 # solo i loghi mancanti
    python3 logos.py --force         # riscarica tutto
    python3 logos.py --tickers AAPL MSFT
"""

import argparse
import glob
import json
import os
import ssl
import struct
import sys
import time
import urllib.error
import urllib.request
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data", "companies.json")
LOGO_DIR = os.path.join(ROOT, "assets", "logos")
MANIFEST = os.path.join(ROOT, "js", "logos-data.js")
CDN = "https://images.financialmodelingprep.com/symbol/{}.png"

# Python di python.org su macOS non ha i certificati di sistema (come build.py)
CTX = ssl._create_unverified_context()

MIN_BYTES = 200          # sotto questa soglia è un placeholder / errore, non un logo


def load_tickers():
    if not os.path.exists(DATA):
        sys.exit("data/companies.json non trovato: esegui prima build.py")
    with open(DATA) as f:
        raw = json.load(f)
    companies = raw.get("companies", raw)
    return sorted(companies.keys())


def fetch_logo(ticker, dest, force=False):
    """Ritorna 'ok' | 'skip' | 'vuoto' | 'errore'."""
    if os.path.exists(dest) and not force and os.path.getsize(dest) >= MIN_BYTES:
        return "skip"
    req = urllib.request.Request(
        CDN.format(ticker),
        headers={"User-Agent": "Aequm/1.0 (uso personale)"},
    )
    try:
        with urllib.request.urlopen(req, context=CTX, timeout=30) as r:
            if r.status != 200:
                return "errore"
            blob = r.read()
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError):
        return "errore"

    # un PNG valido inizia con la firma \x89PNG
    if len(blob) < MIN_BYTES or not blob.startswith(b"\x89PNG"):
        return "vuoto"

    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "wb") as f:
        f.write(blob)
    return "ok"


# ----------------------------------------------------------------------
# Tono del logo: serve a scegliere lo sfondo della piastrella nel sito.
# Un logo scuro sparirebbe sul nero, uno bianco sparirebbe sul bianco:
# si misura la luminosità media dei pixel non trasparenti e si classifica.
# (decodifica PNG con la sola libreria standard: niente Pillow da installare)
# ----------------------------------------------------------------------
def _png_pixels(path):
    d = open(path, "rb").read()
    if not d.startswith(b"\x89PNG"):
        return None
    pos, idat, plte, trns = 8, b"", None, None
    w = h = bd = ct = None
    while pos < len(d):
        ln = struct.unpack(">I", d[pos:pos + 4])[0]
        typ = d[pos + 4:pos + 8]
        data = d[pos + 8:pos + 8 + ln]
        if typ == b"IHDR":
            w, h, bd, ct = struct.unpack(">IIBB", data[:10])
        elif typ == b"IDAT":
            idat += data
        elif typ == b"PLTE":
            plte = data
        elif typ == b"tRNS":
            trns = data
        pos += 12 + ln
    ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(ct)
    if bd != 8 or ch is None:
        return None
    raw = zlib.decompress(idat)
    out, stride, prev, i = [], w * ch, bytearray(w * ch), 0
    for _ in range(h):
        f = raw[i]; i += 1
        line = bytearray(raw[i:i + stride]); i += stride
        for x in range(stride):                      # ricostruzione dei filtri PNG
            a = line[x - ch] if x >= ch else 0
            b = prev[x]
            c = prev[x - ch] if x >= ch else 0
            if f == 1:
                line[x] = (line[x] + a) & 255
            elif f == 2:
                line[x] = (line[x] + b) & 255
            elif f == 3:
                line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if (pa <= pb and pa <= pc) else (b if pb <= pc else c))) & 255
        prev = line[:]
        for x in range(w):
            px = line[x * ch:(x + 1) * ch]
            if ct == 6:
                out.append((px[0], px[1], px[2], px[3]))
            elif ct == 2:
                out.append((px[0], px[1], px[2], 255))
            elif ct == 4:
                out.append((px[0], px[0], px[0], px[1]))
            elif ct == 0:
                out.append((px[0], px[0], px[0], 255))
            elif ct == 3:
                idx = px[0]
                r, g, b = plte[idx * 3:idx * 3 + 3]
                out.append((r, g, b, trns[idx] if trns and idx < len(trns) else 255))
    return out


def logo_tone(path):
    """'dark' (serve piastrella chiara) · 'light' (serve fondo scuro) · 'mid'.

    Due casi diversi:
    · il PNG ha già un suo sfondo opaco (poca trasparenza) → l'immagine copre
      la piastrella, il colore sotto è irrilevante: 'mid';
    · è un marchio ritagliato su trasparente → decide la luminosità media,
      perché un marchio nero sparirebbe sul nero e uno bianco sul bianco.
    """
    try:
        px = _png_pixels(path)
    except Exception:
        return "mid"
    if not px:
        return "mid"
    vis = [p for p in px if p[3] > 40]
    if not vis:
        return "mid"
    if (len(px) - len(vis)) / len(px) < 0.25:      # sfondo proprio: tono ininfluente
        return "mid"
    lum = sum(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in vis) / len(vis)
    return "dark" if lum < 75 else ("light" if lum > 185 else "mid")


def write_manifest():
    """js/logos-data.js — window.TQ_LOGOS = {TICKER: tono}. Serve al sito per
    scegliere lo sfondo giusto; è un file .js (non .json) così funziona
    anche aprendo index.html con doppio click (file://)."""
    tones = {}
    for f in sorted(glob.glob(os.path.join(LOGO_DIR, "*.png"))):
        t = os.path.basename(f)[:-4]
        if os.path.getsize(f) >= MIN_BYTES:
            tones[t] = logo_tone(f)
    os.makedirs(os.path.dirname(MANIFEST), exist_ok=True)
    with open(MANIFEST, "w") as f:
        f.write("/* Generato da build/logos.py — tono di ogni logo (dark/light/mid). Non modificare a mano. */\n")
        f.write("window.TQ_LOGOS = " + json.dumps(tones, sort_keys=True, separators=(",", ":")) + ";\n")
    return tones


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="riscarica anche i loghi già presenti")
    ap.add_argument("--tickers", nargs="*", help="scarica solo questi ticker")
    ap.add_argument("--sleep", type=float, default=0.15, help="pausa tra una richiesta e l'altra")
    args = ap.parse_args()

    tickers = args.tickers if args.tickers else load_tickers()
    os.makedirs(LOGO_DIR, exist_ok=True)

    tally = {"ok": 0, "skip": 0, "vuoto": 0, "errore": 0}
    mancanti = []
    for t in tickers:
        dest = os.path.join(LOGO_DIR, t + ".png")
        esito = fetch_logo(t, dest, force=args.force)
        tally[esito] += 1
        if esito in ("vuoto", "errore"):
            mancanti.append(t)
        if esito == "ok":
            time.sleep(args.sleep)

    print("loghi: {ok} scaricati · {skip} già presenti · {vuoto} vuoti · {errore} errori".format(**tally))
    if mancanti:
        # nessun dramma: il sito mostra il riquadro con l'iniziale come prima
        print("senza logo (resta l'iniziale):", ", ".join(mancanti))

    tones = write_manifest()
    conta = {}
    for v in tones.values():
        conta[v] = conta.get(v, 0) + 1
    print("js/logos-data.js: %d loghi (%s)" % (
        len(tones), " · ".join("%s %d" % (k, conta[k]) for k in sorted(conta))))


if __name__ == "__main__":
    main()
