export type Effect = "allow" | "ask" | "deny"
export type VerdictDecision = "allow" | "deny" | "escalate"

export type StageConfig = {
  name: string
  model: string
  variant?: string
  timeoutMs: number
  allowConfidence: number
  denyConfidence: number
}

export type JudgeConfig = {
  policy: string
  audit?: string
  maxUserMessages: number
  maxMessageChars: number
  maxMetadataChars: number
  stages: StageConfig[]
}

export type Verdict = {
  decision: VerdictDecision
  confidence: number
  reason: string
}

export type StageAttempt = {
  name: string
  model: string
  variant?: string
  durationMs: number
  verdict?: Verdict
  error?: string
}

export type JudgeOutcome = {
  effect?: Exclude<Effect, "ask">
  reason: string
  resolvedBy?: string
  attempts: StageAttempt[]
}
