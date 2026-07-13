#!/usr/bin/env python3
"""
TINAZ QUANT — Import del recap Bloomberg "Markets Daily" nella sezione News
============================================================================
La newsletter arriva ogni giorno via mail. Questo script la trasforma in
notizie per il sito (chiave speciale "_market" in companies.json['news']).

Due modalità:
  1) IMAP (automatica, per refresh_daily.sh):
         python3 news_email.py --imap
     Legge le mail recenti da Gmail. Servono in secrets.env:
         GMAIL_USER="tinazzi.t@gmail.com"
         GMAIL_APP_PASSWORD="xxxx xxxx xxxx xxxx"   (password per le app,
             da creare su https://myaccount.google.com/apppasswords —
             richiede la verifica in due passaggi attiva)
     Senza password lo script esce senza errore (l'automazione non si rompe).

  2) File .eml (manuale):
         python3 news_email.py --eml ~/Downloads/qualcosa.eml

La sezione News accumula i recap degli ultimi KEEP_DAYS giorni (1 mese):
ogni giorno si aggiunge il nuovo, i più vecchi di un mese escono. Il
re-import dello stesso giorno è idempotente. SOLO la newsletter "Markets
Daily" viene importata: nessun'altra mail. Solo libreria standard.
"""
import argparse
import datetime
import email
import email.policy
import email.utils
import imaplib
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "data", "companies.json")
OUT_JS = os.path.join(HERE, "..", "js", "companies-data.js")
MARKET_KEY = "_market"
KEEP_DAYS = 31          # l'archivio dei recap dura 1 mese
BLOOMBERG_FROM = "noreply@news.bloomberg.com"
SUBJECT_MATCH = "Markets Daily"

# ----------------------------------------------------------------------
# Parsing della newsletter (dalla parte text/plain)
# ----------------------------------------------------------------------

ZWCH = re.compile(r"[‌​­﻿]")          # zero-width e simili
URLTOK = re.compile(r"<\s*(https?://[^>]+?)\s*>", re.S)    # link su riga propria
TRACK = re.compile(r"[?&](cmpid|utm_[a-z]+)=[^&\s]*")

# marker di fine sezione (stabili nel formato Bloomberg)
SECTION_STOPS = ("On the move", "What we're reading", "What we’re reading",
                 "One number to start your day", "Word from", "Play Alphadots",
                 "Please share your thoughts", "Enjoying Markets Daily")


def clean_url(u):
    """Toglie i parametri di tracking, tiene l'articolo."""
    u = re.sub(r"\s+", "", u)
    u = TRACK.sub("", u)
    return u.replace("?&", "?").rstrip("?&")


