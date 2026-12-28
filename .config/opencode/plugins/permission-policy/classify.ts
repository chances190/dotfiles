import { existsSync } from "node:fs"
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"
import type { ActionKind, Confidence } from "./types.ts"

export type ToolInvocation = {
  name: string
  argv: readonly (string | null)[]
  risk: string
  capabilities: readonly string[]
  raw: string
}

type FlagSpec = {
  short?: string
  shortValues?: string
  long?: string[]
  longValues?: string[]
  longOptional?: string[]
  raw?: boolean
  maxPos?: number
}

const spec = (
  short = "",
  shortValues = "",
  long: string[] = [],
  longValues: string[] = [],
  maxPos?: number,
  longOptional: string[] = [],
): FlagSpec => ({ short, shortValues, long, longValues, longOptional, maxPos })
const rawSpec = (maxPos?: number): FlagSpec => ({ raw: true, maxPos })

type ParsedArgs = { positional: string[]; values: string[] }

const parseArgsDetailed = (args: string[], flags: FlagSpec): ParsedArgs | null => {
  if (flags.raw) return flags.maxPos !== undefined && args.length > flags.maxPos ? null : { positional: args, values: [] }
  const positional: string[] = []
  const values: string[] = []
  let i = 0
  let literal = false
  while (i < args.length) {
    const arg = args[i]!
    if (literal) {
      positional.push(arg)
      i++
      continue
    }
    if (arg === "--") {
      literal = true
      i++
      continue
    }
    if (arg.startsWith("--") && arg.length > 2) {
      const eq = arg.indexOf("=")
      const name = eq >= 0 ? arg.slice(0, eq) : arg
      if (flags.longValues?.includes(name)) {
        if (eq < 0) {
          if (i + 1 >= args.length) return null
          values.push(args[i + 1]!)
          i += 2
        } else {
          values.push(arg.slice(eq + 1))
          i++
        }
        continue
      }
      if (flags.longOptional?.includes(name)) {
        if (eq >= 0) values.push(arg.slice(eq + 1))
        i++
        continue
      }
      if (flags.long?.includes(name)) {
        if (eq >= 0) return null
        i++
        continue
      }
      return null
    }
    if (/^-\d+$/.test(arg)) {
      i++
      continue
    }
    if (arg.startsWith("-") && arg.length > 1) {
      const chars = arg.slice(1)
      for (let j = 0; j < chars.length; j++) {
        const c = chars[j]!
        if (flags.shortValues?.includes(c)) {
          if (j + 1 === chars.length) {
            if (i + 1 >= args.length) return null
            values.push(args[i + 1]!)
            i++
          } else {
            values.push(chars.slice(j + 1))
          }
          break
        }
        if (!flags.short?.includes(c)) return null
      }
      i++
      continue
    }
    positional.push(arg)
    i++
  }
  if (flags.maxPos !== undefined && positional.length > flags.maxPos) return null
  return { positional, values }
}

const parseArgs = (args: string[], flags: FlagSpec): string[] | null =>
  parseArgsDetailed(args, flags)?.positional ?? null

