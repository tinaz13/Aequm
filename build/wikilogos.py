#!/usr/bin/env python3
"""
Aequm — Loghi ufficiali da Wikidata / Wikimedia Commons
-------------------------------------------------------
I loghi del CDN di Financial Modeling Prep sono pensati per fondo CHIARO:
molti hanno lo sfondo bianco "cotto" nell'immagine e alcuni sono di pessima
qualità (Analog Devices è un rettangolo bianco con la sagoma ritagliata).
Wikidata indica per ogni azienda il logo ufficiale (proprietà P154) e
Wikimedia Commons lo serve in SVG, quindi con sfondo TRASPARENTE e a
qualsiasi risoluzione: è la fonte giusta per un sito su fondo nero.

Scelta della variante — Wikidata ne elenca spesso diverse (loghi storici,
versione bianca, wordmark). Si usano i qualificatori delle dichiarazioni:
  · si scartano quelle con una DATA DI FINE (P582): sono loghi superati
    (Microsoft ne ha quattro, dal 1980 in poi);
  · si preferisce il rango "preferred", che su Wikidata indica il valore
    corrente;
  · a parità, si preferisce una variante BIANCA se esiste, perché è
    garantita visibile sul nero.

Nessuna chiave API. Per correttezza si dichiara uno User-Agent, come
richiesto dalle API Wikimedia.
"""

import json
import os
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

CTX = ssl._create_unverified_context()
UA = "Aequm/1.0 (personal fundamental-analysis tool; tinazzi.t@gmail.com)"
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE_PATH = os.path.join(HERE, "wikilogos_cache.json")

# Sigle societarie da togliere prima della ricerca: allungano il nome senza
# aiutare (Wikidata indicizza la denominazione d'uso, "Eni" non "Eni S.p.A.").
# Vanno tolte PRIMA di normalizzare la punteggiatura, altrimenti "S.p.A."
# diventa "S p A" e non viene più riconosciuta.
SUFFISSI = re.compile(
    r"(?:^|[\s,])(?:"
    r"s\.?\s?p\.?\s?a\.?|s\.?a\.?s?|n\.?v\.?|a\.?g\.?|a/s|s\.?e\.?|p\.?l\.?c\.?|"
    r"inc\.?|incorporated|corp\.?|corporation|co\.?|company|ltd\.?|limited|"
    r"holdings?|group|oyj|abp|ab|asa|se|ag|nv|sa|spa|plc|adr|"
    r"société\s+européenne|société\s+anonyme|en\s+commandite\s+par\s+actions|"
    r"aktiengesellschaft|the"
    r")(?=$|[\s,./])",
    re.I)


def _pulisci(nome):
    n = nome.split(",")[0]                     # via la parte legale dopo la virgola
    prima = None
    while prima != n:                          # più sigle in coda: "Eni S.p.A."
        prima = n
        n = SUFFISSI.sub(" ", n).strip(" .,-/&")
    n = re.sub(r"[/&]+", " ", n)               # "SA/NV" lascerebbe una barra orfana
    n = re.sub(r"\s+", " ", n).strip(" .,-")
    return n


def _varianti(nome):
    """Tentativi di ricerca, dal più specifico al più generico."""
    pulito = _pulisci(nome)
    v = [pulito, nome]
    parole = pulito.split()
    if len(parole) > 2:
        v.append(" ".join(parole[:2]))
    if len(parole) > 1:
        v.append(parole[0])
    fuori = []
    for x in v:                                # dedup mantenendo l'ordine
        if x and x not in fuori:
            fuori.append(x)
    return fuori


