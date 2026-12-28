import { readFileSync } from "node:fs"
import { dirname, isAbsolute, resolve } from "node:path"
import { parse, printParseErrorCode, type ParseError } from "jsonc-parser"
import type { JudgeConfig, StageConfig } from "./types.ts"

const expandHome = (value: string): string => {
  if (value === "~") return process.env.HOME ?? value
  if (value.startsWith("~/")) {
    const home = process.env.HOME
    if (home) return home + value.slice(1)
  }
  return value
}

const resolvePath = (base: string, value: string): string => {
  const expanded = expandHome(value)
  return isAbsolute(expanded) ? expanded : resolve(base, expanded)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const numberField = (value: unknown, fallback: number, min: number, max: number, label: string): number => {
  if (value === undefined) return fallback
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}`)
  }
  return value
}

const parseStage = (value: unknown, index: number): StageConfig => {
  if (!isRecord(value)) throw new Error(`stages[${index}] must be an object`)
  const name = typeof value.name === "string" && value.name.trim()
    ? value.name.trim()
    : `stage-${index + 1}`
  const model = typeof value.model === "string" ? value.model.trim() : ""
  if (!model.includes("/") || model.startsWith("/") || model.endsWith("/")) {
    throw new Error(`stages[${index}].model must be "provider/model"`)
  }
  const variant = typeof value.variant === "string" && value.variant.trim()
    ? value.variant.trim()
    : undefined
  if (value.variant !== undefined && typeof value.variant !== "string") {
    throw new Error(`stages[${index}].variant must be a string`)
  }
  const accept = value.acceptConfidence === undefined
    ? undefined
    : numberField(value.acceptConfidence, 0.85, 0, 1, `stages[${index}].acceptConfidence`)
  return {
    name,
    model,
    ...(variant ? { variant } : {}),
    timeoutMs: numberField(value.timeoutMs, 15_000, 1_000, 120_000, `stages[${index}].timeoutMs`),
    allowConfidence: numberField(value.allowConfidence, accept ?? 0.9, 0, 1, `stages[${index}].allowConfidence`),
    denyConfidence: numberField(value.denyConfidence, accept ?? 0.8, 0, 1, `stages[${index}].denyConfidence`),
  }
}

export const configPathFrom = (configDir: string, options: unknown): string => {
  const fromOptions = isRecord(options) && typeof options.configPath === "string" ? options.configPath : undefined
  const fromEnv = process.env.OPENCODE_PERMISSION_JUDGE_CONFIG
  const configured = fromOptions ?? fromEnv ?? "permission-judge.jsonc"
  return resolvePath(configDir, configured)
}

export const loadConfig = (configDir: string, options: unknown): { config: JudgeConfig; configPath: string } => {
  const configPath = configPathFrom(configDir, options)
  const base = dirname(configPath)
  let text: string
  try {
    text = readFileSync(configPath, "utf8")
  } catch (error) {
    throw new Error(`cannot read ${configPath}: ${error instanceof Error ? error.message : String(error)}`)
  }

  const errors: ParseError[] = []
  const parsed = parse(text, errors, { allowTrailingComma: true, disallowComments: false })
  if (errors.length > 0) {
    const first = errors[0]!
    throw new Error(`${configPath}: ${printParseErrorCode(first.error)} at offset ${first.offset}`)
  }
  if (!isRecord(parsed)) throw new Error(`${configPath}: top-level value must be an object`)
  if (typeof parsed.policy !== "string" || parsed.policy.trim().length === 0) {
    throw new Error(`${configPath}: "policy" must be a non-empty path`)
  }
  if (!Array.isArray(parsed.stages) || parsed.stages.length === 0) {
    throw new Error(`${configPath}: "stages" must be a non-empty array`)
  }

  const audit = parsed.audit === false || parsed.audit === null
    ? undefined
    : typeof parsed.audit === "string" && parsed.audit.trim()
      ? resolvePath(base, parsed.audit)
      : resolvePath(base, "~/.local/share/opencode/permission-judge-audit.jsonl")

  return {
    configPath,
    config: {
      policy: resolvePath(base, parsed.policy),
      ...(audit ? { audit } : {}),
      maxUserMessages: numberField(parsed.maxUserMessages, 4, 0, 20, "maxUserMessages"),
      maxMessageChars: numberField(parsed.maxMessageChars, 3000, 200, 50_000, "maxMessageChars"),
      maxMetadataChars: numberField(parsed.maxMetadataChars, 12_000, 500, 100_000, "maxMetadataChars"),
      stages: parsed.stages.map(parseStage),
    },
  }
}
