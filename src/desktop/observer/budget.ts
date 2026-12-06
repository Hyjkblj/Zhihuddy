// 设计借鉴自 screenpipe — AI that knows everything you have seen, said, or heard
// https://screenpipe.com
//
// The budget-first rule comes from screenpipe (crates/screenpipe-a11y/src/budget.rs):
// a provider request is checked against the budget BEFORE it is issued, never after.
// UIA providers can hang for seconds, so a post-hoc truncation still pays the cost.

export interface BudgetOptions {
  maxNodes: number
  deadlineMs: number
  maxDepth: number
}

export interface BudgetState {
  /** Nodes visited so far in this walk. */
  nodes: number
  /** Epoch milliseconds when the walk started. */
  startedAt: number
}

export type BudgetVerdict =
  | { ok: true }
  | { ok: false; reason: "nodes" | "deadline" | "depth" }

/**
 * Decides whether one more node may be visited. Order matters: the cheapest
 * signals are reported first, so a walk that is already over budget never
 * reports the more expensive reason.
 */
export function canVisit(
  state: BudgetState,
  depth: number,
  options: BudgetOptions,
  now: number,
): BudgetVerdict {
  if (state.nodes >= options.maxNodes) return { ok: false, reason: "nodes" }
  if (now - state.startedAt >= options.deadlineMs) return { ok: false, reason: "deadline" }
  if (depth >= options.maxDepth) return { ok: false, reason: "depth" }
  return { ok: true }
}

export const DEFAULT_BUDGET: Readonly<BudgetOptions> = Object.freeze({
  maxNodes: 500,
  deadlineMs: 1_500,
  maxDepth: 12,
})
