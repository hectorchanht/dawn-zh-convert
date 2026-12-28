# No CI: the only gate runs at npm publish, which has not happened since 0.7.0

Severity: medium. Source: `.planning/audits/drift-2026-12-28.md` D6, checked at `a953817`.

## Evidence

- No `.github/` now or in any branch's history. Tests, build and the config-surface check are tied only to `prepublishOnly` (`package.json`).
- Five later versions (0.8.0 to 0.10.0) were released as git tags or commits, a route that does not trigger that gate.
- `tsconfig.json` excludes `test`, so tests are never type-checked (G6). G1 and G6 have been open since 2026-12-22.

## Do

Add a workflow on push and tag: `npm run build`, `npm test`, `npm run check:config-surface`, and a type-check that covers `test/`.
