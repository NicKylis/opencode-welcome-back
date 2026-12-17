# API verification

The plugin targets the **OpenCode V2 plugin API** (`@opencode/plugin` 2.5.1), verified
against the host installed on the development machine (`opencode v2.5.0`).

## Why V2 and not V1

`@opencode-ai/plugin` 1.x exposes `Hooks` with `event`, `chat.message`, `tool.execute.*`
and a `PluginInput` of `{ client, project, directory, worktree, $ }`. Those hooks are not
dispatched by the V2 host: a V1 plugin loads as a module but never receives events. Every
API used here was read from the installed V2 type declarations rather than assumed.

## Surface used

| Need | API | Type signature |
|------|-----|----------------|
| Registration | `Plugin.define({ id, setup })` | `setup(ctx: Context): Promise<Disposable>` |
| Project identity | `ctx.location.directory`, `ctx.location.project.id` | `string` |
| Options | `ctx.options` | `unknown` — parsed by `src/config.ts` |
| Durable state | `ctx.storage.get/set/remove` | `(key: string) => Promise<Schema.Json \| undefined>` |
| List sessions | `ctx.session.list` | `({ limit, order, directory, project, cursor }) => Promise<{ data, cursor }>` |
| Session metadata | `ctx.session.get` | `({ sessionID }) => Promise<SessionInfo>` |
| Messages | `ctx.session.context` | `({ sessionID }) => Promise<SessionMessageInfo[]>` |
| Display a report | `ctx.session.synthetic` | `({ sessionID, text, description, delivery, resume }) => Promise<...>` |
| Trigger point | `ctx.session.hook("prompt", handler)` | returns `{ dispose(): Promise<void> }` |
| Manual command | `ctx.command.transform(editor => editor.add({...}))` | returns `{ dispose(): Promise<void> }` |
| Idle / creation events | `ctx.event.subscribe({ types, signal })` | `AsyncIterable<SelectedEvent<...>>` |

## Notable findings

**Displaying text without running the model.** `session.synthetic` enqueues a synthetic
message for the session. It is not a user prompt, and with `resume: false` it does not
start a model turn, which is what makes a passive report possible. Both automatic and
manual reports use `resume: false`. The TUI never renders a synthetic message's `text` — it
renders `description` only — so the body is displayed by the plugin's `./tui` entrypoint,
which listens for `session.inbox.enqueued` and opens a dialog with the report. Reported
messages are recognised by `type: "synthetic"` plus `metadata.source === "welcome-back"`
and are never treated as user activity, so the plugin cannot feed its own output back into
the next report.

**Trigger point.** V2 sessions are created implicitly when the user types, so
`session.created` alone is not a reliable "user is back" signal. The plugin hooks
`session.hook("prompt")` and gates on a stored activity timestamp. `session.created` and
`session.status` (`idle`) are subscribed only to keep that timestamp current and to skip
subagent sessions (`parentID` present).

**Message shapes.** `session.context` returns a discriminated union:

- `{ type: "user", text, time: { created } }`
- `{ type: "assistant", content: [{ type: "text" | "reasoning" | "tool", ... }], finish?, error?, time: { created, completed? } }`
- `{ type: "synthetic", text, time: { created } }`, `{ type: "system", ... }`
- no-ops for the report: `agent-switched`, `model-switched`, `location-switched`,
  `compaction`, `idle`, `shell`, `skill`

`src/history/coerce.ts` narrows these payloads structurally instead of trusting the
declared types, so a field rename in a future release degrades to "no data" rather than a
crash.

**Storage value type is `Schema.Json`.** A plain object is accepted by the type, but
round-tripping is not guaranteed across versions, so `src/state/report-state.ts` stores a
JSON string and parses defensively on read. Corrupt or legacy values are treated as
absent.

**Command text.** `CommandInvocation.prompt` is `PromptInput.Prompt` (`{ text, files? }`),
so `/welcome-back --detailed` is parsed from `prompt.text` and executed directly via
`session.synthetic` rather than by expanding into a model prompt.

## Deliberately not used

- Direct reads of `~/.local/share/opencode/storage` or the SQLite files. Those formats are
  internal and versioned; the supported `session.*` APIs cover every field the report
  needs.
- `ctx.tool.transform` / `ctx.tool.hook`. The plugin must never intercept or alter tool
  execution; it only reads history.
- Any network access. There is no HTTP client in the dependency tree beyond what
  `@opencode/plugin` itself pulls in, and none is imported by `src/`.