def parse_newsletter(text, msg_date, browser_url):
    """Testo piano della newsletter → digest STRUTTURATO con tutto il contenuto,
    per leggerlo direttamente sul sito (uso personale) senza aprire Bloomberg."""
    text = ZWCH.sub("", text)
    # sostituisce i link <...> con un token, così le righe restano allineate
    urls = []
    def keep(m):
        urls.append(clean_url(m.group(1)))
        return f" \x00{len(urls)-1}\x00 "
    text = URLTOK.sub(keep, text)
    lines = [l.strip() for l in text.split("\n")]

    def find(*markers):
        for i, l in enumerate(lines):
            if any(l.startswith(mk) for mk in markers):
                return i
        return -1

    def strip_tok(s):
        return re.sub(r"\s*\x00\d+\x00\s*", " ", s).strip()

    def only_tok(s):
        return bool(s) and not strip_tok(s)

    def tidy(s):
        s = re.sub(r"\s+", " ", s)
        s = re.sub(r"\s+([,.;:%])", r"\1", s)          # niente spazio prima della punteggiatura
        return s.strip(" ,;—-")

    # ---- confini delle sezioni note ----
    iSnap = find("Market Snapshot")
    i5    = find("Five things you need to know")
    iMove = find("On the move")
    iWord = find("Word from")
    iPlay = find("Play Alphadots")
    iNum  = find("One number to start your day")
    iRead = find("What we're reading", "What we’re reading")
    iEnd  = find("Please share your thoughts", "Enjoying Markets Daily", "Follow Us")
    if iEnd < 0: iEnd = len(lines)
    marks = sorted(i for i in (iSnap, i5, iMove, iWord, iPlay, iNum, iRead, iEnd) if i >= 0)
    def next_mark(i):
        for m in marks:
            if m > i: return m
        return iEnd

    def paras(a, b):
        """Blocco di righe → paragrafi (separati da righe vuote), senza link."""
        out, cur = [], []
        for l in lines[a:b]:
            if only_tok(l): continue
            if l: cur.append(l)
            elif cur: out.append(tidy(strip_tok(" ".join(cur)))); cur = []
        if cur: out.append(tidy(strip_tok(" ".join(cur))))
        # via i residui: firme "—Autore", promo del gioco, righe vuote
        return [p for p in out if p and not p.startswith("—") and len(p) > 2]

    def bullets(a, b, maxn=8, detect_heading=False):
        """'* testo' + continuazioni; se detect_heading, si ferma quando dopo una
        frase conclusa arriva una riga corta senza punteggiatura (titolo articolo)."""
        groups, cur, head_at = [], None, None
        i = a
        while i < b and len(groups) < maxn + 1:
            l = lines[i]
            if l.startswith("* "):
                if cur: groups.append(cur)
                cur = [l[2:]]
            elif cur is not None and l:
                if detect_heading and not only_tok(l):
                    prev = tidy(strip_tok(" ".join(cur)))
                    if (prev.endswith((".", "!", "?", "%", "”")) and len(l) <= 45
                            and not re.search(r"[.:!?]$", l) and l[0].isupper()):
                        head_at = i
                        break
                cur.append(l)
            i += 1
        if cur: groups.append(cur)
        out = []
        for g in groups[:maxn]:
            t = tidy(strip_tok(" ".join(g)))
            if t: out.append(t)
        return out, head_at

    d = {"date": msg_date, "url": browser_url}

    # ---- copertina: titolo + sottotitolo ----
    d["title"] = tidy(strip_tok(lines[0])) if lines else ""
    d["subtitle"] = tidy(strip_tok(lines[1])) if len(lines) > 1 else ""

    # ---- Market Snapshot: coppie nome → valore+variazione ----
    d["snapshot"] = []
    if iSnap >= 0:
        name = None
        for l in lines[iSnap + 1: next_mark(iSnap)]:
            if not l or only_tok(l): continue
            if l.startswith("Market data as of"): break
            m = re.match(r"^(.*?)([+-][\d.,]+%?)$", l)
            if m and name:
                d["snapshot"].append({"name": name, "value": m.group(1), "chg": m.group(2)})
                name = None
            elif not m:
                name = tidy(strip_tok(l))

    # ---- Five things (testo INTEGRALE) + articolo principale ----
    d["five"], d["essay"] = [], None
    if i5 >= 0:
        end5 = next_mark(i5)
        d["five"], head_at = bullets(i5 + 1, end5, maxn=5, detect_heading=True)
        if head_at is not None:
            d["essay"] = {"heading": tidy(strip_tok(lines[head_at])),
                          "paras": paras(head_at + 1, end5)}

    # ---- On the move ----
    d["move"] = []
    if iMove >= 0:
        d["move"], _ = bullets(iMove + 1, next_mark(iMove), maxn=6)

    # ---- Word from … (citazione del giorno) ----
    d["quote"] = None
    if iWord >= 0:
        block = paras(iWord + 1, next_mark(iWord))
        q = {"heading": tidy(strip_tok(lines[iWord])), "quote": "", "who": "", "text": ""}
        rest = []
        for p in block:
            if not q["quote"] and (p.startswith("“") or p.startswith('"')):
                q["quote"] = p
            elif not q["who"] and q["quote"] and len(p) < 70:
                q["who"] = p
            elif q["who"] and len(p) < 70 and not q["text"]:
                q["who"] += " · " + p          # ruolo/qualifica
            else:
                rest.append(p)
        q["text"] = " ".join(rest)
        if q["quote"]: d["quote"] = q

    # ---- One number to start your day ----
    d["number"] = None
    if iNum >= 0:
        ps = paras(iNum + 1, next_mark(iNum))
        if ps: d["number"] = {"heading": "One number to start your day", "paras": ps}

    # ---- What we're reading (solo titoli) ----
    d["reading"] = []
    if iRead >= 0:
        for l in lines[iRead + 1: iEnd]:
            t = tidy(strip_tok(l))
            if t and len(t) > 25 and not t.lower().startswith(("please", "enjoying", "we're improving", "we’re improving")):
                d["reading"].append(t)

    return d


