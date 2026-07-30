# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Private investors and prospective clients researching a specific listed company before
deciding whether to buy it. They arrive with a name in mind or a shortlist, and they are
deciding with their own money. Success is that they trust the verdict enough to come back
for the next name.

Recruiters in finance are a secondary, self-selecting audience: the same depth that
convinces an investor is what convinces them. No part of the product is built for them
specifically.

## Product Purpose

Aequm reproduces a full fundamental-analysis and equity-valuation process — the one taught
for equity research — and runs it end to end on 191 listed companies, recomputed every
morning from public filings and public rates, with no manual entry anywhere in the chain.

Each company resolves to one rating on a 0–10 scale, one average target price, and the
implied upside.

## Positioning

**A complete process, not a screener.** Eleven linked analyses, each feeding the next:
restated statements set the shared language, a business profile and a financial profile are
scored and crossed into a rating matrix, liquidity and market quality adjust it in notches,
and three independent valuations — historical multiples, peer regression, discounted cash
flow — close it. A table of multiples is a lookup; this is the chain an equity research team
would actually walk.

Two consequences a neighbouring product could not truthfully copy without rebuilding the
same chain: the model can say *which* method it trusted for a given company and why it
dropped the others, and it can be audited formula by formula against the source workbook.

## Operating Context

The visitor opens the site, finds a company by name or by filtering on rating and upside,
reads the verdict first, then descends into whichever of the eleven sections they doubt.
They can override the model's judgement on any qualitative driver and on the relevance of
each valuation method, and the rating recomputes live.

They may leave with a two-page written research note as a PDF.

Data refreshes on its own each morning at 08:30 via a scheduled job; the site is static and
holds no session or account.

## Capabilities and Constraints

- 191 companies, mostly US large caps plus European blue chips, in their listing currency.
- Eleven analysis sections per company, plus a macro view (FRED) and a public track record.
- The analyst can override business-profile scores, qualitative answers, and per-method
  relevance; overrides persist in the browser only.
- **The calculations, the results, and the valuation method are frozen.** The user has
  stated this explicitly: design work changes presentation only. `js/engine.js`, the build
  pipeline, and the numbers they produce are out of scope for any visual task.
- Static site: no build step, no framework, no package manager. Plain HTML, CSS and
  vanilla JS, editable by opening a file.
- No external network requests at runtime — no remote fonts, no CDN, no analytics. The site
  must keep working opened from `file://` and offline.
- Not investment advice, and never presented as such.

## Brand Commitments

- Name **Aequm** (from *aequus*, balanced) and its mark: an "A" whose doubled crossbar forms
  an equals sign.
- Copy is in English throughout the interface.
- Voice: plain, declarative, and willing to state limits. The product's credibility comes
  from admitting what it cannot do, so hedging and marketing superlatives are off-voice.

## Evidence on Hand

- Real computed output for all 191 companies (`data/companies.json`, regenerated daily).
- A Method page listing sources, refresh cadence, declared approximations, and known
  limitations — including the cases where the model refuses to publish a target price
  (currently 17 of 191).
- A public track record that records the model's own verdict daily and measures it against
  what happened, with no backfilled history. It began on 29 July 2026 and is therefore
  still empty of conclusions; the horizons unlock as they close.
- The source workbook the formulas were verified against: `Analysis_Financial_Figures.xlsx`
  (outside the repo, user-supplied, a blank template — formulas confirmed, results not).
- **Absent, and not to be fabricated:** users, testimonials, assets under management,
  performance claims, press, pricing, and any measured accuracy figure until the track
  record produces one.

## Product Principles

1. **Show the chain, not just the answer.** The verdict is the entry point; every figure
   behind it stays one click away and legible.
2. **Declare the limits.** Approximations, excluded methods, and unreliable valuations are
   surfaced, not hidden. Refusing to publish a number is a feature.
3. **The numbers are the product; presentation serves them.** Design earns its place by
   making the chain readable, never by decorating it or by changing what it says.
4. **Nothing is entered by hand.** Every figure is derived from public sources by declared
   formulas, and anything that cannot be is named as an approximation.
5. **Judgement stays available.** The model decides by default and explains itself, but the
   reader can overrule it on any driver.

## Accessibility & Inclusion

Text must meet WCAG AA contrast (4.5:1 body, 3:1 large). Dense numeric tables are core
content, so they must stay readable at reduced widths and keyboard-navigable. Motion is
decorative throughout and must respect `prefers-reduced-motion`.
