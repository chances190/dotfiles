import { readFileSync } from "node:fs"
import { dirname, isAbsolute, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { Plugin } from "@opencode/plugin"
import { ShellCommandAnalyzer } from "@themoltnet/shell-command-analyzer"
import type { Captured, Effect, ShellAnalysis } from "./types.ts"
import { isSensitivePath } from "./classify.ts"
import { analyzeShell } from "./analyze.ts"
import { decide, type PolicyRule } from "./policy.ts"
import { appendAudit } from "./judge/audit.ts"
import { loadConfig } from "./judge/config.ts"
import { buildEvidence } from "./judge/evidence.ts"
import { runJudge } from "./judge/judge.ts"
import type { JudgeOutcome } from "./judge/types.ts"

const CONFIG_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const DEFAULT_AUDIT = process.env.HOME
  ? resolve(process.env.HOME, ".local/share/opencode/permission-judge-audit.jsonl")
  : resolve("/tmp", "opencode-permission-judge-audit.jsonl")

const loadAgentRules = async (ctx: any, agentID: string): Promise<readonly PolicyRule[]> => {
  if (!agentID) return []
  try {
    const result = await ctx.agent?.get?.({ agentID })
    const agent = result?.data ?? result
    return Array.isArray(agent?.permissions) ? agent.permissions : []
  } catch (error) {
    console.error(`[permission-policy] agent lookup failed for ${agentID}`, error)
    return []
  }
}

const attachMetadata = (
  event: any,
  agent: string,
  analysis: ShellAnalysis,
  recommendedEffect: Effect,
) => {
  const payload = {
    agent,
    parseState: analysis.parseState,
    facts: analysis.facts,
    reasons: analysis.reasons,
    hasOutputRedirection: analysis.hasOutputRedirection,
    envDanger: analysis.envDanger,
    sensitivePath: analysis.sensitive,
    inRepo: analysis.facts.some((fact) => fact.inRepo),
    recommendedEffect,
  }
  try {
    if (event.metadata && typeof event.metadata === "object") {
      event.metadata.permissionPolicy = payload
    } else {
      event.metadata = { permissionPolicy: payload }
    }
  } catch {}
}

const attachJudgeMetadata = (event: any, value: Record<string, unknown>) => {
  try {
    if (event.metadata && typeof event.metadata === "object") event.metadata.permissionJudge = value
    else event.metadata = { permissionJudge: value }
  } catch (error) {
    console.error("[permission-judge] failed to attach metadata", error)
  }
}

const askReason = (outcome: JudgeOutcome): string => {
  const last = outcome.attempts.at(-1)
  if (!last) return "Reviewer unavailable; manual approval required."
  if (last.verdict) {
    if (last.verdict.decision === "escalate") return last.verdict.reason
    return `Reviewer was only ${Math.round(last.verdict.confidence * 100)}% confident: ${last.verdict.reason}`
  }
  return `Reviewer unavailable: ${last.error ?? "no decision"}`
}

const reviewAsk = async (ctx: any, event: any): Promise<void> => {
  const started = Date.now()
  let loaded: ReturnType<typeof loadConfig>
  try {
    loaded = loadConfig(CONFIG_DIR, ctx.options)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[permission-judge] config error", message)
    const reason = `Permission judge configuration error: ${message}`
    attachJudgeMetadata(event, {
      decision: "ask",
      reason,
      generatedAt: new Date().toISOString(),
    })
    await appendAudit(DEFAULT_AUDIT, {
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - started,
      sessionID: event.sessionID,
      agent: event.agent,
      action: event.action,
      resources: Array.isArray(event.resources) ? event.resources : undefined,
      outcome: { reason, attempts: [] },
      outcomeEffect: "ask",
    })
    return
  }

  const { config } = loaded
  let policy: string
  try {
    policy = readFileSync(config.policy, "utf8")
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[permission-judge] policy read error", message)
    const outcome: JudgeOutcome = { reason: `cannot read judge policy: ${message}`, attempts: [] }
    attachJudgeMetadata(event, {
      decision: "ask",
      reason: outcome.reason,
      generatedAt: new Date().toISOString(),
    })
    await appendAudit(config.audit, {
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - started,
      sessionID: event.sessionID,
      agent: event.agent,
      action: event.action,
      resources: Array.isArray(event.resources) ? event.resources : undefined,
      permissionPolicy: event.metadata?.permissionPolicy,
      outcome,
      outcomeEffect: "ask",
    })
    return
  }

  let outcome: JudgeOutcome
  try {
    const evidence = await buildEvidence(ctx, event, config)
    outcome = await runJudge(ctx, config, policy, evidence)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[permission-judge] review failed", error)
    outcome = { reason: `review failed: ${message}`, attempts: [] }
  }

  const effect = outcome.effect ?? "ask"
  if (effect === "allow") {
    event.effect = "allow"
    event.message = undefined
  } else if (effect === "deny") {
    event.effect = "deny"
    event.message = `Blocked by permission judge: ${outcome.reason}`
  } else {
    const reason = askReason(outcome)
    const last = outcome.attempts.at(-1)
    attachJudgeMetadata(event, {
      decision: "ask",
      reason,
      ...(last?.name ? { stage: last.name } : {}),
      ...(last?.model ? { model: last.model } : {}),
      ...(last?.verdict ? { confidence: last.verdict.confidence } : {}),
      generatedAt: new Date().toISOString(),
    })
    event.message = reason
  }

  await appendAudit(config.audit, {
    timestamp: new Date().toISOString(),
    durationMs: Date.now() - started,
    sessionID: event.sessionID,
    agent: event.agent,
    action: event.action,
    resources: Array.isArray(event.resources) ? event.resources : undefined,
    permissionPolicy: event.metadata?.permissionPolicy,
    outcome,
    outcomeEffect: effect,
  })
}

export default Plugin.define({
  id: "permission-policy",
  async setup(ctx) {
    const captured = new Map<string, Captured>()
    const analyzer = await ShellCommandAnalyzer.create().catch((error) => {
      console.error("[permission-policy] shell analyzer initialization failed", error)
      return null
    })

    await ctx.tool.hook("execute.before", (event: any) => {
      if (!event?.id) return
      captured.set(event.id, {
        tool: typeof event.tool === "string" ? event.tool : "",
        command: (event.tool === "shell" || event.tool === "bash") && typeof event.input?.command === "string" ? event.input.command : undefined,
        workdir: typeof event.input?.workdir === "string" ? event.input.workdir : undefined,
      })
    })

    await ctx.tool.hook("execute.after", (event: any) => {
      if (event?.id) captured.delete(event.id)
    })

    await ctx.permission.hook("evaluate", async (event: any) => {
      if (event.effect === "deny") return
      if (!["shell", "external_directory"].includes(event.action)) return

      const agentID = typeof event.agent === "string" ? event.agent : ""
      if (!agentID) return

      const capturedEntry = event.source?.type === "tool" ? captured.get(event.source.id) : undefined

      let baseDir = ctx.location?.directory ?? process.cwd()
      try {
        const session: any = await ctx.session?.get?.({ sessionID: event.sessionID })
        const dir = session?.location?.directory ?? session?.data?.location?.directory
        if (typeof dir === "string" && dir) baseDir = dir
      } catch (error) {
        console.error("[permission-policy] session lookup failed", error)
      }

      const workdir = capturedEntry?.workdir
      const cwd = workdir ? (isAbsolute(workdir) ? workdir : resolve(baseDir, workdir)) : baseDir
      const raw = capturedEntry?.command
      const resources: string[] = Array.isArray(event.resources)
        ? event.resources.filter((value: unknown): value is string => typeof value === "string" && value.trim().length > 0)
        : []
      const rules = await loadAgentRules(ctx, agentID)

      if (event.action === "external_directory") {
        const tool = capturedEntry?.tool ?? ""
        const readOnlyTool = ["read", "grep", "glob", "list"].includes(tool)
        let analysis: ShellAnalysis | undefined
        let readOnlyCommand = false
        if (tool === "shell" || tool === "bash" || (!tool && raw)) {
          const source = raw ?? resources.join(" ")
          analysis = analyzeShell(source, cwd, analyzer)
          readOnlyCommand =
            analysis.parseState === "parsed"
            && analysis.facts.length > 0
            && analysis.facts.every((fact) => fact.action === "read")
            && decide(analysis, rules).effect === "allow"
        }
        const sensitive = Boolean(analysis?.sensitive)
          || resources.some((resource) => isSensitivePath(resource))
          || (typeof raw === "string" && isSensitivePath(raw))
        if (readOnlyTool || readOnlyCommand) {
          if (!sensitive) {
            if (analysis) attachMetadata(event, agentID, analysis, "allow")
            event.effect = "allow"
            event.message = undefined
            return
          }
          event.effect = "ask"
        } else if (sensitive && event.effect === "allow") {
          event.effect = "ask"
        }
        if (event.effect === "ask") await reviewAsk(ctx, event)
        return
      }

      const shellSource = raw ?? resources.join(" ")
      const analysis = analyzeShell(shellSource, cwd, analyzer)
      const decision = decide(analysis, rules)

      attachMetadata(event, agentID, analysis, decision.effect)
      event.effect = decision.effect
      if (decision.effect === "allow") {
        event.message = undefined
        return
      }
      if (decision.effect === "deny") {
        event.message = `Blocked shell command for @${agentID}: ${decision.reason}.`
        return
      }
      event.message = `Review requested for @${agentID}: ${decision.reason}.`
      await reviewAsk(ctx, event)
    })
  },
})
