const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[redacted]"],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{10,}\b/g, "[redacted]"],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g, "[redacted]"],
  [/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, "[redacted]"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[redacted]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[redacted]"],
  [/\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"']+)/gi, "$1[redacted]"],
  [/((?:password|passwd|token|secret|api[_-]?key|authorization)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s"']+)/gi, "$1[redacted]"],
  [/(--?(?:password|passwd|token|secret|api[_-]?key|auth)\s+)(?:"[^"]*"|'[^']*'|[^\s"']+)/gi, "$1[redacted]"],
  [/([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+(?::[^/\s@]*)?@/gi, "$1[redacted]@"],
]

export const redactString = (value: string): string => {
  let text = value
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    text = text.replace(pattern, replacement)
  }
  return text.length > 4000 ? `${text.slice(0, 4000)}...[truncated]` : text
}

export const sanitize = (value: unknown, depth = 0): unknown => {
  if (depth > 8) return "[truncated]"
  if (typeof value === "string") return redactString(value)
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value
  if (Array.isArray(value)) return value.slice(0, 64).map((item) => sanitize(item, depth + 1))
  if (typeof value === "object") {
    const output: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 64)) {
      output[key] = sanitize(item, depth + 1)
    }
    return output
  }
  return undefined
}
