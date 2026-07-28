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

import wikilogos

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
    prepare_for_dark(dest)          # adatta subito il logo al fondo nero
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


# ----------------------------------------------------------------------
# Preparazione dei loghi per il fondo NERO del sito
# ----------------------------------------------------------------------
# I loghi del CDN sono pensati per fondo chiaro: 81 su 191 hanno uno sfondo
# bianco "cotto" dentro il PNG (su nero si vedrebbe un rettangolo) e diversi
# marchi sono neri (invisibili sul nero). Qui si fanno due cose:
#   1. si toglie lo sfondo, ma solo la regione CONNESSA ai bordi — un
#      riempimento a partire dal perimetro — così le parti bianche INTERNE
#      al marchio (una lettera in negativo dentro un cerchio) restano;
#   2. i marchi scuri e monocromatici vengono portati a bianco; quelli molto
#      scuri ma colorati vengono solo schiariti, per non falsare i colori
#      del brand (invertire il blu darebbe giallo).
# Si scrive con la sola libreria standard: niente Pillow da installare.
# ----------------------------------------------------------------------
def _write_png(path, w, h, px):
    """Scrive un PNG RGBA a 8 bit (filtro 0, nessuna predizione)."""
    raw = bytearray()
    for y in range(h):
        raw.append(0)                                  # filtro "None" per riga
        for x in range(w):
            raw.extend(px[y * w + x])
    def chunk(typ, data):
        c = struct.pack(">I", len(data)) + typ + data
        return c + struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)
    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
           + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)


def _png_size(path):
    d = open(path, "rb").read(33)
    w, h = struct.unpack(">II", d[16:24])
    return w, h


def _strip_background(px, w, h):
    """Rende trasparente lo sfondo connesso ai bordi. Ritorna True se ha agito."""
    # Colore di sfondo: il più frequente lungo il perimetro. Si contano anche i
    # pixel SEMITRASPARENTI (alfa>40) e quelli già trasparenti: alcuni loghi
    # hanno il fondo bianco con i bordi sfumati (Analog Devices) e limitarsi ai
    # pixel pienamente opachi faceva scendere il conteggio sotto la soglia,
    # lasciando il riquadro bianco al suo posto.
    bordo = {}
    trasparenti_bordo = 0
    for x in range(w):
        for y in (0, h - 1):
            p = px[y * w + x]
            if p[3] > 40:
                bordo[p[:3]] = bordo.get(p[:3], 0) + 1
            else:
                trasparenti_bordo += 1
    for y in range(h):
        for x in (0, w - 1):
            p = px[y * w + x]
            if p[3] > 40:
                bordo[p[:3]] = bordo.get(p[:3], 0) + 1
            else:
                trasparenti_bordo += 1
    if not bordo:
        return False
    # Se il perimetro è già in gran parte TRASPARENTE il logo è un marchio
    # ritagliato: non c'è nessuno sfondo da togliere. Senza questo controllo il
    # riempimento partirebbe da un pixel qualsiasi del marchio che tocca il
    # bordo e lo divorerebbe (errore che aveva svuotato una cinquantina di file).
    if trasparenti_bordo >= (2 * (w + h)) * 0.5:
        return False
    # colore di sfondo = il più frequente, ma il confronto si fa per VICINANZA:
    # molti loghi hanno un bianco leggermente variabile (#fff, #eff, #f0f0f2…)
    # e pretendere un colore identico farebbe fallire il riconoscimento
    bg = max(bordo, key=bordo.get)
    perimetro = 2 * (w + h)
    simili = sum(n for col, n in bordo.items()
                 if abs(col[0] - bg[0]) + abs(col[1] - bg[1]) + abs(col[2] - bg[2]) <= 40)
    if simili < perimetro * 0.5:           # bordo non uniforme: niente sfondo da togliere
        return False

    def vicino(p, tol):
        return (abs(p[0] - bg[0]) + abs(p[1] - bg[1]) + abs(p[2] - bg[2])) <= tol

    TOL, TOL_SFUMA = 40, 150
    visti = bytearray(w * h)
    stack = []
    for x in range(w):
        for y in (0, h - 1):
            stack.append(y * w + x)
    for y in range(h):
        for x in (0, w - 1):
            stack.append(y * w + x)
    while stack:
        i = stack.pop()
        if visti[i]:
            continue
        p = px[i]
        if p[3] < 40 or vicino(p, TOL):
            visti[i] = 1
            px[i] = (p[0], p[1], p[2], 0)
            y, x = divmod(i, w)
            if x > 0: stack.append(i - 1)
            if x < w - 1: stack.append(i + 1)
            if y > 0: stack.append(i - w)
            if y < h - 1: stack.append(i + w)
        else:
            visti[i] = 1
            # bordo antialiasato: alfa proporzionale alla distanza dallo sfondo
            d = abs(p[0] - bg[0]) + abs(p[1] - bg[1]) + abs(p[2] - bg[2])
            if d < TOL_SFUMA:
                px[i] = (p[0], p[1], p[2], int(p[3] * (d - TOL) / (TOL_SFUMA - TOL)))
    return True


