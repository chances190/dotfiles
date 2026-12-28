const SAFE_GIT_FLAGS = new Set([
  "--dry-run", "--verbose", "-v", "-q", "--quiet", "--porcelain", "--progress", "--no-progress",
  "--tags", "--all", "--branches", "--prune", "--prune-tags", "--no-tags", "--set-upstream", "-u",
  "--rebase", "--ff-only", "--no-ff", "--no-rebase", "--autostash", "--atomic", "--follow-tags",
  "--unshallow", "--depth", "--heads", "--refs", "--symref", "--exit-code", "-h", "-t",
  "--force-with-lease", "--force-if-includes", "--force", "-f", "--signed", "--no-signed",
  "--no-verify",
])

const SAFE_GIT_OPTION_VALUE = /^--(?:force-with-lease|depth|push-option)=[A-Za-z0-9_./{}~^-]+$/

// The sandbox only carries exact/prefix command patterns, which cannot validate
// git options. Resolve safe git network commands here so `coder` can push over
// SSH without letting `--receive-pack`/URL refspecs escape the sandbox.
export const isSafeGitNetwork = (command: string): boolean => {
  if (!command || /[;&|`$()<>\n\r"'\\]/.test(command)) return false
  const tokens = command.trim().split(/\s+/)
  if (tokens[0] !== "git" || !["push", "fetch", "pull", "ls-remote"].includes(tokens[1] ?? "")) return false
  let positional = 0
  for (const token of tokens.slice(2)) {
    if (token.startsWith("-")) {
      if (SAFE_GIT_FLAGS.has(token)) continue
      if (SAFE_GIT_OPTION_VALUE.test(token)) continue
      return false
    }
    if (!/^[A-Za-z0-9_./:@{}~+^-]+$/.test(token)) return false
    if (token.includes("://") || token.includes("@") || token.startsWith("/") || token.startsWith(".") || token.startsWith("~")) {
      return false
    }
    if (token.startsWith("+")) return false
    positional++
    if (token.includes(":")) {
      if (token.startsWith(":") || token.endsWith(":")) return false
      if (positional === 1) return false
    }
  }
  return true
}