def parse_eml_bytes(raw):
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    return parse_msg(msg)


def parse_msg(msg):
    subj = str(msg.get("Subject", ""))
    d = email.utils.parsedate_to_datetime(msg.get("Date"))
    date = d.strftime("%Y-%m-%d")
    text = None
    for part in msg.walk():
        if part.get_content_type() == "text/plain":
            text = part.get_content()
            break
    if not text:
        return None
    # link "Read in browser" = URL canonico della newsletter
    m = URLTOK.search(text)
    browser_url = clean_url(m.group(1)) if m else "https://www.bloomberg.com"
    dig = parse_newsletter(text, date, browser_url)
    dig["subject"] = subj
    return dig


# ----------------------------------------------------------------------
# Traduzione italiana (offline con argostranslate, opzionale)
# ----------------------------------------------------------------------

_AR = None
def _translator():
    """Carica argostranslate una sola volta; False se non installato."""
    global _AR
    if _AR is None:
        try:
            import argostranslate.translate as t
            _AR = t
        except Exception:
            _AR = False
    return _AR


# correzioni al machine translation per i termini finanziari ricorrenti
GLOSSARY = [
    (re.compile(r"curv[ae] di resa", re.I), "curva dei rendimenti"),
    (re.compile(r"\bres[ae] dei Treasury\b", re.I), "rendimenti dei Treasury"),
    (re.compile(r"\bla resa\b", re.I), "il rendimento"),
    (re.compile(r"\bmagazzino\b", re.I), "titolo"),          # "stock" tradotto male
    (re.compile(r"\bazioni di borsa\b", re.I), "azioni"),
]


def _tr(s):
    t = _translator()
    if not t or not s:
        return s
    try:
        out = t.translate(s, "en", "it")
    except Exception:
        return s
    for rx, rep in GLOSSARY:
        out = rx.sub(rep, out)
    return out


def translate_digest(d):
    """Aggiunge d['tr'] con i campi testuali in italiano (il sito li usa
    quando la lingua selezionata è IT; in EN resta l'originale)."""
    if not _translator():
        print("  (traduzione IT non disponibile: pip3 install argostranslate)")
        return False
    tr = {
        "title": _tr(d.get("title")),
        "subtitle": _tr(d.get("subtitle")),
        "five": [_tr(x) for x in d.get("five") or []],
        "move": [_tr(x) for x in d.get("move") or []],
        "reading": [_tr(x) for x in d.get("reading") or []],
    }
    if d.get("essay"):
        tr["essay"] = {"heading": _tr(d["essay"].get("heading")),
                       "paras": [_tr(p) for p in d["essay"].get("paras") or []]}
    if d.get("quote"):
        q = d["quote"]
        tr["quote"] = {"heading": _tr(q.get("heading")), "quote": _tr(q.get("quote")),
                       "who": q.get("who"), "text": _tr(q.get("text"))}
    if d.get("number"):
        tr["number"] = {"heading": "Il numero del giorno",
                        "paras": [_tr(p) for p in d["number"].get("paras") or []]}
    d["tr"] = tr
    return True


# ----------------------------------------------------------------------
# Sorgenti: file .eml oppure IMAP Gmail
# ----------------------------------------------------------------------

def from_eml(path):
    msg = email.message_from_binary_file(open(path, "rb"), policy=email.policy.default)
    dig = parse_msg(msg)
    return [dig] if dig else []


