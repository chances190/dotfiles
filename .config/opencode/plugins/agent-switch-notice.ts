import { Plugin } from "@opencode/plugin"

const KEY = "agent-switch"

// Session instructions are rebuilt per agent, but the transcript is not: earlier
// turns still read as whoever wrote them. A context entry is the only channel that
// survives the switch without queuing a user turn.
export default Plugin.define({
  id: "agent-switch-notice",
  async setup(ctx) {
    const controller = new AbortController()

    void (async () => {
      for await (const event of ctx.event.subscribe({
        types: ["session.agent.selected"],
        signal: controller.signal,
      })) {
        const { sessionID, agent, previous } = event.data
        if (!previous || previous === agent) continue
        await ctx.session.instructions.entry.put({
          sessionID,
          key: KEY,
          value:
            `The user switched the active agent from @${previous} to @${agent}. ` +
            `Earlier messages in this session were written by @${previous} and their role no longer applies; ` +
            `follow @${agent}'s instructions from here on.`,
        })
      }
    })().catch((error) => {
      if (!controller.signal.aborted) console.error("[agent-switch-notice]", error)
    })

    return () => controller.abort()
  },
})