export const SENSITIVE_PATH = /(?:^|[\s/"'=:@])(?:[^\s/"'=:@]*\.env(?:\.[^\s/"'=:@]*)?|\.ssh|\.gnupg|\.aws|\.azure|\.config\/gcloud|\.kube\/config|\.docker\/config\.json|\.git-credentials|\.netrc|\.npmrc|\.pypirc|auth\.json|hosts\.yml|service\.json|id_[a-z0-9]+|\.env)(?:$|[\s/"':@.]|\.)|(?:^|\/)proc\/[^/\s]+\/environ(?:$|[\s/"'])|(?:^|\/)etc\/(?:shadow|gshadow|sudoers)(?:$|[\s/"'])|\.(?:pem|key|p12|pfx)(?:$|[\s/"'])/i

const SENSITIVE_GLOB = /(?:^|[/\s"'=:@*?[{,\]])(?:\.ss|\.env|\.gnupg|\.aws|\.azure|\.kube|\.docker|\.git-credentials|\.netrc|\.npmrc|\.pypirc|auth\.json|hosts\.yml|service\.json|id_|\.pem|\.key|\.p12|\.pfx|\/etc\/(?:shadow|gshadow|sudoers)|\/proc\/[^/\s]+\/environ)/i

export const isSensitivePath = (value: string): boolean => {
  const text = value.toLowerCase()
  if (SENSITIVE_PATH.test(text)) return true
  if (!/[*?[\]{}]/.test(text)) return false
  if (SENSITIVE_PATH.test(text.replace(/[*?[\]{}]/g, ""))) return true
  return SENSITIVE_GLOB.test(text)
}

export const ENV_DANGER = /^(?:LD_.*|DYLD_.*|PATH|BASH_ENV|ENV|PYTHONPATH|NODE_OPTIONS|NODE_PATH|GIT_CONFIG|GIT_CONFIG_PARAMETERS|GIT_CONFIG_COUNT|GIT_CONFIG_KEY_\d+|GIT_CONFIG_VALUE_\d+|GIT_CONFIG_GLOBAL|GIT_CONFIG_SYSTEM|GIT_CONFIG_NOSYSTEM|GIT_EXEC_PATH|GIT_SSH_COMMAND|GIT_SSH_VARIANT|GIT_PAGER|GIT_EDITOR|GIT_SEQUENCE_EDITOR|GIT_EXTERNAL_DIFF|GIT_ASKPASS|SSH_ASKPASS|NPM_CONFIG_.*|PIP_INDEX_URL|PYTHONSTARTUP|PERL5OPT|RUBYOPT|JAVA_TOOL_OPTIONS|RUSTC_WRAPPER|PAGER|EDITOR|VISUAL|TMPDIR|HOME|IFS|PROMPT_COMMAND|SHELLOPTS|BASHOPTS|LESSOPEN|LESSCLOSE)$/

export const repoRoot = (cwd: string): string | undefined => {
  let dir = cwd
  for (let i = 0; i < 64; i++) {
    if (existsSync(join(dir, ".git"))) return dir
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return undefined
}

export const isInside = (root: string, target: string): boolean => {
  const normalizedRoot = root.endsWith("/") ? root.slice(0, -1) : root
  return target === normalizedRoot || target.startsWith(normalizedRoot + "/")
}

const READ_SPECS: Record<string, FlagSpec> = {
  ls: spec("1AaCdlFhrtRSG", "Iw", ["--all", "--almost-all", "--human-readable", "--long", "--reverse", "--directory", "--file-type", "--group-directories-first", "--full-time"], ["--ignore", "--width", "--block-size", "--sort", "--time-style", "--format", "--hide", "--quoting-style"], undefined, ["--color", "--classify"]),
  cat: spec("nbsAveETt", "", ["--number", "--number-nonblank", "--squeeze-blank", "--show-all", "--show-ends", "--show-tabs", "--show-nonprinting"]),
  head: spec("qv", "nc", ["--quiet", "--verbose"], ["--lines", "--bytes"]),
  tail: spec("qv", "nc", ["--quiet", "--verbose"], ["--lines", "--bytes"]),
  pwd: spec("LP", "", ["--physical", "--logical"]),
  echo: spec("neE"),
  printf: rawSpec(),
  wc: spec("lwcmL", "", ["--lines", "--words", "--bytes", "--chars", "--max-line-length"]),
  stat: spec("Lf", "c", ["--dereference"], ["--format", "--printf"]),
  file: spec("biL", "", ["--brief", "--mime", "--mime-type", "--mime-encoding"]),
  du: spec("ahcsx", "d", ["--human-readable", "--summarize", "--all", "--total", "--apparent-size"], ["--max-depth", "--exclude", "--block-size", "--time-style"]),
  df: spec("hHTiPk", "t", ["--human-readable", "--print-type", "--all", "--inodes", "--portability"], ["--type", "--exclude-type", "--block-size"]),
  free: spec("bkmgh", "s", ["--human", "--mega", "--kilo", "--giga", "--tera", "--si"], ["--seconds", "--count"]),
  uname: spec("asnrvmpio", "", ["--all", "--kernel-name", "--nodename", "--release", "--version", "--machine", "--processor", "--hardware-platform", "--operating-system"]),
  uptime: spec("p", "", ["--pretty"]),
  ps: rawSpec(),
  ss: spec("tulnpxas46iemqw", ""),
  lsof: rawSpec(),
  rg: spec("nlicvwxFSHUu", "gtTmABCef", ["--line-number", "--ignore-case", "--files-with-matches", "--count", "--invert-match", "--word-regexp", "--fixed-strings", "--hidden", "--no-ignore", "--files", "--type", "--glob", "--max-depth", "--context", "--max-count", "--regexp"], ["--glob", "--iglob", "--type", "--type-not", "--type-add", "--max-count", "--after-context", "--before-context", "--context", "--regexp", "--file", "--max-depth", "--threads", "--encoding"], undefined, ["--color"]),
  grep: spec("nlicvwxFHIEqso", "efmABC", ["--line-number", "--ignore-case", "--files-with-matches", "--invert-match", "--word-regexp", "--fixed-strings", "--extended-regexp", "--recursive", "--dereference-recursive", "--with-filename", "--no-filename", "--quiet", "--silent", "--only-matching"], ["--regexp", "--file", "--max-count", "--after-context", "--before-context", "--context", "--include", "--exclude", "--exclude-dir"], undefined, ["--color"]),
  fd: spec("aHIiL", "tTedpmEg", ["--absolute-path", "--hidden", "--no-ignore", "--ignore-case", "--follow", "--full-path", "--type", "--extension", "--max-depth", "--min-depth", "--glob"], ["--type", "--extension", "--max-depth", "--min-depth", "--glob", "--path", "--exclude", "--color"]),
  diff: spec("urqNwbcEiZ", "UC", ["--recursive", "--brief", "--report-identical-files", "--ignore-all-space", "--ignore-space-change", "--ignore-case", "--ignore-blank-lines", "--normal", "--side-by-side"], ["--context", "--label", "--exclude", "--exclude-from", "--ignore-matching-lines"], undefined, ["--color", "--unified"]),
  cmp: spec("bls", "i", ["--print-bytes", "--verbose"], ["--ignore-initial"]),
  cut: spec("s", "bcdf", ["--complement", "--only-delimited"], ["--delimiter", "--fields", "--bytes", "--characters", "--output-delimiter"]),
  tr: spec("cdst"),
  basename: spec("a", "s", ["--multiple"], ["--suffix"]),
  dirname: spec("z", "", ["--zero"]),
  realpath: spec("emsqPL", "", ["--canonicalize-existing", "--canonicalize-missing", "--strip", "--quiet", "--logical", "--physical"], ["--relative-to", "--relative-base"]),
  readlink: spec("femnqsv", "", ["--canonicalize", "--canonicalize-existing", "--canonicalize-missing", "--no-newline", "--quiet", "--silent", "--verbose"]),
  id: spec("ugGnr", "", ["--user", "--group", "--groups", "--name", "--real", "--effective"], [], 1),
  whoami: spec("", "", [], [], 0),
  hostname: spec("Ifsd", "", ["--fqdn", "--long", "--short", "--domain"], [], 0),
  date: spec("uR", "d", ["--utc", "--rfc-email", "--universal"], ["--date"]),
  which: spec("as", "", ["--all"]),
  whereis: rawSpec(),
  whatis: rawSpec(),
  test: rawSpec(),
  "[": rawSpec(),
  true: spec("", "", [], [], 0),
  false: spec("", "", [], [], 0),
  sleep: rawSpec(2),
  seq: rawSpec(),
}

const RUNNERS = new Set(["pytest", "vitest", "jest", "tsc", "ruff", "prettier", "lint", "gradlew", "mvn"])

const RUNNER_SPECS: Record<string, { validate: string[]; pkg?: string[]; ns?: string[] }> = {
  npm: { validate: ["run", "test", "t", "start", "build", "lint", "typecheck"], pkg: ["install", "i", "ci", "add"] },
  pnpm: { validate: ["run", "test", "t", "start", "build", "lint", "typecheck"], pkg: ["install", "i", "add"] },
  yarn: { validate: ["run", "test", "start", "build", "lint", "typecheck"], pkg: ["install", "add"] },
  bun: { validate: ["run", "test", "build"], pkg: ["install", "add"] },
  cargo: { validate: ["build", "test", "clippy", "check", "fmt"] },
  go: { validate: ["build", "test", "vet", "fmt"] },
  make: { validate: ["*"] },
  gmake: { validate: ["*"] },
}

const MUTATIONS: Record<string, { action: ActionKind; flags: FlagSpec }> = {
  mkdir: { action: "workspace", flags: spec("pv", "m", ["--parents", "--verbose"], ["--mode"]) },
  touch: { action: "workspace", flags: spec("acm", "dfrt", ["--no-create", "--no-dereference"], ["--date", "--reference"]) },
  ln: { action: "workspace", flags: spec("sfnvi", "tS", ["--symbolic", "--force", "--no-dereference", "--verbose", "--interactive"], ["--target-directory", "--suffix"]) },
  truncate: { action: "workspace", flags: spec("co", "sr", ["--no-create", "--io-blocks"], ["--size", "--reference"]) },
  cp: { action: "gitsafe", flags: spec("aRrfpPidsuvLn", "tS", ["--archive", "--recursive", "--force", "--parents", "--preserve", "--interactive", "--dereference", "--symbolic-link", "--update", "--verbose", "--no-clobber", "--remove-destination"], ["--target-directory", "--suffix", "--backup"]) },
  mv: { action: "gitsafe", flags: spec("fviun", "tS", ["--force", "--verbose", "--interactive", "--update", "--no-clobber"], ["--target-directory", "--suffix", "--backup"]) },
  rm: { action: "gitsafe", flags: spec("rRfidv", "", ["--recursive", "--force", "--interactive", "--dir", "--verbose"]) },
}

const GIT_READ: Record<string, FlagSpec> = {
  status: spec("sbvv", "", ["--short", "--branch", "--no-color", "--show-stash", "--ahead-behind"], [], undefined, ["--porcelain", "--color", "--untracked-files", "--ignored"]),
  log: spec("p", "n", ["--oneline", "--graph", "--all", "--stat", "--patch", "--name-only", "--name-status", "--abbrev-commit", "--no-color", "--relative-date", "--first-parent", "--merges", "--no-merges", "--reverse", "--left-right", "--cherry-pick"], ["--max-count", "--format", "--date", "--author", "--grep", "--since", "--until", "--skip", "--diff-filter"], undefined, ["--color", "--decorate", "--pretty"]),
  diff: spec("p", "", ["--stat", "--name-only", "--name-status", "--numstat", "--shortstat", "--patch", "--staged", "--cached", "--check", "--quiet", "--exit-code", "--no-color"], ["--diff-filter"], undefined, ["--color", "--word-diff", "--unified"]),
  show: spec("p", "n", ["--stat", "--name-only", "--name-status", "--numstat", "--shortstat", "--patch", "--oneline", "--no-color", "--quiet"], ["--format", "--max-count"], undefined, ["--color", "--pretty", "--decorate"]),
  branch: spec("arvvl", "", ["--list", "--all", "--remotes", "--verbose", "--show-current", "--no-color"], ["--format", "--sort"], undefined, ["--color", "--contains", "--merged", "--no-merged", "--points-at"]),
  "rev-parse": spec("", "", ["--verify", "--show-toplevel", "--abbrev-ref", "--short", "--git-dir", "--is-inside-work-tree", "--is-inside-git-dir", "--show-prefix", "--show-cdup", "--absolute-git-dir", "--sq", "--all", "--branches", "--tags", "--remotes", "--show-current"]),
  "rev-list": spec("", "n", ["--all", "--count", "--oneline", "--parents", "--left-right"], ["--max-count", "--skip", "--since", "--until", "--format", "--pretty"]),
  describe: spec("", "", ["--tags", "--all", "--always", "--long", "--dirty"], ["--match", "--exclude"], undefined, ["--abbrev"]),
  blame: spec("wl", "L", ["--line-porcelain", "--porcelain", "--show-stats"], ["--contents"]),
  "ls-files": spec("cz", "", ["--cached", "--deleted", "--modified", "--others", "--ignored", "--stage", "--full-name", "--exclude-standard"], ["--exclude", "--exclude-from", "--with-tree"]),
  shortlog: spec("sn", "", ["--numbered", "--summary", "--email"]),
  "cat-file": spec("tsep", "", ["--batch", "--batch-check", "--allow-unknown-type"]),
  "for-each-ref": spec("", "", ["--shell", "--perl", "--python", "--tcl"], ["--format", "--sort", "--count", "--points-at", "--contains"]),
  "ls-tree": spec("drl", "", ["--long", "--name-only", "--name-status", "--full-name", "--full-tree"], ["--format"], undefined, ["--abbrev"]),
  "merge-base": spec("a", "", ["--all", "--is-ancestor", "--independent", "--octopus"]),
  "name-rev": spec("", "", ["--name-only", "--tags", "--all", "--stdin"], ["--refs", "--exclude"]),
  "count-objects": spec("vH", "", ["--verbose", "--human-readable"]),
  tag: spec("l", "n", ["--list", "--column", "--no-column"], ["--points-at", "--sort", "--format"], undefined, ["--contains", "--merged", "--no-merged"]),
}

const GIT_ADD = spec("ApuvN", "", ["--all", "--update", "--patch", "--intent-to-add", "--verbose", "--dry-run", "--ignore-errors"], ["--chmod"])
const GIT_RM = spec("rd", "", ["--cached", "--dry-run", "--ignore-unmatch", "--quiet"], [])
const GIT_STASH_SHOW = spec("p", "", ["--patch", "--stat", "--name-only", "--name-status", "--numstat", "--shortstat", "--no-color"], [], 1)

const isForbidden = (name: string, args: string[]): string | undefined => {
  const base = name.includes("/") ? basename(name) : name
  if (base === "rm") {
    const flags = args.filter((arg) => arg.startsWith("-") && !arg.startsWith("--"))
    const recursive = flags.some((arg) => /[rR]/.test(arg)) || args.includes("--recursive")
    const force = flags.some((arg) => /f/.test(arg)) || args.includes("--force")
    const targets = args.filter((arg) => !arg.startsWith("-"))
    if (recursive && force && targets.some((arg) => /^(?:\/+(?:\*|\.)?|~\/?\*?|\$HOME\/?\*?)$/.test(arg))) {
      return "recursive force removal of root/home"
    }
  }
  if (/^mkfs(?:\.\w+)?$/.test(base)) return "filesystem formatting command"
  if (base === "dd" && args.some((arg) => arg.startsWith("of=/dev/") && !/^of=\/dev\/(?:null|zero)$/.test(arg))) {
    return "raw block-device write"
  }
  return undefined
}

const HARD_TEXT_PATTERNS: Array<[RegExp, string]> = [
  [/\brm\s+(?:-[^\s;&|'"]+\s+)*(?:-[a-zA-Z]*[rR][a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*[rR])[a-zA-Z]*(?:\s+--?[^\s;&|'"]+)*\s+(?:--\s+)?(?:\/+(?:\*|\.)?|~(?:\/\*)?|\$HOME(?:\/\*)?)(?=\s|$|[;&|'"`])/i, "recursive force removal of root/home"],
  [/\bmkfs(?:\.\w+)?\b/i, "filesystem formatting command"],
  [/\bdd\b[^;&|]*\bof=\/dev\/(?!null\b|zero\b)/i, "raw block-device write"],
  [/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;?\s*:/, "fork bomb"],
]

export const hardForbiddenText = (text: string): string | undefined => {
  for (const [pattern, reason] of HARD_TEXT_PATTERNS) {
    if (pattern.test(text)) return reason
  }
  return undefined
}

const SHELL_INTERPRETERS = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "ash", "busybox", "eval", "exec", "command", "builtin", "source", "."])

const classifyRunner = (name: string, args: string[]): { action: ActionKind; reasons: string[] } | null => {
  if (RUNNERS.has(name)) return { action: "validate", reasons: [] }
  const runner = RUNNER_SPECS[name]
  if (!runner) return null
  const sub = args[0] ?? ""
  if (runner.validate.includes("*") || runner.validate.includes(sub)) {
    if (name === "make" || name === "gmake") {
      const unsafe = args.some((arg) =>
        /^(?:install|uninstall)(?:-.*)?$/.test(arg)
        || arg === "-f" || arg === "--file" || arg === "-C" || arg === "--directory"
        || arg.startsWith("-f") || arg.startsWith("-C")
        || arg.startsWith("--file=") || arg.startsWith("--directory="))
      if (unsafe) return { action: "unknown", reasons: ["make command can install to or execute from an unverified location"] }
    }
    return { action: "validate", reasons: [] }
  }
  if (runner.pkg?.includes(sub)) return { action: "pkg", reasons: [] }
  return { action: "unknown", reasons: [`unsupported ${name} subcommand: ${sub || "(none)"}`] }
}

const insideGitMetadata = (root: string, target: string): boolean => {
  const path = relative(root, target).replaceAll("\\", "/")
  return path === ".git" || path.startsWith(".git/") || path.split("/").includes(".git")
}

const classifyMutation = (
  name: string,
  args: string[],
  cwd: string,
  root: string | undefined,
): { action: ActionKind; reasons: string[] } | null => {
  const mutation = MUTATIONS[name]
  if (!mutation) return null
  const parsed = parseArgsDetailed(args, mutation.flags)
  if (parsed === null) return { action: "unknown", reasons: [`unsupported flags for ${name}`] }
  if (parsed.positional.length === 0) return { action: "unknown", reasons: [`${name} has no path argument`] }
  const boundary = root ?? cwd
  for (const arg of [...parsed.positional, ...parsed.values]) {
    if (/[*?[\]{}`$]/.test(arg) || arg.startsWith("~")) {
      return { action: "unknown", reasons: [`${name} targets an unresolved shell-expanded path`] }
    }
    const fileName = basename(arg).toLowerCase()
    if (fileName === "agents.md" || fileName === "roadmap.md") {
      return { action: "unknown", reasons: [`${name} targets a protected governance file`] }
    }
    const target = isAbsolute(arg) ? resolve(arg) : resolve(cwd, arg)
    if (!isInside(boundary, target)) {
      return { action: "unknown", reasons: [`${name} targets a path outside the workspace`] }
    }
    if (insideGitMetadata(boundary, target)) {
      return { action: "unknown", reasons: [`${name} targets git metadata`] }
    }
    if (name === "rm" && target === resolve(boundary).replace(/\/$/, "")) {
      return { action: "unknown", reasons: [`${name} targets the workspace root`] }
    }
  }
  return { action: mutation.action, reasons: [] }
}

const classifyGit = (
  args: string[],
  cwd: string,
  root: string | undefined,
): { action: ActionKind; reasons: string[] } => {
  let i = 0
  while (args[i] === "--no-pager") i++
  if (i >= args.length) return { action: "unknown", reasons: ["missing git subcommand"] }
  if (args[i]!.startsWith("-")) return { action: "unknown", reasons: ["unsupported git global option"] }
  const sub = args[i]!
  const rest = args.slice(i + 1)
  const readSpec = GIT_READ[sub]
  if (readSpec) {
    const positional = parseArgs(rest, readSpec)
    if (positional === null) return { action: "unknown", reasons: [`unsupported flags for git ${sub}`] }
    if ((sub === "branch" || sub === "tag") && positional.length > 0) {
      return { action: "unknown", reasons: [`git ${sub} with positional arguments may mutate refs`] }
    }
    return { action: "read", reasons: [] }
  }
  if (sub === "ls-remote") return { action: "unknown", reasons: ["git ls-remote uses the network"] }
  if (sub === "config") {
    if (rest.length === 1 && !rest[0]!.startsWith("-")) return { action: "read", reasons: [] }
    if (rest.length === 2 && (rest[0] === "--get" || rest[0] === "--get-all") && !rest[1]!.startsWith("-")) {
      return { action: "read", reasons: [] }
    }
    return { action: "unknown", reasons: ["git config requires review"] }
  }
  if (sub === "add") {
    if (parseArgs(rest, GIT_ADD) === null) return { action: "unknown", reasons: ["unsupported flags for git add"] }
    const coarse = rest.some((token) => ["-A", "--all", ".", ":/"].includes(token))
    if (coarse || isSensitivePath(rest.join(" "))) {
      return { action: "unknown", reasons: ["git add targets a coarse or sensitive pathspec"] }
    }
    return { action: "gitsafe", reasons: [] }
  }
  if (sub === "rm") {
    if (parseArgs(rest, GIT_RM) === null) return { action: "unknown", reasons: ["unsupported flags for git rm"] }
    return { action: "gitsafe", reasons: [] }
  }
  if (sub === "stash") {
    if (rest.length === 0) return { action: "gitsafe", reasons: [] }
    if (rest[0] === "list") {
      if (rest.length === 1) return { action: "read", reasons: [] }
      return { action: "unknown", reasons: ["unsupported flags for git stash list"] }
    }
    if (rest[0] === "show") {
      if (parseArgs(rest.slice(1), GIT_STASH_SHOW) === null) {
        return { action: "unknown", reasons: ["unsupported flags for git stash show"] }
      }
      return { action: "read", reasons: [] }
    }
    if (["push", "save", "pop", "apply", "branch"].includes(rest[0]!)) return { action: "gitsafe", reasons: [] }
    return { action: "unknown", reasons: [`git stash ${rest[0]} may discard state`] }
  }
  if (sub === "remote") {
    if (rest.length === 0 || rest.every((t) => t === "-v" || t === "--verbose")) return { action: "read", reasons: [] }
    return { action: "unknown", reasons: ["git remote mutation"] }
  }
  void cwd
  void root
  return { action: "unknown", reasons: [`git ${sub} is not fast-allowed`] }
}

export const classifyTool = (
  tool: ToolInvocation,
  cwd: string,
  root: string | undefined,
): { action: ActionKind; confidence: Confidence; reasons: string[] } => {
  const name = tool.name.includes("/") ? basename(tool.name) : tool.name
  const dynamic = tool.argv.some((value, index) => index > 0 && value === null)
  if (dynamic) return { action: "unknown", confidence: "partial", reasons: [`dynamic argument in ${name}`] }
  const args = tool.argv.slice(1) as string[]
  const forbidden = isForbidden(name, args)
    ?? (SHELL_INTERPRETERS.has(name) ? hardForbiddenText(args.join(" ")) : undefined)
  if (forbidden) return { action: "forbidden", confidence: "exact", reasons: [forbidden] }

  if (name === "cd") {
    if (args.length <= 1 && !args.some((arg) => arg.startsWith("-"))) return { action: "read", confidence: "exact", reasons: [] }
    return { action: "unknown", confidence: "opaque", reasons: ["unsupported cd invocation"] }
  }

  const readSpec = READ_SPECS[name]
  if (readSpec) {
    if (parseArgs(args, readSpec) !== null) {
      if (tool.risk === "arbitrary-code") return { action: "unknown", confidence: "opaque", reasons: [`${name} is arbitrary-code risk`] }
      return { action: "read", confidence: "exact", reasons: [] }
    }
    return { action: "unknown", confidence: "opaque", reasons: [`unsupported flags for ${name}`] }
  }

  const runner = classifyRunner(name, args)
  if (runner) return { ...runner, confidence: "exact" }

  const mutation = classifyMutation(name, args, cwd, root)
  if (mutation) return { ...mutation, confidence: "exact" }

  if (name === "git") return { ...classifyGit(args, cwd, root), confidence: "exact" }

  const riskNote = tool.risk !== "unknown" ? ` (${tool.risk}${tool.capabilities.length ? `: ${tool.capabilities.join(",")}` : ""})` : ""
  return { action: "unknown", confidence: "opaque", reasons: [`command not allowlisted${riskNote}`] }
}
