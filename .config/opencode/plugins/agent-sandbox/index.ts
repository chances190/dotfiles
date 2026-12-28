import { Plugin } from "@opencode/plugin"
import { createSandbox } from "../../node_modules/@hamzaabili/opencode-sandbox/src/app.ts"
import { logPolicy, resolveEffectiveOptions } from "../../node_modules/@hamzaabili/opencode-sandbox/src/policy.ts"
import { isSafeGitNetwork } from "./git-network.ts"

type PendingShell = { id: string; command: string; agent: string; at: number }

const pendingShell = new Map<string, PendingShell[]>()
const pendingById = new Map<string, { command: string; entry: PendingShell }>()
const sandboxPolicyCache = new Map<string, { unsandboxed: boolean; at: number }>()
const PENDING_TTL_MS = 10_000

const dropPending = (entry: PendingShell) => {
  pendingById.delete(entry.id)
  const entries = pendingShell.get(entry.command)
  if (!entries) return
  const next = entries.filter((item) => item !== entry)
  if (next.length > 0) pendingShell.set(entry.command, next)
  else pendingShell.delete(entry.command)
}

const cleanPending = () => {
  const cutoff = Date.now() - PENDING_TTL_MS
  const expired: PendingShell[] = []
  for (const entries of pendingShell.values()) {
    for (const entry of entries) {
      if (entry.at < cutoff) expired.push(entry)
    }
  }
  for (const entry of expired) dropPending(entry)
}

const takeShellAgent = (command: string): string | undefined => {
  cleanPending()
  const entries = pendingShell.get(command)
  if (!entries || entries.length !== 1) return undefined
  const entry = entries[0]!
  dropPending(entry)
  return entry.agent
}

const agentIsUnsandboxed = async (ctx: any, agent: unknown): Promise<boolean> => {
  const agentID = String(agent ?? "").toLowerCase()
  if (!agentID) return false
  const now = Date.now()
  const cached = sandboxPolicyCache.get(agentID)
  if (cached && now - cached.at < 1_000) return cached.unsandboxed
  let unsandboxed = false
  try {
    const result = await ctx.agent?.get?.({ agentID })
    const info = result?.data ?? result
    const rules = Array.isArray(info?.permissions) ? info.permissions : []
    let effect: string | undefined
    for (const rule of rules) {
      if (!rule || rule.action !== "sandbox_policy") continue
      if (rule.resource !== "unsandboxed" && rule.resource !== "*") continue
      if (rule.effect === "allow" || rule.effect === "deny") effect = rule.effect
    }
    unsandboxed = effect === "allow"
  } catch (error) {
    console.error("[agent-sandbox] agent lookup failed", error)
    unsandboxed = false
  }
  sandboxPolicyCache.set(agentID, { unsandboxed, at: now })
  return unsandboxed
}

export default Plugin.define({
  id: "agent-sandbox",
  async setup(ctx) {
    const directory = (ctx as any).location?.directory ?? process.cwd()
    const resolved = resolveEffectiveOptions((ctx as any).options, directory)
    logPolicy(resolved)

    const recordRegistration = await (ctx as any).tool.hook("execute.before", (event: any) => {
      if (event?.tool !== "shell" && event?.tool !== "bash") return
      const command = event.input?.command
      if (typeof command !== "string" || command.length === 0) return
      const agent = String(event.agent ?? "").toLowerCase()
      if (!agent) return
      const id = String(event.id ?? "")
      if (!id) return
      const entry: PendingShell = { id, command, agent, at: Date.now() }
      const entries = pendingShell.get(command) ?? []
      entries.push(entry)
      pendingShell.set(command, entries)
      pendingById.set(id, { command, entry })
    })

    const cleanupRegistration = await (ctx as any).tool.hook("execute.after", (event: any) => {
      const id = String(event?.id ?? "")
      if (!id) return
      const pending = pendingById.get(id)
      if (pending) dropPending(pending.entry)
    })

    const wrapped: any = {
      location: (ctx as any).location,
      options: (ctx as any).options,
      shell: (ctx as any).shell
        ? {
            hook: (name: string, callback: any, ...rest: any[]) =>
              (ctx as any).shell.hook(
                name,
                async (event: any) => {
                  const command = typeof event?.command === "string" ? event.command : ""
                  const agent = takeShellAgent(command)
                  if (agent && await agentIsUnsandboxed(ctx, agent)) return
                  if (agent === "coder" && isSafeGitNetwork(command)) return
                  return callback(event)
                },
                ...rest,
              ),
          }
        : undefined,
      tool: (ctx as any).tool
        ? {
            hook: (name: string, callback: any, ...rest: any[]) =>
              (ctx as any).tool.hook(
                name,
                async (event: any) => {
                  if (await agentIsUnsandboxed(ctx, event?.agent)) return
                  return callback(event)
                },
                ...rest,
              ),
          }
        : undefined,
      permission: (ctx as any).permission
        ? {
            hook: (name: string, callback: any, ...rest: any[]) =>
              (ctx as any).permission.hook(
                name,
                async (event: any) => {
                  if (await agentIsUnsandboxed(ctx, event?.agent)) return
                  return callback(event)
                },
                ...rest,
              ),
          }
        : undefined,
    }

    let app: { dispose(): void }
    try {
      app = await createSandbox(wrapped, resolved.options)
    } catch (error) {
      console.error(`[agent-sandbox] setup failed: ${String(error)}`)
      try {
        await recordRegistration?.dispose?.()
        await cleanupRegistration?.dispose?.()
      } catch {}
      if (resolved.options.mode === "enforce") throw error
      return () => {}
    }

    return () => {
      app.dispose()
      void Promise.resolve(recordRegistration?.dispose?.()).catch(() => {})
      void Promise.resolve(cleanupRegistration?.dispose?.()).catch(() => {})
    }
  },
})
