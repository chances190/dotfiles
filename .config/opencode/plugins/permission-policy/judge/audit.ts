import { appendFile, chmod, mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import { sanitize } from "./redact.ts"
import type { JudgeOutcome } from "./types.ts"

export type AuditRecord = {
  timestamp: string
  durationMs: number
  sessionID?: string
  agent?: string
  action?: string
  resources?: string[]
  permissionPolicy?: unknown
  outcome: JudgeOutcome
  outcomeEffect: "allow" | "deny" | "ask"
}

export const appendAudit = async (path: string | undefined, record: AuditRecord): Promise<void> => {
  if (!path) return
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    await chmod(path, 0o600).catch(() => {})
    const line = `${JSON.stringify(sanitize(record))}\n`
    await appendFile(path, line, { encoding: "utf8", mode: 0o600 })
  } catch (error) {
    console.error("[permission-judge] audit write failed", error)
  }
}
