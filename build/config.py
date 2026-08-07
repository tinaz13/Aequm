"""Configurazione del build: universi USA/Europa e parametri."""

# Large cap USA (disponibili anche col piano FMP gratuito), ordinate per
# rilevanza e diversificate per settore (buona classifica iniziale).
US_TICKERS = [
    # Technology
    "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "AVGO", "ORCL", "CRM",
    "ADBE", "AMD", "CSCO", "QCOM", "TXN", "INTC", "IBM",
    # Consumer
    "TSLA", "HD", "NKE", "MCD", "SBUX", "KO", "PEP", "PG", "COST", "WMT", "DIS",
    # Health care
    "UNH", "JNJ", "LLY", "ABBV", "MRK", "PFE", "TMO",
    # Financials
    "JPM", "BAC", "V", "MA", "GS", "AXP",
    # Energy / Industrials
    "XOM", "CVX", "CAT", "BA", "GE", "HON",
    # Communication
    "NFLX", "T", "VZ", "CMCSA", "TMUS",
    # --- Ulteriori large/mid cap (per ampliare l'universo giorno per giorno) ---
    # Technology & Semiconductors
    "MU", "AMAT", "LRCX", "ADI", "NOW", "INTU", "PANW", "SNPS", "CDNS", "KLAC",
    "MRVL", "FTNT", "ANET", "DELL", "HPQ", "PLTR", "UBER", "ABNB", "SHOP", "XYZ",
    # Consumer & Retail
    "LOW", "TGT", "BKNG", "CMG", "MDLZ", "CL", "KHC", "MO", "PM", "EL", "F", "GM",
    # Health care
    "ABT", "DHR", "BMY", "AMGN", "GILD", "CVS", "MDT", "ISRG", "VRTX", "REGN",
    # Financials
    "WFC", "MS", "C", "BLK", "SCHW", "SPGI", "PYPL", "COF", "BX",
    # Energy / Industrials / Materials
    "COP", "SLB", "EOG", "PSX", "MPC", "LMT", "RTX", "UPS", "DE", "UNP", "LIN", "NEE",
    # Real estate / retail: erano finite in companies.json senza stare in questa
    # lista, quindi i loro bilanci non venivano più aggiornati da nessuno —
    # build.py itera SOLO su questi elenchi. Ora la run segnala gli "orfani".
    "SPG", "GME",
]

# Principali società europee (FTSE MIB, CAC 40, DAX, IBEX, AEX, SMI…)
# Ticker nel formato Financial Modeling Prep (suffisso di borsa).
# NB: i bilanci europei richiedono un piano FMP a pagamento.

# Principali società europee (FTSE MIB, CAC 40, DAX, IBEX, AEX, SMI…)
# Ticker nel formato Financial Modeling Prog (suffisso di borsa).
# ----------------------------------------------------------------------
# Blue chip europee: le società più importanti del continente (Euro Stoxx 50
# più i grandi nomi svizzeri e britannici), non l'intero listino. È la lista
# usata di default con la fonte Yahoo (--source yahoo), scelta per avere le
# aziende che contano davvero invece di centinaia di small cap.
# ATTENZIONE ai ticker che cambiano: Block è passata da SQ a XYZ e Roche da
# ROG.SW a RO.SW. Yahoo non reindirizza, risponde 404 — e build.py, tenendo il
# dato vecchio quando un titolo fallisce, li lasciava congelati per sempre
# senza che nulla lo dicesse. Ora la run elenca le società non aggiornate.
# Simboli nel formato Yahoo: .MI Milano · .PA Parigi · .DE Francoforte
# .AS Amsterdam · .MC Madrid · .SW Zurigo · .L Londra · .CO Copenaghen
# ----------------------------------------------------------------------
EUROPE_BLUE_CHIPS = [
    # Italia
    "ENI.MI", "ENEL.MI", "ISP.MI", "UCG.MI", "RACE.MI", "STLAM.MI", "G.MI",
    "MONC.MI", "PRY.MI", "TRN.MI", "SRG.MI", "LDO.MI", "CPR.MI", "REC.MI",
    # Francia
    "MC.PA", "OR.PA", "TTE.PA", "SAN.PA", "AIR.PA", "SU.PA", "AI.PA",
    "BNP.PA", "RMS.PA", "EL.PA", "DG.PA", "CAP.PA", "KER.PA", "SGO.PA",
    # Germania
    "SAP.DE", "SIE.DE", "ALV.DE", "DTE.DE", "MBG.DE", "BMW.DE", "BAS.DE",
    "MUV2.DE", "IFX.DE", "ADS.DE", "DBK.DE", "RWE.DE", "VOW3.DE", "MRK.DE",
    # Paesi Bassi / Belgio
    "ASML.AS", "INGA.AS", "PHIA.AS", "AD.AS", "HEIA.AS", "WKL.AS", "ABI.BR",
    # Spagna / Portogallo
    "ITX.MC", "SAN.MC", "IBE.MC", "BBVA.MC", "TEF.MC", "AENA.MC",
    # Svizzera
    "NESN.SW", "RO.SW", "NOVN.SW", "UBSG.SW", "ZURN.SW", "ABBN.SW", "CFR.SW",
    # Regno Unito
    "AZN.L", "SHEL.L", "HSBA.L", "ULVR.L", "BP.L", "GSK.L", "RIO.L",
    "DGE.L", "BATS.L", "LSEG.L", "REL.L", "NG.L",
    # Nordici
    "NOVO-B.CO", "ATCO-A.ST", "VOLV-B.ST", "EQNR.OL", "NDA-FI.HE",
]

