# opencode-welcome-back

[![ci](https://github.com/NicKylis/opencode-welcome-back/actions/workflows/ci.yml/badge.svg)](https://github.com/NicKylis/opencode-welcome-back/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/github/license/NicKylis/opencode-welcome-back.svg)](LICENSE)
[![latest release](https://img.shields.io/github/v/release/NicKylis/opencode-welcome-back?display_name=tag)](https://github.com/NicKylis/opencode-welcome-back/releases/latest)
[![last commit](https://img.shields.io/github/last-commit/NicKylis/opencode-welcome-back/dev)](https://github.com/NicKylis/opencode-welcome-back/commits/dev)

An OpenCode plugin that tells you where you left off after a break.

When you come back to a project after a long gap, the plugin reads your most recent
session for that project and shows a short report: what you last asked for, how the last
turn ended, which TODOs are still open, and a suggested next step.

Nothing is executed. Nothing is written to your project. All analysis happens locally
from session history that OpenCode already stores.

## What it shows

```
**Welcome back**

- **Last active:** Yesterday, 18:42
- **Last request:** "Add pagination to the projects endpoint."
- **Last known status:** Partially completed — "Pagination implemented, tests were not run."
- **Pending TODOs:**
  1. Run the endpoint tests _(explicit)_
  2. Check the empty-results case _(likely)_
- **Suggested next step:** Run the relevant test suite.

_These are suggestions based on session history. Nothing has been executed._
```

Every TODO carries a label:

- `_(explicit)_` — you asked for it, or the agent recorded a `TODO:`/`FIXME:` line.
- `_(likely)_` — inferred from agent phrasing such as "next step:", "waiting on", or
  "the tests were not run". Treat these as candidates, not commitments.

If history cannot be read, the report says so. It never invents a session, a request, or
a TODO.

## Install

Requires OpenCode 2.5 or newer (the V2 plugin API) and Bun 1.4+.

### From a local directory

Build the package, then point OpenCode at the directory:

```bash
bun install
bun run build
```

```jsonc
// opencode.jsonc
{
  "plugins": [
    { "package": "/absolute/path/to/opencode-welcome-back", "options": { "inactivityHours": 8 } }
  ]
}
```

The configured path must be a directory containing `index.ts` or a built package with an
`index.js` entry. OpenCode does not accept a bare `.ts` file path in `plugins`.

### From a package name

Publish or link the package, then reference it by name:

```jsonc
{
  "plugins": ["opencode-welcome-back"]
}
```

## Usage

Automatic: the first prompt you send in a session whose project has been idle longer than
`inactivityHours` triggers one report. A report is shown at most once per return event.

Manual: run the `/welcome-back` command at any time. Add `--detailed` to include the prior
session ID, its scope, and the evidence behind each TODO:

```
/welcome-back --detailed
```

Both paths put the report in a dialog. The TUI side ships with the plugin (`./tui`
entrypoint), listens for the queued report, and shows the full text; no model turn runs.
A TUI that was already attached to the background service before the plugin's `./tui`
entrypoint existed keeps the old plugin record until that service restarts
(`opencode service restart`).

## Configuration

Options are read from the plugin entry in `opencode.jsonc`, optionally nested under
`welcomeBack`. Both camelCase and snake_case keys are accepted.

| Option | Default | Description |
|--------|---------|-------------|
| `enabled` | `true` | Master switch. `false` disables automatic and manual reports. |
| `autoShow` | `true` | Show the report automatically on return. `false` keeps `/welcome-back` working. |
| `inactivityHours` | `8` | Minimum idle gap before a report is shown. Clamped to 0–720. |
| `projectScoped` | `true` | Only consider sessions from the current project. `false` searches all projects. |
| `sessionsToInspect` | `3` | How many recent sessions may be examined before giving up. Clamped to 1–20. |
| `maxTodos` | `5` | Maximum TODOs listed. Clamped to 0–20. |
| `showInferredTodos` | `true` | Include `_(likely)_` items. `false` keeps only explicit ones. |
| `detailed` | `false` | Always render the detailed report. |
| `historyLimit` | `20` | Message cap per session read. Clamped to 1–100. |

Example:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-welcome-back",
      "options": {
        "inactivityHours": 12,
        "projectScoped": false,
        "maxTodos": 3,
        "showInferredTodos": false
      }
    }
  ]
}
```

Invalid values are ignored in favour of the default; numeric values are rounded and
clamped rather than rejected, so a typo never disables the plugin silently.

## Privacy

- Everything runs inside OpenCode. No network requests, no telemetry, no external model
  calls.
- Only session data OpenCode already persists is read, through the public
  `session.list` / `session.get` / `session.context` APIs.
- Reported text is redacted before display: API key shapes (`sk-`, `ghp_`, `AKIA…`, JWTs,
  long hex strings), `Bearer` tokens, `*_KEY`/`*_TOKEN`/`*_SECRET`/`*_PASSWORD`
  assignments, credentials embedded in URLs, and email addresses.
- Text is also truncated (240 chars for the last request, 160 for a TODO, 120 for
  evidence) so a long message cannot flood the report.
- Two keys are stored via the plugin storage API, scoped to this plugin and to the
  current project:
  - `welcome-back/activity/<project>` — timestamp of the last observed activity, used for
    gap detection.
  - `welcome-back/shown/<session>` — fingerprint of the last report shown in that
    session, used to avoid repeating it.

  No message content is persisted; only timestamps, session IDs, and a short hash.

## Limitations

- **Heuristic analysis, not comprehension.** TODO extraction and status classification are
  pattern based. Ambiguous prose may yield no TODOs or a `_(likely)_` false positive.
- **Session history only.** Work done outside OpenCode (editors, terminals, git) is
  invisible unless the agent was told about it.
- **Subagent sessions are ignored.** Only top-level sessions with a real user prompt
  qualify as the "previous session".
- **One report per return.** If you want a fresh one, run `/welcome-back`.
- **Status is a guess.** `Completed` means the agent claimed completion; it is not
  verified against your code or tests.
- **API surface dependency.** The plugin uses the V2 plugin API. A future major version
  may change it.

## Development

```bash
bun install
bun run typecheck   # tsc --noEmit
bun test            # 61 tests across 6 files
bun run build       # tsc -p tsconfig.build.json → dist/
bun run check       # all three
```

Layout:

```
src/
  index.ts                 plugin entry: hooks, command, event stream
  tui.ts                   TUI entry: shows a queued report in a dialog
  config.ts                option parsing, defaults, clamping
  lifecycle.ts             return detection, orchestration, dedupe
  history/
    types.ts               internal report types
    coerce.ts              defensive narrowing of SDK payloads
    reader.ts              session listing and message loading
    selector.ts            prior-session selection rules
  analysis/
    summarize.ts           assembles ReportData
    extract-todos.ts       TODO extraction and ranking
    classify-status.ts     last-turn status heuristics
    redact.ts              redaction and truncation
  report/
    format.ts              markdown rendering
    plain.ts               markdown to plain text for the dialog
    marker.ts              identifies report notices by metadata
    deduplicate.ts         report fingerprinting
  state/
    report-state.ts        storage-backed activity and shown state
tests/                     unit tests plus a fake-context integration harness
docs/
  api-verification.md      which OpenCode APIs are used and why
```

## License

MIT

## Contributing

Fork from `dev`, open pull requests into `dev`. Security fixes are the one exception: they
target `main` and are reported privately. See [CONTRIBUTING.md](CONTRIBUTING.md).
