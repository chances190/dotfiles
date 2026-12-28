export type Effect = "allow" | "ask" | "deny"

export type ActionKind = "read" | "validate" | "pkg" | "workspace" | "gitsafe" | "unknown" | "forbidden"

export type Confidence = "exact" | "partial" | "opaque"

export type CommandFact = {
  executable: string
  argv: (string | null)[]
  action: ActionKind
  confidence: Confidence
  cwd: string
  inRepo: boolean
  risk: string
  capabilities: string[]
  reasons: string[]
}

export type ShellAnalysis = {
  parseState: "parsed" | "too-complex" | "parse-error"
  facts: CommandFact[]
  reasons: string[]
  hasOutputRedirection: boolean
  envDanger: boolean
  sensitive: boolean
}

export type Captured = {
  tool: string
  command?: string
  workdir?: string
}
