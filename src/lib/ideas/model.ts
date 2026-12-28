/**
 * Trade Ideas: the model and its rules, with no I/O. See GLOSSARY.md ("Ideas").
 *
 * A Trade Idea is buy-to-open, or sell-to-close-or-reduce an existing Position.
 * It never opens a short (ADR 0002: Defined Risk only).
 */

export const IDEA_SCHEMA_VERSION = 1;

export type IdeaSide = "buy" | "sell";

/** What is stored. Expired is never stored: it follows from the act-by date. */
export type StoredIdeaState = "draft" | "ready" | "ordered" | "dropped";
export type IdeaState = StoredIdeaState | "expired";

export type IdeaInstrumentType = "Stock" | "ETF";

export type IdeaInstrument = {
  conid: number;
  symbol: string;
  name: string;
  /** The primary listing exchange, e.g. "NASDAQ" or "AEB". */
  exchange: string;
  currency: string;
  type: IdeaInstrumentType;
};

/** Research Checklist steps, in display order. Fundamentals come later. */
export type EvidenceStep = "results" | "market" | "technicals" | "analysts" | "news";

/** One fact, with where it came from and how current it is. */
export type EvidenceItem = { step: EvidenceStep; label: string; value: string; source: string; asOf: string; /** The article, for a headline that has one. */ url?: string };

/** The Evidence one Research Checklist run gathered, frozen at `gatheredAt`. */
export type EvidenceVersion = {
  gatheredAt: string;
  items: EvidenceItem[];
  /** The numbers other parts of the app reuse, such as the Stop Level's distance in ATRs. */
  facts: {
    last: number | null;
    atr: number | null;
    /** YYYY-MM-DD of the next earnings release, if known. */
    nextEarnings: string | null;
    /** Where that date came from. It starts with the provider's name, so a provider's dates can be found and deleted (ADR 0004). */
    nextEarningsSource?: string;
    /** True for a provider's date, which the company may not have announced yet. */
    nextEarningsExpected?: boolean;
  };
};

export type TradeIdea = {
  schemaVersion: number;
  id: string;
  createdAt: string;
  updatedAt: string;
  instrument: IdeaInstrument;
  side: IdeaSide;
  /** The user's own reason, in their own words. */
  reason: string;
  /** Limit price, in the Instrument's currency. */
  entryLimit: number | null;
  /** Whole shares. */
  quantity: number | null;
  /** Buy only. */
  stopLevel: number | null;
  /** Buy only. */
  targetLevel: number | null;
  /** YYYY-MM-DD. After this day an open idea is Expired. */
  actBy: string | null;
  state: StoredIdeaState;
  /** Oldest first. */
  evidence: EvidenceVersion[];
  /** Every state change, oldest first. */
  history: { at: string; state: StoredIdeaState }[];
};

/** The editable part of a Trade Idea, as the form sends it. */
export type IdeaDraft = Pick<
  TradeIdea,
  "instrument" | "side" | "reason" | "entryLimit" | "quantity" | "stopLevel" | "targetLevel" | "actBy"
>;

/** What the rules need to know about the Account at check time. */
export type IdeaContext = {
  /** Shares of this Instrument held now, or null when the Account can't be read. */
  heldQuantity: number | null;
};

export function newIdea(draft: IdeaDraft, id: string, now: Date): TradeIdea {
  const at = now.toISOString();
  return {
    schemaVersion: IDEA_SCHEMA_VERSION,
    id,
    createdAt: at,
    updatedAt: at,
    ...normalise(draft),
    state: "draft",
    evidence: [],
    history: [{ at, state: "draft" }],
  };
}

/** Sell ideas carry no exit levels; text is trimmed. */
function normalise(draft: IdeaDraft): IdeaDraft {
  const sell = draft.side === "sell";
  return {
    ...draft,
    reason: draft.reason.trim(),
    stopLevel: sell ? null : draft.stopLevel,
    targetLevel: sell ? null : draft.targetLevel,
    actBy: draft.actBy || null,
  };
}

/** The state to show: an open idea whose act-by date has passed is Expired. */
export function effectiveState(idea: TradeIdea, today: string): IdeaState {
  const open = idea.state === "draft" || idea.state === "ready";
  return open && idea.actBy !== null && idea.actBy < today ? "expired" : idea.state;
}

/** Everything that stops an idea from being Ready. Empty means it may be marked Ready. */
export function readinessProblems(idea: IdeaDraft, context: IdeaContext): string[] {
  const problems: string[] = [];
  const { entryLimit: entry, quantity: qty, stopLevel: stop, targetLevel: target } = idea;

  if (idea.reason.trim() === "") problems.push("Write your reason for this idea.");
  if (entry === null || !(entry > 0)) problems.push("Set an entry limit price above 0.");
  if (qty === null || !Number.isInteger(qty) || qty <= 0) problems.push("Set a quantity of at least 1 whole share.");

  if (idea.side === "buy") {
    if (stop === null || !(stop > 0)) problems.push("Set a Stop Level: it is required for a buy.");
    else if (entry !== null && stop >= entry) problems.push("The Stop Level must be below the entry limit price.");
    if (target !== null && entry !== null && target <= entry) problems.push("The Target Level must be above the entry limit price.");
  } else {
    if (context.heldQuantity === null) problems.push("The Account can't be read, so the Position can't be checked.");
    else if (context.heldQuantity <= 0) problems.push(`There is no Position in ${idea.instrument.symbol} to sell. Opening a short is not allowed.`);
    else if (qty !== null && qty > context.heldQuantity)
      problems.push(`You hold ${context.heldQuantity} shares; a sell can't be larger than the Position.`);
  }
  return problems;
}