def from_imap(days):
    user = os.environ.get("GMAIL_USER", "tinazzi.t@gmail.com")
    pwd = os.environ.get("GMAIL_APP_PASSWORD", "")
    if not pwd or pwd == "CAMBIAMI":
        print("GMAIL_APP_PASSWORD non impostata in secrets.env: salto l'import IMAP.")
        print("  1) crea la password su https://myaccount.google.com/apppasswords")
        print("  2) esegui:  bash build/setup_gmail.sh   (la incolli lì e fa tutto lui)")
        return None
    since = (datetime.date.today() - datetime.timedelta(days=days)).strftime("%d-%b-%Y")
    M = imaplib.IMAP4_SSL("imap.gmail.com")
    try:
        M.login(user, pwd.replace(" ", ""))
        M.select("INBOX", readonly=True)
        typ, data = M.search(None, f'(FROM "{BLOOMBERG_FROM}" SINCE "{since}")')
        ids = data[0].split() if typ == "OK" and data and data[0] else []
        digests = []
        for i in ids[-days:]:
            typ, msgdata = M.fetch(i, "(RFC822)")
            if typ != "OK" or not msgdata or not msgdata[0]:
                continue
            dig = parse_eml_bytes(msgdata[0][1])
            if dig and SUBJECT_MATCH.lower() in dig["subject"].lower():
                digests.append(dig)
        return digests
    finally:
        try: M.logout()
        except Exception: pass


# ----------------------------------------------------------------------
# Scrittura in companies.json + companies-data.js
# ----------------------------------------------------------------------

def save(digests):
    # accumula UN DIGEST COMPLETO per giorno: nuovo in testa, >KEEP_DAYS escono;
    # re-importare lo stesso giorno sostituisce (idempotente)
    data = json.load(open(OUT, encoding="utf-8"))
    news = data.get("news") or {}
    existing = news.get(MARKET_KEY, [])
    new_dates = {d["date"] for d in digests}
    cutoff = (datetime.date.today() - datetime.timedelta(days=KEEP_DAYS)).isoformat()
    # tiene solo i digest nel nuovo formato (hanno "subject"), non re-importati e recenti
    kept = [n for n in existing if isinstance(n, dict) and n.get("subject")
            and n.get("date", "") not in new_dates and n.get("date", "") >= cutoff]
    merged = sorted(digests + kept, key=lambda n: n.get("date", ""), reverse=True)[:KEEP_DAYS + 5]
    news[MARKET_KEY] = merged
    data["news"] = news
    json.dump(data, open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("/* Generato da build/build.py — dati reali incorporati (per file://). Non modificare a mano. */\n")
        f.write("window.TQ_DATA = ")
        json.dump(data, f, ensure_ascii=False)
        f.write(";\n")
    print(f"✅ Sezione News: {len(merged)} recap completi in archivio (max {KEEP_DAYS} giorni).")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--eml", type=str, default="", help="importa un file .eml locale")
    ap.add_argument("--imap", action="store_true", help="scarica le mail recenti da Gmail")
    ap.add_argument("--days", type=int, default=7, help="finestra di ricerca IMAP (recupera anche i giorni saltati)")
    ap.add_argument("--retranslate", action="store_true",
                    help="(ri)traduce in italiano i recap già in archivio")
    args = ap.parse_args()

    if args.retranslate:
        data = json.load(open(OUT, encoding="utf-8"))
        digs = [d for d in (data.get("news") or {}).get(MARKET_KEY, []) if isinstance(d, dict) and d.get("subject")]
        for d in digs:
            print(f"  traduco {d['date']}…")
            if not translate_digest(d):
                return
        save(digs)
        return

    if args.eml:
        digests = from_eml(args.eml)
    elif args.imap:
        digests = from_imap(args.days)
        if digests is None:
            return                      # password mancante: uscita pulita
    else:
        ap.print_help()
        return

    if not digests:
        print("Nessuna newsletter trovata.")
        return
    for d in digests:
        secs = sum([bool(d.get("snapshot")), bool(d.get("five")), bool(d.get("essay")),
                    bool(d.get("move")), bool(d.get("quote")), bool(d.get("number")),
                    bool(d.get("reading"))])
        print(f"  · {d['date']}  {d['subject']}  ({secs}/7 sezioni)")
        translate_digest(d)             # italiano per il sito (se argos è installato)
    save(digests)


if __name__ == "__main__":
    main()
