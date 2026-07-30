# Design

<!-- impeccable:design-schema 1 -->

## World

**The nomogram.** A printed computation instrument: several engraved scales, a straightedge
laid across them, and the answer read off the last scale. It is the product's mechanism made
physical — eleven analyses converging on one rating — and it is why the world was chosen over
the dashboard the category always ships.

The rendition comes from the instrument's *cool* materials, not its paper ones: drafting
film, anodised plate, engraved stencil lettering, a red cursor hairline. Warm ivory stock
with a serif face is the default this world gets rendered as; it is out of bounds here.

## Colour

Restrained: a cool neutral ground with one accent. The visitor is at a desk deciding with
their own money, in ordinary indoor light — a light ground, not the near-black the site used
to wear.

| Token | Value | Role |
|---|---|---|
| `--paper` | `#e6e8e2` | the field: drafting film |
| `--plate` | `#f0f2ed` | raised plate — every panel |
| `--plate-2` | `#dcdfd8` | recessed wells, table headers |
| `--ink` | `#1f2327` | engraved ink |
| `--ink-2` | `#4a5158` | secondary text |
| `--ink-3` | `#5f676d` | scale labels — verified ≥4.5:1 on `--paper` |
| `--rule` / `--rule-strong` | graphite at 16% / 38% | hairlines, ticks |
| `--index` | `#b3352b` | **the one accent**: the cursor, and negative readings |
| `--plot` | `#2c5f4f` | the plotted curve: positive readings |
| `--caution` | `#8a5d16` | engraved amber, warnings only |

Two chromatic values exist. A third is a bug. Red is never decoration: it marks where the
reading falls, or that a reading is negative.

## Type

One family, the system stack. The world's own lettering is engraved stencil — a grotesque,
not a serif — so a display serif would be the flagged default, and adding a second family to
satisfy a single-font check would be a token bought to silence a detector.

Hierarchy comes from three devices, in this order: **tabular figures at scale**, weight, and
tracking. Scale labels are uppercase, `0.14em` tracked, `--ink-3`. All figures are
`tabular-nums`; a number that shifts as it updates has broken the instrument.

**The largest element on any screen is a reading, never a slogan.** This inverts the
category and is the single rule most likely to be eroded by a later edit.

## Components

- **Plate** replaces the card: `--plate` ground, one hairline rule, radius 12–14px, no
  shadow. Elevation is declared once, by the rule — never rule plus shadow.
- **Scale** is the signature primitive: a labelled axis with ticks, a domain, and an index
  mark showing where this company falls. Any quantity with a known range earns one — the
  0–10 rating, upside, each target price. A bare number where a range exists is a missed
  reading.
- **Reading line**: on the Summary, a hairline joins the three method scales to the average
  — the straightedge. A method excluded by the relevance test has its scale greyed and the
  line steps over it. This one device explains the whole method without prose.

## Motion

One authored moment: index marks settle into position with a damped, physical ease
(`cubic-bezier(.16,1,.3,1)`), the way a needle does. Nothing else moves on load. Everything
respects `prefers-reduced-motion`.

## Prohibitions

Each is checked against the world's own materials, not borrowed from a generic list.

- No gradient text, and no gradient as a surface. An engraved plate has no gradients.
- No coloured glow. Depth is a hairline or nothing.
- No eyebrow above a heading.
- No second accent colour.
- No decorative rounded-square icon tiles above headings.
- Ruled grids are permitted **only** where they are the instrument — scales, plots, tables.
  A grid as page texture is not.

## Out of scope

Presentation only. The calculations, the results, and the valuation method are frozen by the
product record: `js/engine.js`, the build pipeline, and every figure they produce are not
touched by design work. Chart series colours and number formatting are presentation and may
change; the numbers themselves may not.
