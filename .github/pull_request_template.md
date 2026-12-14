## Target branch

- [ ] `dev` — normal change: feature, fix, docs, tests, dependency update
- [ ] `main` — security-critical fix **only** (minimal diff, reported privately)

Normal pull requests target `dev`. See [CONTRIBUTING.md](../CONTRIBUTING.md).

## What this changes

<!-- One paragraph. What behaviour changes, and why. -->

## Verification

`bun run check` output (typecheck + tests + build):

```
paste the last ~10 lines here
```

- [ ] Test written first and fails without the change
- [ ] `README.md` or `docs/` updated if the change is user visible
- [ ] No `node_modules/`, `dist/`, or secrets in the diff