EUROPE_TICKERS = [
    # --- Italia (FTSE MIB) ---
    "RACE.MI", "ENEL.MI", "ENI.MI", "ISP.MI", "UCG.MI", "STLAM.MI", "G.MI",
    "STMMI.MI", "TIT.MI", "PST.MI", "SRG.MI", "TRN.MI", "MONC.MI", "PRY.MI",
    "CPR.MI", "BMED.MI", "REC.MI", "FBK.MI", "LDO.MI", "NEXI.MI", "AMP.MI",
    "BAMI.MI", "MB.MI", "UNI.MI", "IG.MI", "DIA.MI", "TEN.MI", "A2A.MI",
    "HER.MI", "INW.MI",
    # --- Francia (CAC 40) ---
    "MC.PA", "OR.PA", "RMS.PA", "TTE.PA", "SAN.PA", "AIR.PA", "SU.PA",
    "AI.PA", "EL.PA", "BNP.PA", "DG.PA", "CS.PA", "SAF.PA", "BN.PA",
    "KER.PA", "STLAP.PA", "CAP.PA", "LR.PA", "ACA.PA", "ENGI.PA", "VIE.PA",
    "GLE.PA", "ORA.PA", "RI.PA", "HO.PA", "ML.PA", "PUB.PA", "DSY.PA",
    # --- Germania (DAX) ---
    "SAP.DE", "SIE.DE", "ALV.DE", "DTE.DE", "AIR.DE", "MRK.DE", "MBG.DE",
    "BMW.DE", "VOW3.DE", "BAS.DE", "BAYN.DE", "IFX.DE", "ADS.DE", "DPW.DE",
    "MUV2.DE", "DB1.DE", "EOAN.DE", "RWE.DE", "HEN3.DE", "VNA.DE", "DBK.DE",
    "BEI.DE", "CON.DE", "SHL.DE", "DHL.DE", "MTX.DE", "ZAL.DE",
    # --- Spagna (IBEX 35) ---
    "SAN.MC", "IBE.MC", "ITX.MC", "BBVA.MC", "TEF.MC", "REP.MC", "AMS.MC",
    "FER.MC", "AENA.MC", "CLNX.MC", "ELE.MC", "NTGY.MC", "CABK.MC",
    # --- Paesi Bassi / Belgio ---
    "ASML.AS", "PRX.AS", "ADYEN.AS", "HEIA.AS", "PHIA.AS", "INGA.AS",
    "AD.AS", "WKL.AS", "ABI.BR", "KBC.BR",
    # --- Svizzera ---
    "NESN.SW", "RO.SW", "NOVN.SW", "UHR.SW", "ZURN.SW", "ABBN.SW",
    "SIKA.SW", "LONN.SW", "GIVN.SW",
    # --- Regno Unito (LSE, suffisso .L) ---
    "SHEL.L", "AZN.L", "HSBA.L", "ULVR.L", "BP.L", "RIO.L", "GSK.L",
    "DGE.L", "BATS.L", "GLEN.L", "REL.L", "NG.L", "LSEG.L", "VOD.L",
]

# Numero di peer di settore da associare a ciascuna società (per la regressione)
PEERS_PER_COMPANY = 6
