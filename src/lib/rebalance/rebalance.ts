/**
 * Rebalancing to target weights. Pure: it proposes trades and never places them.
 * Validated with the rebalancing prototype (branch prototype/portfolio-layout-benchmark).
 */

export const GROUPS = ["ETF", "Stock"] as const;
export type Group = (typeof GROUPS)[number];

export type Holding = {
  id: number;
  symbol: string;
  group: Group;
  /** Price per share in the Base Currency. */
  price: number;
  shares: number;
};

export type Rules = {
  wholeShares: boolean;
  allowSells: boolean;
  /** Smallest order worth placing, in the Base Currency. */
  minOrder: number;
  /** Buy only each group's main holding, or spread over its holdings by size. */
  spread: "main" | "proportional";
  /** Chosen main holding per group (by id); defaults to the group's largest holding. */
  main: Partial<Record<Group, number>>;
};

export type Targets = Record<Group | "Cash", number>; // percent

export type RebalanceInput = { cash: number; holdings: Holding[]; targets: Targets; rules: Rules };

export type Order = { id: number; symbol: string; group: Group; side: "buy" | "sell"; shares: number; value: number };
export type Skipped = Order & { reason: string };
export type Plan = { error: string | null; orders: Order[]; skipped: Skipped[]; notes: string[] };

/** Gaps smaller than this are rounding noise, not something to trade on. */
const NOISE = 1;

const value = (h: Holding) => h.price * h.shares;
const groupValue = (i: RebalanceInput, g: Group) => i.holdings.filter((h) => h.group === g).reduce((t, h) => t + value(h), 0);
export const total = (i: RebalanceInput) => i.cash + i.holdings.reduce((t, h) => t + value(h), 0);

export function weights(i: RebalanceInput): Record<Group | "Cash", number> {
  const t = total(i) || 1;
  return { ETF: groupValue(i, "ETF") / t, Stock: groupValue(i, "Stock") / t, Cash: i.cash / t };
}

export function mainHolding(i: RebalanceInput, g: Group): Holding | undefined {
  const members = i.holdings.filter((h) => h.group === g);
  return members.find((h) => h.id === i.rules.main[g]) ?? [...members].sort((a, b) => value(b) - value(a))[0];
}

/** Turns a euro amount for one group into share orders for its holdings. */
function toOrders(i: RebalanceInput, g: Group, amount: number, side: Order["side"]): (Order & { wanted: number })[] {
  const members = i.holdings.filter((h) => h.group === g);
  const size = members.reduce((t, h) => t + value(h), 0);
  const split =
    i.rules.spread === "main"
      ? [{ h: mainHolding(i, g)!, share: 1 }]
      : members.map((h) => ({ h, share: size ? value(h) / size : 1 / members.length }));

  return split.map(({ h, share }) => {
    const wanted = amount * share;
    let shares = wanted / h.price;
    shares = i.rules.wholeShares ? Math.floor(shares + 1e-9) : Math.round(shares * 10_000) / 10_000;
    if (side === "sell") shares = Math.min(shares, h.shares);
    return { id: h.id, symbol: h.symbol, group: g, side, shares, value: shares * h.price, wanted };
  });
}

export function plan(i: RebalanceInput): Plan {
  const sum = i.targets.ETF + i.targets.Stock + i.targets.Cash;
  if (Math.abs(sum - 100) > 0.001) {
    return { error: `Targets add up to ${Math.round(sum * 10) / 10}%, not 100%.`, orders: [], skipped: [], notes: [] };
  }

  const t = total(i);
  const notes: string[] = [];
  const gaps = {} as Record<Group, number>;
  for (const g of GROUPS) {
    const gap = (i.targets[g] / 100) * t - groupValue(i, g);
    const hasHoldings = i.holdings.some((h) => h.group === g);
    if (!hasHoldings && gap > NOISE) notes.push(`There are no ${g} holdings to buy, so its target can't be reached here.`);
    gaps[g] = Math.abs(gap) < NOISE || (!hasHoldings && gap > 0) ? 0 : gap;
  }

  const sells: (Order & { wanted: number })[] = [];
  if (i.rules.allowSells) {
    for (const g of GROUPS) if (gaps[g] < 0) sells.push(...toOrders(i, g, -gaps[g], "sell"));
  } else if (GROUPS.some((g) => gaps[g] < 0)) {
    notes.push("Selling is off, so overweight groups stay overweight.");
  }

  // Money for buying: cash plus sale proceeds, minus the cash target.
  const proceeds = sells.reduce((s, o) => s + o.value, 0);
  const budget = Math.max(0, i.cash + proceeds - (i.targets.Cash / 100) * t);
  const wanted = GROUPS.filter((g) => gaps[g] > 0).reduce((s, g) => s + gaps[g], 0);
  const scale = wanted > budget ? budget / wanted : 1;
  if (scale < 1 && wanted > 0) {
    notes.push(`Not enough cash to reach every target: buys are scaled to ${Math.round(scale * 100)}% of what's needed.`);
  }

  const buys: (Order & { wanted: number })[] = [];
  for (const g of GROUPS) if (gaps[g] > 0) buys.push(...toOrders(i, g, gaps[g] * scale, "buy"));

  const skipped: Skipped[] = [];
  const keep = ({ wanted, ...o }: Order & { wanted: number }): Order | null => {
    if (o.shares <= 0) {
      if (wanted >= NOISE) skipped.push({ ...o, reason: `one share costs more than the €${wanted.toFixed(0)} available for it` });
      return null;
    }
    if (o.value < i.rules.minOrder) {
      skipped.push({ ...o, reason: `€${o.value.toFixed(0)} is below the €${i.rules.minOrder} minimum order` });
      return null;
    }
    return o;
  };
  const orders = [...sells, ...buys].map(keep).filter((o): o is Order => o !== null);
  return { error: null, orders, skipped, notes };
}

export function applyOrders(i: RebalanceInput, orders: Order[]): RebalanceInput {
  const holdings = i.holdings.map((h) => ({ ...h }));
  let cash = i.cash;
  for (const o of orders) {
    const h = holdings.find((x) => x.id === o.id)!;
    h.shares += o.side === "buy" ? o.shares : -o.shares;
    cash += o.side === "buy" ? -o.value : o.value;
  }
  return { ...i, holdings, cash };
}
