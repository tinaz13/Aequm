"""
Test della trasformazione con un payload FMP simulato (nessuna rete).
Verifica che transform() produca un oggetto conforme allo schema del
modello e con tutti i campi numerici coerenti.

Uso:  python3 build/test_transform.py
"""
import json
import math
from transform import transform


def mock_fmp():
    yrs = [2022, 2023, 2024]
    def inc(y, rev, oi, da, ni, ie, rnd):
        return {"calendarYear": str(y), "date": f"{y}-12-31", "revenue": rev,
                "operatingIncome": oi, "ebitda": oi + da, "depreciationAndAmortization": da,
                "netIncome": ni, "interestExpense": ie, "incomeBeforeTax": oi - ie,
                "incomeTaxExpense": (oi - ie) * 0.22, "researchAndDevelopmentExpenses": rnd,
                "weightedAverageShsOutDil": 1_000_000_000}
    def bal(y, cash, sti, sd, ld, eq):
        return {"calendarYear": str(y), "date": f"{y}-12-31", "cashAndCashEquivalents": cash,
                "shortTermInvestments": sti, "shortTermDebt": sd, "longTermDebt": ld,
                "totalStockholdersEquity": eq, "minorityInterest": 0}
    def cf(y, ocf, dwc, capex, div, bb):
        return {"calendarYear": str(y), "date": f"{y}-12-31", "operatingCashFlow": ocf,
                "changeInWorkingCapital": dwc, "capitalExpenditure": capex,
                "dividendsPaid": div, "commonStockRepurchased": bb,
                "freeCashFlow": ocf + capex, "depreciationAndAmortization": 0}
    def ev(y, price, shares, enterprise):
        return {"calendarYear": str(y), "date": f"{y}-12-31", "stockPrice": price,
                "numberOfShares": shares, "enterpriseValue": enterprise,
                "marketCapitalization": price * shares}
    def est(y, rev, eb, ei, ni):
        return {"calendarYear": str(y), "date": f"{y}-12-31", "estimatedRevenueAvg": rev,
                "estimatedEbitdaAvg": eb, "estimatedEbitAvg": ei, "estimatedNetIncomeAvg": ni}
    B = 1_000_000_000
    return {
        "income": [
            inc(2024, 100 * B, 28 * B, 6 * B, 20 * B, 1 * B, 8 * B),
            inc(2023, 92 * B, 25 * B, 5.5 * B, 18 * B, 1 * B, 7 * B),
            inc(2022, 85 * B, 22 * B, 5 * B, 16 * B, 0.9 * B, 6 * B),
        ],
        "balance": [
            bal(2024, 30 * B, 10 * B, 5 * B, 25 * B, 60 * B),
            bal(2023, 26 * B, 9 * B, 5 * B, 26 * B, 52 * B),
            bal(2022, 22 * B, 8 * B, 5 * B, 27 * B, 46 * B),
        ],
        "cashflow": [
            cf(2024, 26 * B, -1 * B, -9 * B, -5 * B, -3 * B),
            cf(2023, 23 * B, -0.8 * B, -8 * B, -4.5 * B, -2 * B),
            cf(2022, 21 * B, -1.2 * B, -7 * B, -4 * B, -2 * B),
        ],
        "ev": [
            ev(2024, 150, 1_000_000_000, 145 * B),
            ev(2023, 120, 1_010_000_000, 118 * B),
            ev(2022, 95, 1_020_000_000, 96 * B),
        ],
        "estimates": [
            est(2025, 110 * B, 32 * B, 26 * B, 23 * B),
            est(2026, 120 * B, 35 * B, 28 * B, 25 * B),
            est(2027, 130 * B, 38 * B, 30 * B, 27 * B),
        ],
        "profile": [{"companyName": "Mock Corp", "exchangeShortName": "NASDAQ",
                     "sector": "Technology", "industry": "Software", "country": "US",
                     "currency": "USD", "beta": 1.15}],
        "quote": [{"price": 150.0, "sharesOutstanding": 1_000_000_000,
                   "name": "Mock Corp", "exchange": "NASDAQ"}],
    }


def check(company):
    assert company is not None, "transform ha restituito None"
    errs = []
    # lunghezza 6 per ogni serie fin
    for k, v in company["fin"].items():
        if v is None:
            continue
        if len(v) != 6:
            errs.append(f"fin.{k} len={len(v)} (atteso 6)")
        for x in v:
            if not isinstance(x, (int, float)) or math.isnan(x) or math.isinf(x):
                errs.append(f"fin.{k} valore non valido: {x}")
                break
    # campi obbligatori
    for key in ["business", "qualitative", "mult5", "mult3", "wacc", "dcf",
                "priceHist", "sharesHist", "years", "estYears", "price", "shares"]:
        if key not in company:
            errs.append(f"manca il campo {key}")
    if len(company.get("qualitative", [])) != 12:
        errs.append("qualitative deve avere 12 elementi")
    if len(company.get("business", {})) != 10:
        errs.append("business deve avere 10 criteri")
    if len(company.get("dcf", {}).get("growth", [])) != 7:
        errs.append("dcf.growth deve avere 7 elementi")
    return errs


if __name__ == "__main__":
    c = transform("MOCK", mock_fmp())
    errs = check(c)
    print(json.dumps(c, indent=2, ensure_ascii=False))
    print("\n" + "=" * 50)
    if errs:
        print("❌ ERRORI:")
        for e in errs:
            print("  -", e)
        raise SystemExit(1)
    print("✅ Schema valido. Anni:", c["years"], "→ stime:", c["estYears"])
    print("   Prezzo:", c["price"], c["currency"], "· PFN ultimo:",
          round(c["fin"]["stDebt"][2] + c["fin"]["ltDebt"][2] - c["fin"]["cash"][2] - c["fin"]["stInv"][2], 1), "mln")
    print("   Business:", c["business"])
    print("   Qualitative:", c["qualitative"])
    print("   WACC input:", c["wacc"])
    print("   DCF:", c["dcf"])
    print("   Multipli:", c["mult5"])
