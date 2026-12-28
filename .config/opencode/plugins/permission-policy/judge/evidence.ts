import type { JudgeConfig } from "./types.ts"
import { redactString } from "./redact.ts"

const isRecord = (value: unknown): value is Record<string, any> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const unwrap = (value: any): any => value?.data ?? value

export const clip = (text: string, max: number): string => {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.7)
  const tail = Math.max(0, max - head - 24)
  return `${text.slice(0, head)}\n...[truncated]...\n${text.slice(-tail)}`
}

const boundedText = (value: string, max: number): string => clip(redactString(value), max)

const extractText = (message: any): string | undefined => {
  if (typeof message?.text === "string" && message.text.trim()) return message.text
  if (Array.isArray(message?.content)) {
    const text = message.content
      .filter((part: any) => part?.type === "text" && typeof part.text === "string")
      .map((part: any) => part.text)
      .join("\n")
    if (text.trim()) return text
  }
  return undefined
}

export const collectUserMessages = async (
  ctx: any,
  sessionID: string,
  maxMessages: number,
  maxChars: number,
): Promise<string[]> => {
  if (maxMessages <= 0) return []
  try {
    const response = unwrap(await ctx.session?.context?.({ sessionID }))
    const messages = Array.isArray(response) ? response : []
    const texts: string[] = []
    for (const message of messages) {
      if (message?.type !== "user") continue
      const text = extractText(message)
      if (text) texts.push(boundedText(text.trim(), maxChars))
    }
    return texts.slice(-maxMessages)
  } catch (error) {
    console.error("[permission-judge] session context lookup failed", error)
    return []
  }
}

const compactFacts = (value: unknown, limit = 16): unknown[] => {
  if (!Array.isArray(value)) return []
  return value.slice(0, limit).map((fact: any) => {
    if (!isRecord(fact)) return sanitizeValue(fact)
    return {
      executable: typeof fact.executable === "string" ? boundedText(fact.executable, 120) : sanitizeValue(fact.executable),
      argv: Array.isArray(fact.argv)
        ? fact.argv.slice(0, 24).map((arg: any) => typeof arg === "string" ? boundedText(arg, 300) : arg)
        : sanitizeValue(fact.argv),
      action: fact.action,
      confidence: fact.confidence,
      cwd: typeof fact.cwd === "string" ? boundedText(fact.cwd, 300) : fact.cwd,
      inRepo: fact.inRepo,
      risk: fact.risk,
      capabilities: Array.isArray(fact.capabilities) ? fact.capabilities.slice(0, 12) : undefined,
      reasons: Array.isArray(fact.reasons)
        ? fact.reasons.slice(0, 8).map((reason: any) => typeof reason === "string" ? boundedText(reason, 240) : reason)
        : fact.reasons,
    }
  })
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string") return boundedText(value, 1200)
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value
  return undefined
}

const policySummary = (value: Record<string, any>): Record<string, unknown> => ({
  agent: value.agent,
  parseState: value.parseState,
  hasOutputRedirection: value.hasOutputRedirection,
  envDanger: value.envDanger,
  sensitivePath: value.sensitivePath,
  inRepo: value.inRepo,
  recommendedEffect: value.recommendedEffect,
  reasons: Array.isArray(value.reasons)
    ? value.reasons.slice(0, 16).map((reason: any) => typeof reason === "string" ? boundedText(reason, 240) : reason)
    : value.reasons,
  facts: compactFacts(value.facts),
})

const boundMetadata = (event: any, maxChars: number): unknown => {
  const metadata = event?.metadata
  if (!isRecord(metadata) || Object.keys(metadata).length === 0) return undefined

  const compact: Record<string, unknown> = {}
  let policy: Record<string, unknown> | undefined
  for (const [key, value] of Object.entries(metadata)) {
    if (key === "permissionPolicy" && isRecord(value)) {
      policy = policySummary(value)
      compact[key] = policy
      continue
    }
    if (typeof value === "string") {
      compact[key] = boundedText(value, 1200)
      continue
    }
    if (typeof value === "number" || typeof value === "boolean" || value === null) {
      compact[key] = value
      continue
    }
    try {
      const serialized = JSON.stringify(value)
      compact[key] = serialized.length <= 2000 ? value : { truncated: boundedText(serialized, 2000) }
    } catch {
      compact[key] = { unavailable: true }
    }
  }

  if (JSON.stringify(compact).length <= maxChars) return compact

  if (policy && Array.isArray(policy.facts)) {
    let facts = policy.facts
    while (facts.length > 0 && JSON.stringify(compact).length > maxChars) {
      facts = facts.slice(0, Math.floor(facts.length / 2))
      policy.facts = facts
    }
    if (JSON.stringify(compact).length > maxChars) {
      policy.facts = []
      policy.reasons = []
      if (JSON.stringify(compact).length > maxChars) {
        return { permissionPolicy: policy, truncated: true }
      }
    }
    return compact
  }
  if (policy) return { permissionPolicy: policy, truncated: true }
  return { truncated: clip(JSON.stringify(compact), Math.min(maxChars, 2000)) }
}

export type Evidence = {
  pending: {
    action: string
    agent: string
    resources: string[]
    metadata?: unknown
  }
  userMessages: string[]
}

export const buildEvidence = async (ctx: any, event: any, config: JudgeConfig): Promise<Evidence> => {
  const resources = Array.isArray(event.resources)
    ? event.resources
      .filter((value: unknown): value is string => typeof value === "string" && value.length > 0)
      .slice(0, 16)
      .map((value) => boundedText(value, 4000))
    : []
  const metadata = boundMetadata(event, config.maxMetadataChars)
  return {
    pending: {
      action: typeof event.action === "string" ? event.action : "unknown",
      agent: typeof event.agent === "string" ? event.agent : "unknown",
      resources,
      ...(metadata !== undefined ? { metadata } : {}),
    },
    userMessages: await collectUserMessages(
      ctx,
      event.sessionID,
      config.maxUserMessages,
      config.maxMessageChars,
    ),
  }
}
