# Small stale claims in the README, package.json and comments

Severity: low. Source: `.planning/audits/drift-2026-12-28.md` D10, checked at `a953817`.

## Evidence

- API table (`README.md:60` on) omits `convertXlsx`, `convertPptx`, `findScriptLeaksSync` and `warmLeakLint`. The test at `test/coverage-gap-2026-12-22.test.ts:61` only checks README → exports, so it cannot see this. `s2tConvertLineSync` and `t2sConvertLineSync` are shown without `opts`.
- `package.json:11` and `src/index.ts:32` list file formats without xlsx and pptx (added in 0.7.0).
- Sizes: t2s is given as ~22 KB (`README.md:9`, `src/convert.ts:7`, `:221`). Since 0.8.1 it also loads `TSCharacters`: about 39 KB gzipped in total.
- `src/convert.ts:105-106` says an s2t caller never pays for the t2s tables. `s2tConvertLines` and `warmScript('zh-Hant')` load both.
- `src/convert.ts:230` dates the residual pass 0.8.0; it arrived in 0.8.1 (`c32e8ee`).
- Two doc comments are attached to nothing: `src/convert.ts:172-179` (`isChineseLine` moved to options) and `src/protect.ts:97-108` (belongs to `normalizeZheT2s`).
- Four `eslint-disable` comments (`src/convert.ts:51`, `:53`, `:56`, `src/opencc.ts:96`), but the repo has no ESLint.

## Do

Correct each one, in both READMEs. Add the reverse check (exports → README).
