/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import { Show, createSignal } from "solid-js"

type PendingReason = {
  id: string
  permission: string
  reason: string
  at: number
}

const record = (value: unknown): Record<string, any> | undefined =>
  typeof value === "object" && value !== null ? (value as Record<string, any>) : undefined

export default Plugin.define({
  id: "permission-rationale",
  async setup(context) {
    const [revision, setRevision] = createSignal(0)
    const touch = () => setRevision((value) => value + 1)

    const routeSession = () => {
      const route = context.ui.router.current() as any
      return route?.type === "session" && typeof route.sessionID === "string" ? route.sessionID as string : undefined
    }

    const familyFor = (sessionID: string): string[] => {
      const ids = new Set<string>([sessionID])
      try {
        for (const id of context.data.session.family(sessionID) ?? []) {
          if (typeof id === "string") ids.add(id)
        }
      } catch {}
      return [...ids]
    }

    const pendingFor = (sessionID: string): PendingReason | undefined => {
      revision()
      let best: PendingReason | undefined
      for (const id of familyFor(sessionID)) {
        const pending = context.data.session.permission.list(id) ?? []
        for (const request of pending) {
          const judge = record(record(request.metadata)?.permissionJudge)
          const reason =
            typeof judge?.reason === "string" && judge.reason.trim()
              ? judge.reason.trim()
              : typeof request.message === "string" && request.message.trim()
                ? request.message.trim()
                : undefined
          if (!reason) continue
          const generated = typeof judge?.generatedAt === "string" ? Date.parse(judge.generatedAt) : Number.NaN
          const at = Number.isFinite(generated) ? generated : 0
          if (!best || at >= best.at) {
            best = {
              id: request.id,
              permission: typeof request.action === "string" ? request.action : request.permission ?? "action",
              reason,
              at,
            }
          }
        }
      }
      return best
    }

    let syncing = false
    const syncPending = async () => {
      if (syncing) return
      const sessionID = routeSession()
      if (!sessionID) return
      syncing = true
      try {
        await Promise.all(familyFor(sessionID).map((id) => context.data.session.permission.sync(id).catch(() => {})))
        touch()
      } finally {
        syncing = false
      }
    }

    const notificationStops: Array<() => void> = []
    const listen = (name: string, handler: (event: any) => void) => {
      try {
        notificationStops.push((context.data as any).on(name, handler))
      } catch {}
    }

    const notify = (
      sessionID: string | undefined,
      message: string,
      sound: string,
      title?: string,
      forceDesktop = false,
    ) => {
      const session = sessionID ? context.data.session.get(sessionID) as any : undefined
      const isSubagent = session?.parentID !== undefined
      void context.attention.notify({
        title: title ?? session?.title,
        message,
        notification: forceDesktop || !isSubagent ? { when: "blurred" } : false,
        sound: { name: sound as any, when: "always" },
      })
    }
    const hasRunningChild = (sessionID: string) => {
      try {
        return context.data.session.family(sessionID).some((child) => {
          const value = context.data.session.get(child) as any
          return child !== sessionID && value?.parentID === sessionID && context.data.session.status(child) === "running"
        })
      } catch {
        return false
      }
    }

    const errored = new Set<string>()
    const terminal = new Set<string>()
    const forms = new Set<string>()
    const permissions = new Set<string>()
    const started = (sessionID: string) => {
      errored.delete(sessionID)
      terminal.delete(sessionID)
    }
    const ended = (sessionID: string) => {
      if (terminal.has(sessionID)) return
      terminal.add(sessionID)
      if (terminal.size > 500) {
        for (const id of terminal) {
          if (!context.data.session.get(id)) terminal.delete(id)
        }
      }
      if (errored.has(sessionID)) {
        errored.delete(sessionID)
        return
      }
      const session = context.data.session.get(sessionID) as any
      notify(sessionID, "Session done", session?.parentID ? "subagent_done" : "done")
    }

    listen("form.created", (event: any) => {
      const id = event?.data?.form?.id
      const sessionID = event?.data?.form?.sessionID
      if (typeof id === "string") {
        if (forms.has(id)) return
        forms.add(id)
      }
      notify(sessionID, "Input needs response", "question", event?.data?.form?.title, true)
    })
    listen("form.replied", (event: any) => forms.delete(event?.data?.id))
    listen("form.cancelled", (event: any) => forms.delete(event?.data?.id))

    const permissionAsked = (event: any) => {
      const id = event?.data?.id
      const sessionID = event?.data?.sessionID
      if (typeof id === "string") {
        if (permissions.has(id)) return
        permissions.add(id)
      }
      notify(sessionID, "Permission needs input", "permission", undefined, true)
      void syncPending()
    }
    const permissionReplied = (event: any) => {
      const requestID = event?.data?.requestID ?? event?.data?.id
      if (typeof requestID === "string") permissions.delete(requestID)
      void syncPending()
    }
    listen("permission.asked", permissionAsked)
    listen("permission.v2.asked", permissionAsked)
    listen("permission.replied", permissionReplied)
    listen("permission.v2.replied", permissionReplied)

    listen("session.execution.started", (event: any) => started(event?.data?.sessionID))
    listen("session.execution.succeeded", (event: any) => {
      const sessionID = event?.data?.sessionID
      if (typeof sessionID !== "string") return
      const session = context.data.session.get(sessionID) as any
      if (!session?.parentID && hasRunningChild(sessionID)) return
      ended(sessionID)
    })
    listen("session.execution.interrupted", (event: any) => {
      const sessionID = event?.data?.sessionID
      if (typeof sessionID === "string") ended(sessionID)
    })
    listen("session.execution.failed", (event: any) => {
      const sessionID = event?.data?.sessionID
      if (typeof sessionID !== "string" || terminal.has(sessionID)) return
      errored.add(sessionID)
      const error = event?.data?.error
      if (!["provider.free-limit", "provider.go-limit", "provider.go-access"].includes(error?.type)) {
        notify(sessionID, error?.message ?? "Session failed", "error", undefined, true)
        context.ui.toast.show({
          sessionID,
          title: "Session failed",
          message: error?.message ?? "Session failed",
          variant: "error",
        })
      }
      ended(sessionID)
    })

    const theme = () => {
      const value = context.theme as any
      return {
        text: value?.text?.base ?? value?.text?.default ?? "#eeeeee",
        background: value?.background?.surface?.overlay ?? value?.background?.raised?.base ?? "#111111",
        warning:
          value?.text?.feedback?.warning?.base ??
          value?.text?.feedback?.warning?.default ??
          value?.text?.status?.warning ??
          "#F59E0B",
      }
    }

    const slot = context.ui.slot({
      append: "session.composer.top",
      render: ({ sessionID }: any) => (
        <Show when={typeof sessionID === "string" ? pendingFor(sessionID) : undefined} keyed>
          {(pending) => (
            <box
              flexDirection="column"
              gap={0}
              paddingLeft={2}
              paddingRight={2}
              paddingTop={1}
              paddingBottom={1}
              border={["left"]}
              borderColor={theme().warning}
              backgroundColor={theme().background}
            >
              <text fg={theme().warning}>Reviewer reasoning · {pending.permission}</text>
              <text fg={theme().text} wrapMode="word">
                {pending.reason}
              </text>
            </box>
          )}
        </Show>
      ),
    })

    let lastRoute = routeSession()
    const routeTimer = setInterval(() => {
      const next = routeSession()
      if (next !== lastRoute) {
        lastRoute = next
        touch()
        void syncPending()
      }
    }, 500)

    void syncPending()

    return () => {
      clearInterval(routeTimer)
      for (const stop of notificationStops) stop()
      slot()
    }
  },
})