export class IdeaRuleError extends Error {}

/** Applies an edit. A Ready idea that no longer passes the rules drops back to Draft. */
export function editIdea(idea: TradeIdea, draft: IdeaDraft, context: IdeaContext, now: Date): TradeIdea {
  if (idea.state === "ordered" || idea.state === "dropped") throw new IdeaRuleError(`A ${idea.state} Trade Idea can't be edited.`);
  if (draft.instrument.conid !== idea.instrument.conid) throw new IdeaRuleError("The Instrument of a Trade Idea can't be changed.");
  const edited = { ...idea, ...normalise(draft), updatedAt: now.toISOString() };
  if (edited.state === "ready" && readinessProblems(edited, context).length > 0) return withState(edited, "draft", now);
  return edited;
}

/** Freezes a new Evidence version onto an open idea. Earlier versions are kept. */
export function addEvidence(idea: TradeIdea, version: EvidenceVersion, now: Date): TradeIdea {
  if (idea.state !== "draft" && idea.state !== "ready") throw new IdeaRuleError(`A ${idea.state} Trade Idea's Evidence can't be refreshed.`);
  return { ...idea, evidence: [...idea.evidence, version], updatedAt: now.toISOString() };
}

/** The most recent Evidence version, if any. */
export const latestEvidence = (idea: TradeIdea): EvidenceVersion | null => idea.evidence[idea.evidence.length - 1] ?? null;

export type IdeaTransition = "ready" | "draft" | "dropped" | "reopen";

/** State changes the user can make. "ordered" comes only from placing an order (markOrdered). */
export function transition(idea: TradeIdea, to: IdeaTransition, context: IdeaContext, now: Date): TradeIdea {
  const from = idea.state;
  switch (to) {
    case "ready": {
      if (from !== "draft") throw new IdeaRuleError(`Only a Draft can be marked Ready (this one is ${from}).`);
      const problems = readinessProblems(idea, context);
      if (problems.length > 0) throw new IdeaRuleError(problems.join(" "));
      return withState(idea, "ready", now);
    }
    case "draft":
      if (from !== "ready") throw new IdeaRuleError(`Only a Ready idea can go back to Draft (this one is ${from}).`);
      return withState(idea, "draft", now);
    case "dropped":
      if (from !== "draft" && from !== "ready") throw new IdeaRuleError(`A ${from} Trade Idea can't be dropped.`);
      return withState(idea, "dropped", now);
    case "reopen":
      if (from !== "dropped") throw new IdeaRuleError("Only a Dropped idea can be reopened.");
      return withState(idea, "draft", now);
  }
}

/** Marks an open idea Ordered, once an order placed from it reached IBKR. */
export function markOrdered(idea: TradeIdea, now: Date): TradeIdea {
  if (idea.state !== "draft" && idea.state !== "ready") throw new IdeaRuleError(`A ${idea.state} Trade Idea can't become Ordered.`);
  return withState(idea, "ordered", now);
}

function withState(idea: TradeIdea, state: StoredIdeaState, now: Date): TradeIdea {
  const at = now.toISOString();
  return { ...idea, state, updatedAt: at, history: [...idea.history, { at, state }] };
}

// --- Sizing: arithmetic on the user's own inputs ---

/** Whole shares an amount buys at the entry limit price. */
export function quantityForAmount(amount: number, entryLimit: number): number {
  if (!(amount > 0) || !(entryLimit > 0)) return 0;
  return Math.floor(amount / entryLimit + 1e-9);
}

/**
 * Whole shares whose Planned Risk stays within `risk` (in the Base Currency).
 * `toBase` converts one unit of the Instrument's currency into the Base Currency.
 */
export function quantityForRisk(risk: number, entryLimit: number, stopLevel: number, toBase: number): number {
  const perShare = (entryLimit - stopLevel) * toBase;
  if (!(risk > 0) || !(perShare > 0)) return 0;
  return Math.floor(risk / perShare + 1e-9);
}

/** What a buy idea loses between its entry limit price and its Stop Level, in the Base Currency. */
export function plannedRisk(idea: Pick<IdeaDraft, "side" | "quantity" | "entryLimit" | "stopLevel">, toBase: number): number | null {
  const { side, quantity, entryLimit, stopLevel } = idea;
  if (side !== "buy" || quantity === null || entryLimit === null || stopLevel === null) return null;
  return quantity * (entryLimit - stopLevel) * toBase;
}

/** Quantity × entry limit price, in the Base Currency. */
export function ideaValue(idea: Pick<IdeaDraft, "quantity" | "entryLimit">, toBase: number): number | null {
  if (idea.quantity === null || idea.entryLimit === null) return null;
  return idea.quantity * idea.entryLimit * toBase;
}
