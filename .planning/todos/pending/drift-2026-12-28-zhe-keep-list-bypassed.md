# t2s damages 10 of the words on its own 著 keep list

Severity: high. Source: `.planning/audits/drift-2026-12-28.md` D1, checked at `a953817`.

## Evidence

- `src/protect.ts:88-93` lists 著 words that must never become 着. `normalizeZheT2s` checks it after the engine has run, and tongwen has by then already changed the 著.
- Measured on the built package with the default engine: 著称 著录 编著 译著 专著 论著 遗著 著书 著译 all come out with 着, and so does Traditional 著譯. The other 20 entries are fine; the OpenCC engine damages none.
- `README.md:67` and `README.en.md:67` promise a no-op on Simplified input. Bug B13 pinned 7 of these words; 译著, 著译 and 著譯 are new.

## Do

Repair or shield the keep-list words around the engine call, not only after it. Run every entry of `ZHE_KEEP_COMPOUNDS` through both engines in a test, the way `test/block-list.test.ts` does for `PROTECTED_WORDS`. Flip the B13 `it.fails`.
