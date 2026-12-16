# Contributing

Two-branch model. `main` is what people install; `dev` is where work happens.

| Branch | Default | Role |
|--------|---------|------|
| `main` | yes | Released, installable state. Only reachable through a promotion PR or a security fix. |
| `dev` | no | Integration branch. Every normal change lands here first. |

## Open an issue first

Normal work starts with an issue, so the reason for the change is on record and the pull request can close it.

1. Search existing issues; if none matches, open one that states the symptom (or the goal), how to reproduce it, and what you expect instead.
2. Branch from `dev` as above.
3. In the pull request body, reference the issue with `Fixes #123` (closes it on merge) or `Refs #123` (does not close). The pull request template has a line for it.

Security problems are the exception: never open a public issue; use GitHub Security Advisories as described below.

## Fork and branch from `dev`

1. Fork the repository.
2. Branch from `dev`, never from `main`:

   ```bash
   git fetch origin
   git switch -c fix/session-window --no-track origin/dev
   ```
3. Open a pull request **into `dev`**.

Do not open normal pull requests against `main`. They will be retargeted to `dev`.

Keep your `dev` up to date:

```bash
git fetch upstream
git switch dev
git merge --ff-only upstream/dev
```

## Security-critical changes go to `main`

If the change fixes a vulnerability — leaked data in a report, a path or credential
escaping redaction, a crash reachable by hostile session history, an unsafe dependency —
target `main` directly.

- Branch from `main`, open the PR into `main`, and keep the diff minimal: the fix only,
  no refactors, no version bumps, no unrelated formatting.
- **Do not open a public issue first.** Report privately through GitHub Security Advisories
  ("Report a vulnerability" on the repository page) or contact the maintainer directly.
  A public issue discloses the bug before anyone can update.
- Avoid a regression test that spells out the exploit until the fix is released on `main`;
  land the test immediately afterwards.
- The maintainer will merge the fix to `main`, then merge `main` back into `dev` so the fix
  is not lost on the next promotion.

The reason for the exception is that `main` is what users have installed. A security fix
cannot wait for the next scheduled promotion, and it must not sit on `dev` while `main`
stays vulnerable.

## Everything else goes to `dev`

`dev` is the only integration target for features, refactors, documentation, tests, and
dependency updates. Pull requests that change behaviour must include tests.

## Maintainer promotions: `dev` → `main`

The maintainer promotes `dev` into `main` periodically, not on every commit:

1. Confirm `dev` is green.
2. Bump `version` in `package.json` on a `release/x.y.z` branch cut from `dev` (or directly
   in the promotion PR).
3. Open a pull request `dev` → `main` titled `Release x.y.z`.
4. Merge with a **merge commit**, not a squash, so `main` keeps the promotion points and
   `dev`'s history stays intact.
5. Tag the merge commit on `main`: `git tag v0.x.y && git push origin v0.x.y`.

After promoting, merge `main` back into `dev` so the version bump and any hotfixes are
present on both branches.

## Requirements

Bun 1.4 or newer.

```bash
bun install
bun run check     # typecheck + tests + build
```

`bun run check` must pass before a pull request is opened. It runs:

| Step | Command | Expectation |
|------|---------|-------------|
| Typecheck | `tsc --noEmit` | no errors |
| Tests | `bun test` | all pass |
| Build | `tsc -p tsconfig.build.json` | `dist/` emitted |

Write the test first. A behaviour change without a failing-then-passing test is not ready.

## Scope

- The only runtime dependency is `@opencode/plugin`. Adding another needs discussion in an
  issue first — this plugin must stay small, auditable, and offline.
- No network calls, telemetry, or model invocations. That is a design constraint, not a
  preference.
- Never read OpenCode's internal storage files directly; use the public `session.*` API.
- Comments explain *why*, not *what*. Do not add commentary that restates the code.

## Commits

Conventional prefixes, imperative mood, one logical change per commit:

```
feat: report blocked status when the last turn errored
fix: ignore synthetic messages when detecting user activity
docs: document the dev promotion flow
test: cover the multi-project selection window
chore: bump @opencode/plugin to 2.5.1
```

## Pull request checklist

- [ ] Pull request body references the issue (`Fixes #N`)
- [ ] Branched from `dev` (or `main` for a security fix)
- [ ] `bun run check` passes locally
- [ ] Tests cover the new behaviour and the edge case that motivated it
- [ ] `README.md` or `docs/` updated when the change is user visible
- [ ] No `node_modules/`, `dist/`, or secrets in the diff
- [ ] Targets `dev`

## Conduct

Assume competence and good faith. Critique code, not people. Security reports stay private
until a fix is out.