def _visible_stats(px):
    """(luminanza, saturazione, canale più acceso) dei pixel non trasparenti.

    Per la visibilità su NERO conta il canale più acceso, non la luminanza:
    un rosso pieno (255,0,0) ha luminanza bassa ma si vede benissimo.
    """
    vis = [p for p in px if p[3] > 40]
    if not vis:
        return None, None, None
    lum = sum(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in vis) / len(vis)
    sat = sum(max(p[:3]) - min(p[:3]) for p in vis) / len(vis)
    mx = sum(max(p[:3]) for p in vis) / len(vis)
    return lum, sat, mx


def _lighten_for_dark_bg(px):
    """Marchi scuri -> visibili sul nero. Ritorna l'operazione applicata."""
    lum, sat, mx = _visible_stats(px)
    if lum is None:
        return "nessuna"

    # Immagine ancora tutta opaca: non è un marchio ritagliato ma un riquadro
    # intero. Toccarla sarebbe controproducente — schiarire un'immagine dal
    # fondo scuro (LVMH, AB InBev) la trasformerebbe in un rettangolo chiaro
    # ben visibile, mentre così com'è si fonde col nero della pagina.
    trasparenti = sum(1 for p in px if p[3] <= 40)
    if trasparenti < len(px) * 0.15:
        return "nessuna"

    if mx >= 150:
        return "nessuna"                               # già ben leggibile sul nero
    if mx < 30:
        # nero pieno: moltiplicare non schiarirebbe nulla (0 x k = 0), si inverte
        for i, p in enumerate(px):
            if p[3] > 0:
                px[i] = (255 - p[0], 255 - p[1], 255 - p[2], p[3])
        return "invertito"
    # tutto il resto (grigi medi e colori cupi) si schiarisce mantenendo la
    # tinta: invertire un grigio medio lo lascerebbe altrettanto spento, e
    # invertire un colore ne cambierebbe la tinta (il blu diventerebbe giallo)
    k = 175.0 / max(mx, 1.0)
    for i, p in enumerate(px):
        if p[3] > 0:
            px[i] = (min(255, int(p[0] * k)), min(255, int(p[1] * k)), min(255, int(p[2] * k)), p[3])
    return "schiarito"


def prepare_for_dark(path):
    """Adatta un logo al fondo nero. Ritorna una descrizione di cosa ha fatto."""
    try:
        px = _png_pixels(path)
        w, h = _png_size(path)
    except Exception:
        return "illeggibile"
    if not px or len(px) != w * h:
        return "illeggibile"
    px = list(px)
    prima = [p for p in px if p[3] > 40]
    intatti = list(px)
    tolto = _strip_background(px, w, h)
    # Rete di sicurezza: se la rimozione dello sfondo ha cancellato (quasi)
    # tutto, vuol dire che quel "fondo" era il marchio stesso — succede con
    # immagini interamente bianche in cui la sagoma è ritagliata in trasparenza
    # (Analog Devices). Meglio il logo originale che nessun logo.
    dopo = sum(1 for p in px if p[3] > 40)
    if prima and dopo < len(prima) * 0.02:
        px = intatti
        tolto = False
    op = _lighten_for_dark_bg(px)
    try:
        _write_png(path, w, h, px)
    except Exception:
        return "scrittura fallita"
    return ("sfondo tolto·" if tolto else "") + op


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



