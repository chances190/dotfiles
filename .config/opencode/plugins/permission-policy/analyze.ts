import { isAbsolute, resolve } from "node:path"
import { ShellCommandAnalyzer } from "@themoltnet/shell-command-analyzer"
import type { CommandFact, ShellAnalysis } from "./types.ts"
import { ENV_DANGER, classifyTool, hardForbiddenText, isSensitivePath, repoRoot } from "./classify.ts"

const resolveCdTarget = (cwd: string, argv: readonly (string | null)[]): string | undefined => {
  const args = argv.slice(1)
  let i = 0
  while (i < args.length) {
    const value = args[i]
    if (typeof value !== "string") return undefined
    if (value === "-L" || value === "-P") {
      i++
      continue
    }
    if (value === "--") {
      i++
      break
    }
    break
  }
  if (i >= args.length) {
    const home = process.env.HOME
    return home ? resolve(home) : undefined
  }
  const value = args[i]
  if (typeof value !== "string" || value.length === 0 || i + 1 !== args.length) return undefined
  if (value === "-" || value.startsWith("-")) return undefined
  if (value === "~" || value.startsWith("~/")) {
    const home = process.env.HOME
    if (!home) return undefined
    return value === "~" ? home : resolve(home, value.slice(2))
  }
  if (value.startsWith("~")) return undefined
  if (/[*?[\]{}`$\\]/.test(value)) return undefined
  return isAbsolute(value) ? resolve(value) : resolve(cwd, value)
}

export const analyzeShell = (
  raw: string,
  baseCwd: string,
  analyzer: ShellCommandAnalyzer | null,
): ShellAnalysis => {
  if (!analyzer) {
    return {
      parseState: "parse-error",
      facts: [],
      reasons: ["shell analyzer unavailable"],
      hasOutputRedirection: false,
      envDanger: false,
      sensitive: false,
    }
  }

  const result = analyzer.analyze(raw)
  if (!result.ok) {
    const hard = /^\s*eval\b/.test(raw) ? hardForbiddenText(raw) : undefined
    if (hard) {
      return {
        parseState: "parsed",
        facts: [{
          executable: "eval",
          argv: [raw],
          action: "forbidden",
          confidence: "exact",
          cwd: baseCwd,
          inRepo: Boolean(repoRoot(baseCwd)),
          risk: "unknown",
          capabilities: [],
          reasons: [hard],
        }],
        reasons: [hard],
        hasOutputRedirection: false,
        envDanger: false,
        sensitive: false,
      }
    }
    return {
      parseState: "too-complex",
      facts: [],
      reasons: [result.reason],
      hasOutputRedirection: false,
      envDanger: false,
      sensitive: false,
    }
  }
  if (/\((?:subshell|compound_statement|if_statement|for_statement|while_statement|until_statement|case_statement|function_definition)\b/.test(result.ast)) {
    return {
      parseState: "too-complex",
      facts: [],
      reasons: ["shell grouping or control flow cannot be tracked safely"],
      hasOutputRedirection: Boolean(result.hasOutputRedirection),
      envDanger: false,
      sensitive: false,
    }
  }

  const baseRoot = repoRoot(baseCwd)
  const facts: CommandFact[] = []
  const reasons: string[] = []
  let cwd = baseCwd
  let sensitive = false
  let envDanger = false

  const dangerousEnv = result.envAssignments?.filter((name) => ENV_DANGER.test(name)) ?? []
  if (dangerousEnv.length > 0) {
    envDanger = true
    reasons.push(`dangerous environment override: ${dangerousEnv.join(", ")}`)
  }

  const failCwd = (reason: string): ShellAnalysis => ({
    parseState: "too-complex",
    facts: [],
    reasons: [reason],
    hasOutputRedirection: Boolean(result.hasOutputRedirection),
    envDanger,
    sensitive,
  })

  for (const tool of result.tools) {
    const candidateRoot = repoRoot(cwd)
    const inRepo = baseRoot !== undefined ? candidateRoot === baseRoot : candidateRoot !== undefined
    const classification = classifyTool(tool, cwd, baseRoot ?? baseCwd)
    const fact: CommandFact = {
      executable: tool.name,
      argv: [...tool.argv],
      action: classification.action,
      confidence: classification.confidence,
      cwd,
      inRepo,
      risk: tool.risk,
      capabilities: [...tool.capabilities],
      reasons: classification.reasons,
    }
    facts.push(fact)
    if (classification.reasons.length > 0) reasons.push(...classification.reasons)

    for (const value of tool.argv) {
      if (typeof value === "string" && isSensitivePath(value)) sensitive = true
    }

    if (tool.name === "cd") {
      const next = resolveCdTarget(cwd, tool.argv)
      if (!next) return failCwd("cannot resolve cd target safely")
      cwd = next
    }
  }

  return {
    parseState: "parsed",
    facts,
    reasons,
    hasOutputRedirection: Boolean(result.hasOutputRedirection),
    envDanger,
    sensitive,
  }
}
