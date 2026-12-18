---
status: accepted
---

# What counts as Defined Risk for a Combo

ADR 0002 lets the app send only Defined Risk orders. For Combos of Options with one expiry, this is the rule. The Combo builder shows it in TypeScript (`src/lib/options/combo-preview.ts`), and the order engine must apply the same rule in Java as the real guard:

- Count each Leg's ratio. Bought calls cover sold calls one for one, at any strike; bought puts cover sold puts the same way. So verticals, iron condors and butterflies, ratios included, are Defined Risk.
- Sold calls left over need held shares of the Underlying: multiplier × quantity per contract (Covered Call). Shares fall short: refused.
- Sold puts left over need cash in the Combo's currency: the highest sold put strike × multiplier × quantity per contract (Cash-secured Put). Using the highest strike errs on the safe side. Not enough cash: refused.
- If the Account can't be read, nothing can be checked, so left-over short Legs are refused.
- All Legs share one expiry and one trading class. Calendars and diagonals are not supported yet: their outcome at expiry depends on the later Option's price.

Max Loss is the outcome at expiry, worked out at every strike and at an Underlying price of 0, plus the slope above the top strike. For a Covered Call it includes the covering shares at today's price, because the glossary's Max Loss is about the resulting position.

## In the order engine (2026-12-18)

The Java guard (ADR 0007, `OrderGuards`) applies this rule to every Option order: a single Option is a Combo of one Leg, so a sold call needs held shares and a sold put needs cash in its currency at its strike. It is stricter in three ways, all on the safe side: shares already covering short calls held, or in working sell orders, don't cover again; cash already securing short puts held, or working put sells, doesn't secure again; and the Legs must share one multiplier. Covering shares count at today's price from the Account's Position; if IBKR hasn't priced it yet, the order is refused rather than left without them.

## Considered Options

- Treating a short put as Defined Risk because its loss is finite: rejected. It needs cash to be safe, the same as the user's IBKR permissions would ask.
- Cash-securing only the Max Loss rather than the strike: rejected for now as less conservative. It could be revisited for put ratio spreads.
