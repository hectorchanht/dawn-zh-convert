# 25 known bugs are pinned in tests but none was ever filed as work

Severity: high. Source: `.planning/audits/drift-2026-12-28.md` D3, checked at `a953817`.

## Evidence

- Open bugs per coverage pass: 5 (12-14), 12 (12-21), 21 (12-22), 25 (12-28). Only B3 and B9 have been fixed (`.planning/audits/coverage-2026-12-28.md`).
- `.planning/todos/pending/` was empty until this audit, and `it.fails` keeps the suite green, so nothing prompts a fix.
- Some contradict the README outright: `lockScriptSync` throws when `guard` throws (B17; "never throws", `README.md:64`), and 塔吉克斯坦 → 塔吉克斯坦斯坦 (B15; "no-op", `README.md:67`). Both reproduced today on the built package.

## Do

Fix in this order, flipping each `it.fails`: data loss (B1, B2, B4, B5, B6, B16), wrong text (B14, B15, B19, B21), never-throw (B17, B18), then the rest. B13 and the lint bugs B10-B12 and B20 have their own todos. Until then, qualify the two README promises.
