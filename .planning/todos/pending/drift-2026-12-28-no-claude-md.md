# The repo has no CLAUDE.md, so its rules reach no agent automatically

Severity: medium. Source: `.planning/audits/drift-2026-12-28.md` D9, checked at `a953817`.

## Evidence

- `git ls-files` has no `CLAUDE.md` or `AGENTS.md`. The binding rules sit in README prose: the block list lives only in `PROTECTED_WORDS` (`README.md:220`), and leaks are fixed here, never per app (`README.md:171`).
- Working knowledge sits in dated audits: run tests with `--dir test`, green does not mean bug-free, and the engine-mocking order.

## Do

Write a short `CLAUDE.md`: test and build commands, the `it.fails` convention, the block-list and fix-route rules, release steps (tag plus npm), the integration branch (`main`), and a link to the latest audits.