# ----------------------------------------------------------------------
# Scelta della fonte migliore per ogni logo
# ----------------------------------------------------------------------
def qualita(path):
    """Quanto un logo è adatto al fondo nero. -1 se inutilizzabile.

    Conta soprattutto che sia un marchio RITAGLIATO (molta trasparenza) e non
    un riquadro con lo sfondo cotto dentro l'immagine, e che si veda sul nero.
    """
    try:
        px = _png_pixels(path)
    except Exception:
        return -1
    if not px:
        return -1
    vis = [p for p in px if p[3] > 40]
    if not vis:
        return -1
    trasp = (len(px) - len(vis)) / len(px)
    _, _, mx = _visible_stats(px)
    punti = 0.0
    punti += min(trasp, 0.85) * 10          # trasparenza: il fattore decisivo
    if mx >= 95:
        punti += 3                          # visibile sul fondo scuro
    if trasp < 0.05:
        punti -= 4                          # immagine piena: quasi certo un riquadro
    # Proporzione: il sito mostra i loghi in un riquadro QUADRATO da 44px, dove
    # un wordmark lungo (Colgate-Palmolive: 960x128) si riduce a una striscia
    # alta 6 pixel, illeggibile. Si penalizzano le forme molto allungate, così
    # a parità di qualità vince la versione compatta.
    try:
        w, h = _png_size(path)
        rapporto = max(w, h) / max(min(w, h), 1)
        if rapporto > 3:
            punti -= min((rapporto - 3) * 1.5, 7)
    except Exception:
        pass
    return punti


def aggiorna_da_wikidata(tickers, nomi, force=False, larghezza=512):
    """Sostituisce i loghi con quelli ufficiali di Wikidata quando sono migliori."""
    w = wikilogos.Wiki()
    esiti = {"wikidata": [], "tenuto_fmp": [], "senza_wikidata": [], "errore": []}
    for i, t in enumerate(tickers, 1):
        dest = os.path.join(LOGO_DIR, t + ".png")
        attuale = qualita(dest) if os.path.exists(dest) else -1
        try:
            f, qid = w.trova(t, nomi.get(t, t))
            if not f:
                esiti["senza_wikidata"].append(t)
                continue
            blob = w.scarica(f, larghezza)
            if not blob or len(blob) < MIN_BYTES:
                esiti["errore"].append(t)
                continue
            tmp = dest + ".wiki"
            open(tmp, "wb").write(blob)
            prepare_for_dark(tmp)
            nuovo = qualita(tmp)
            if nuovo > attuale:
                os.replace(tmp, dest)
                esiti["wikidata"].append(t)
            else:
                os.remove(tmp)
                esiti["tenuto_fmp"].append(t)
        except Exception:
            esiti["errore"].append(t)
        if i % 25 == 0:
            w.salva_cache()
            print(f"   … {i}/{len(tickers)}")
    w.salva_cache()
    return esiti


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="riscarica anche i loghi già presenti")
    ap.add_argument("--tickers", nargs="*", help="scarica solo questi ticker")
    ap.add_argument("--sleep", type=float, default=0.15, help="pausa tra una richiesta e l'altra")
    ap.add_argument("--wikidata", action="store_true",
                    help="prende i loghi ufficiali da Wikidata/Commons quando sono migliori")
    ap.add_argument("--reprocess", action="store_true",
                    help="rielabora per il fondo nero i loghi già presenti (non scarica)")
    args = ap.parse_args()

    if args.wikidata:
        with open(DATA) as fh:
            raw = json.load(fh)
        companies = raw.get("companies", raw)
        nomi = {t: c.get("name", t) for t, c in companies.items()}
        tickers = args.tickers if args.tickers else sorted(companies.keys())
        print(f"Loghi ufficiali da Wikidata per {len(tickers)} società…")
        e = aggiorna_da_wikidata(tickers, nomi, force=args.force)
        print(f"  sostituiti con Wikidata : {len(e['wikidata'])}")
        print(f"  tenuto quello esistente : {len(e['tenuto_fmp'])}")
        print(f"  senza logo su Wikidata  : {len(e['senza_wikidata'])} {e['senza_wikidata'][:12]}")
        print(f"  errori                  : {len(e['errore'])} {e['errore'][:12]}")
        tones = write_manifest()
        print(f"js/logos-data.js aggiornato ({len(tones)} loghi)")
        return

    if args.reprocess:
        conta = {}
        for f in sorted(glob.glob(os.path.join(LOGO_DIR, "*.png"))):
            esito = prepare_for_dark(f)
            conta[esito] = conta.get(esito, 0) + 1
        for k in sorted(conta):
            print(f"  {k}: {conta[k]}")
        tones = write_manifest()
        print(f"js/logos-data.js aggiornato ({len(tones)} loghi)")
        return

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
