# Seven bugs found by the 2027-01-01 coverage pass (B28-B34)

Severity: high (B28, B29, B31, B32), medium (B30, B33, B34). Source: `.planning/audits/coverage-2027-01-01.md`.

## Evidence

Each is pinned as `it.fails` in `test/coverage-burn-2027-01-01.test.ts`.

## Do

- B28: restore protected words after `postProcess`, not before (`convertCore` in `src/convert.ts`, `pipeline` in `src/opencc.ts`). The built-in 占 still needs 占有 → 佔有, so only the caller's own words should be held back.
- B29, B30: `normalizeZhanS2t` and `ZHE_KEEP_COMPOUNDS` in `src/protect.ts`.
- B31: apply the guard to the whole block or paragraph, not each text node (`src/file.ts`).
- B32: convert `tableColumn` names together with the header cells (`src/file.ts`).
- B33: break lines at `td`, `th`, `option`, `label` and `button` in `htmlToText` (`src/cli.ts`).
- B34: needs a serialiser that does not pass through a JS object; consider it with B5, B6 and B16.

Flip each `it.fails` to `it` with its fix.
