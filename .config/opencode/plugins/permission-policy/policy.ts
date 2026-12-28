import type { ActionKind, Effect, ShellAnalysis } from "./types.ts"

export const POLICY_ACTION = "shell_policy"

export const REASONS: Record<ActionKind, string> = {
  read: "read-only inspection",
  validate: "build, test, or format command",
  pkg: "installs or updates project dependencies",
  workspace: "creates or modifies workspace files",
  gitsafe: "deletes or moves workspace files",
  unknown: "requires classifier review",
  forbidden: "was blocked as a destructive root-level system command",
}

export type PolicyRule = {
  action?: unknown
  resource?: unknown
  effect?: unknown
}

const RANK: Record<Effect, number> = { allow: 0, ask: 1, deny: 2 }

const isEffect = (value: unknown): value is Effect => value === "allow" || value === "ask" || value === "deny"

const effectFor = (rules: readonly PolicyRule[], action: ActionKind, inRepo: boolean): Effect => {
  if (action === "forbidden") return "deny"
  const resources = action === "gitsafe"
    ? inRepo
      ? new Set(["gitsafe", "gitsafe_in_repo"])
      : new Set(["gitsafe"])
    : new Set([action])
  let effect: Effect | undefined
  for (const rule of rules) {
    if (!rule || rule.action !== POLICY_ACTION) continue
    if (typeof rule.resource !== "string") continue
    if (rule.resource !== "*" && !resources.has(rule.resource)) continue
    if (!isEffect(rule.effect)) continue
    effect = rule.effect
  }
  return effect ?? "deny"
}

export type Decision = {
  effect: Effect
  reason: string
  reasons: string[]
  actions: ActionKind[]
}

export const decide = (analysis: ShellAnalysis, rules: readonly PolicyRule[]): Decision => {
  const actions = analysis.facts.map((fact) => fact.action)
  const reasons = [...analysis.reasons]
  let effect: Effect = "allow"
  let reason = "read-only inspection"

  const raise = (candidate: Effect, nextReason: string) => {
    if (RANK[candidate] > RANK[effect]) {
      effect = candidate
      reason = nextReason
    }
  }

  if (analysis.parseState !== "parsed") {
    raise(effectFor(rules, "unknown", false), analysis.reasons[0] ?? `analysis ${analysis.parseState}`)
  } else if (analysis.facts.length === 0) {
    raise(effectFor(rules, "unknown", false), "analysis produced no executable facts")
  } else {
    for (const fact of analysis.facts) {
      raise(effectFor(rules, fact.action, fact.inRepo), fact.reasons[0] ?? REASONS[fact.action])
    }
  }

  if (analysis.hasOutputRedirection) {
    raise(effectFor(rules, "unknown", false), "output redirection requires review")
  }
  if (analysis.envDanger) {
    raise(effectFor(rules, "unknown", false), analysis.reasons.find((entry) => entry.startsWith("dangerous environment")) ?? "dangerous environment override")
  }
  if (analysis.sensitive && effect === "allow") {
    effect = "ask"
    reason = "accesses a sensitive credential or secret path"
  }

  return { effect, reason, reasons, actions }
}
