# `npm test` in the main checkout runs every worktree's old tests

Severity: medium. Source: `.planning/audits/drift-2026-12-28.md` D5, checked at `a953817`.

## Evidence

- There is no vitest config. In the main checkout `npx vitest run` gives 72 files / 1893 tests; `npx vitest run --dir test` gives 14 / 383.
- It was 1027 against 283 on 2026-12-22 (G9), and grows with each worktree under `.claude/worktrees/`.
- `prepublishOnly` (`package.json`) runs `npm test`, so a stale worktree can block a release.

## Do

Add `vitest.config.ts` with `include: ['test/**/*.test.ts']`. Consider ignoring `.claude/` in `.gitignore`: it shows as untracked.