class Wiki:
    def __init__(self, pausa=0.2):
        self.pausa = pausa
        self.cache = {}
        if os.path.exists(CACHE_PATH):
            try:
                self.cache = json.load(open(CACHE_PATH))
            except Exception:
                self.cache = {}

    def salva_cache(self):
        try:
            json.dump(self.cache, open(CACHE_PATH, "w"), ensure_ascii=False, indent=0)
        except Exception:
            pass

    # ---------- richieste ----------
    def _get_json(self, url):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, context=CTX, timeout=60) as r:
            d = json.load(r)
        time.sleep(self.pausa)
        return d

    def _cerca(self, testo):
        u = ("https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json"
             "&language=en&uselang=en&type=item&limit=6&search=" + urllib.parse.quote(testo))
        return self._get_json(u).get("search", [])

    def _entita(self, qid):
        return self._get_json(f"https://www.wikidata.org/wiki/Special:EntityData/{qid}.json")

    # ---------- selezione del logo ----------
    @staticmethod
    def _candidati(claims):
        """Dichiarazioni P154 ordinate dalla più adatta alla meno adatta."""
        voci = []
        for c in claims.get("P154", []):
            snak = c.get("mainsnak", {})
            if snak.get("snaktype") != "value":
                continue
            f = snak.get("datavalue", {}).get("value")
            if not isinstance(f, str):
                continue
            q = c.get("qualifiers", {})
            fine = q.get("P582")                      # data di fine = logo superato
            inizio = ""
            if q.get("P580"):
                inizio = q["P580"][0].get("datavalue", {}).get("value", {}).get("time", "")
            voci.append({
                "file": f,
                "storico": bool(fine),
                "preferito": c.get("rank") == "preferred",
                "inizio": inizio,
                "bianco": bool(re.search(r"\b(white|blanc|negative|inverted)\b", f, re.I)),
            })
        attuali = [v for v in voci if not v["storico"]] or voci
        # preferito > variante bianca > inizio più recente
        attuali.sort(key=lambda v: (not v["preferito"], not v["bianco"], v["inizio"]), reverse=False)
        return attuali

    @staticmethod
    def _e_azienda(claims):
        """Filtro grossolano per non prendere un'omonimia (una persona, un film…)."""
        if claims.get("P414") or claims.get("P452") or claims.get("P2139"):
            return True                                # borsa, settore, fatturato
        tipi = {c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id")
                for c in claims.get("P31", []) if c.get("mainsnak", {}).get("datavalue")}
        # impresa, società per azioni, azienda pubblica, marchio, banca…
        return bool(tipi & {"Q4830453", "Q891723", "Q6881511", "Q167037", "Q43229",
                            "Q22687", "Q783794", "Q219577", "Q1589009", "Q18388277"})

    def trova(self, ticker, nome):
        """Ritorna (nome_file_commons, qid) oppure (None, None)."""
        chiave = ticker
        if chiave in self.cache:
            v = self.cache[chiave]
            return v.get("file"), v.get("qid")
        risultato = (None, None)
        try:
            for testo in _varianti(nome):
                if not testo:
                    continue
                for r in self._cerca(testo):
                    qid = r["id"]
                    ent = self._entita(qid)["entities"][qid]
                    claims = ent.get("claims", {})
                    if not claims.get("P154") or not self._e_azienda(claims):
                        continue
                    cand = self._candidati(claims)
                    if cand:
                        risultato = (cand[0]["file"], qid)
                        break
                if risultato[0]:
                    break
        except Exception:
            risultato = (None, None)
        self.cache[chiave] = {"file": risultato[0], "qid": risultato[1]}
        return risultato

    def scarica(self, nomefile, larghezza=512):
        """PNG (bytes) del file Commons, reso alla larghezza richiesta."""
        u = ("https://commons.wikimedia.org/wiki/Special:FilePath/"
             + urllib.parse.quote(nomefile.replace(" ", "_")) + "?width=%d" % larghezza)
        req = urllib.request.Request(u, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, context=CTX, timeout=90) as r:
                blob = r.read()
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError):
            return None
        time.sleep(self.pausa)
        return blob if blob.startswith(b"\x89PNG") else None
