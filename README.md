# opencode-welcome-back

[![ci](https://github.com/NicKylis/opencode-welcome-back/actions/workflows/ci.yml/badge.svg)](https://github.com/NicKylis/opencode-welcome-back/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/github/license/NicKylis/opencode-welcome-back.svg)](LICENSE)
[![latest release](https://img.shields.io/github/v/release/NicKylis/opencode-welcome-back?display_name=tag)](https://github.com/NicKylis/opencode-welcome-back/releases/latest)
[![last commit](https://img.shields.io/github/last-commit/NicKylis/opencode-welcome-back/dev)](https://github.com/NicKylis/opencode-welcome-back/commits/dev)
![OpenCode](https://img.shields.io/badge/opencode-%E2%89%A52.5-1f6feb)
![Bun](https://img.shields.io/badge/bun-%E2%89%A51.4-black)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)

> An OpenCode plugin that tells you where you left off after a break.

When you return to a project after a long gap, the plugin reads your most recent session
for that project and shows a short report: what you last asked for, how the last turn
ended, which TODOs are still open, and a suggested next step.

Nothing is executed. Nothing is written to your project. All analysis happens locally
from session history that OpenCode already stores.

## Contents

- [Features](#features)
- [Example report](#example-report)
- [Requirements](#requirements)
- [Installation](#installation)
  - [From a local directory](#from-a-local-directory)
  - [From a package name](#from-a-package-name)
- [Usage](#usage)
- [Configuration](#configuration)
- [How it works](#how-it-works)
- [Privacy](#privacy)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Features

- **Return detection** — one report when you send the first prompt after a configurable
  idle gap (8 hours by default), at most once per return event.
- **Session summary** — the last request, the last known status, pending TODOs, and a
  suggested next step.
- **Labelled TODOs** — explicit items are separated from inferred ones, so candidates are
  never presented as commitments.
- **Manual command** — `/welcome-back` on demand; `--detailed` adds the prior session ID,
  its scope, and the evidence behind each TODO.
- **Native dialog** — the report opens in a TUI dialog; no model turn runs.
- **Project scoped** — only sessions from the current project are considered by default.
- **Local only** — no network requests, no telemetry, no external model calls; report text
  is redacted and truncated before display.
- **Defensive** — unreadable history produces a clear message instead of an invented
  report.

## Example report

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

## Requirements

- **OpenCode 2.5 or newer** — the plugin targets the V2 plugin API
  (`@opencode/plugin` 2.x).
- **Bun 1.4 or newer** — for installing dependencies and building the package.

## Installation

The package is not published to npm yet. Use a local directory, or link it with
`bun link`.

### From a local directory

Clone and build the package, then point OpenCode at the directory:

```bash
git clone https://github.com/NicKylis/opencode-welcome-back.git
cd opencode-welcome-back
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

Link the package, then reference it by name:

```bash
# in this repository
bun link

# in the project that runs OpenCode
bun link opencode-welcome-back
```

```jsonc
{
  "plugins": ["opencode-welcome-back"]
}
```

## Usage

**Automatic.** The first prompt you send in a session whose project has been idle longer
than `inactivityHours` triggers one report. A report is shown at most once per return
event.

**Manual.** Run the `/welcome-back` command at any time. Add `--detailed` to include the
prior session ID, its scope, and the evidence behind each TODO:

```
/welcome-back --detailed
```

Both paths put the report in a dialog. The TUI side ships with the plugin (`./tui`
entrypoint), listens for the queued report, and shows the full text; no model turn runs.
If the background service was already running before the plugin's `./tui` entrypoint
existed, it keeps the old plugin record until it restarts — see
[Troubleshooting](#troubleshooting).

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

## How it works

1. **Return detection** — the plugin records the last activity timestamp per project. On
   the first user prompt after a gap longer than `inactivityHours`, it starts one report.
2. **History selection** — it picks the most recent top-level session with a real user
   prompt, skipping command-only and subagent sessions.
3. **Analysis** — it extracts the last request, classifies how the last turn ended, and
   ranks explicit and inferred TODOs. All text is redacted and truncated.
4. **Presentation** — the report is queued as a synthetic notice tagged with
   `metadata.source = "welcome-back"`. The `./tui` entrypoint recognises the tag and opens
   a dialog; a stored fingerprint prevents the same report from repeating.

No model is called and nothing is executed at any step.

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

- **Pre-1.0.** Minor releases may change the heuristics, option names, or report format.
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

## Troubleshooting

**No dialog appears, but the report is queued.** The TUI loads the plugin's `./tui`
entrypoint only when the background service's plugin record reports `features.tui`. If the
service predates the entrypoint, restart it:

```bash
opencode service restart
```

`opencode reload` does not recompute the record. Bumping the plugin version also
invalidates it.

**No report on return.** Check that `enabled` and `autoShow` are `true`, that the gap
exceeds `inactivityHours`, and that the project has at least one prior top-level session
with a real user prompt.

**The report is missing TODOs or looks wrong.** Extraction is heuristic. Run
`/welcome-back --detailed` to see the evidence behind each item, or set
`showInferredTodos: false` to keep only explicit TODOs.

**Verify the plugin is loaded.**

```bash
opencode api plugin.list -H "x-opencode-directory: $PWD"
```

A local plugin record should show `"features": {"server": true, "tui": true}`.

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

`docs/api-verification.md` records the API surface the plugin relies on and why the V2
API is required.

## Contributing

Normal changes start with an issue and land on `dev` through a pull request that
references it (`Fixes #123`). `main` only advances through promotion pull requests;
security fixes are the exception and target `main` directly. See
[CONTRIBUTING.md](CONTRIBUTING.md).

Release notes live in [GitHub Releases](https://github.com/NicKylis/opencode-welcome-back/releases).

## Security

Report vulnerabilities privately through
[GitHub Security Advisories](https://github.com/NicKylis/opencode-welcome-back/security/advisories/new).
Do not open a public issue for a security problem.

## License

MIT © 2026 NicKylis. See [LICENSE](LICENSE).
