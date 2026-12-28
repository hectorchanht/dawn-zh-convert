# README says every exported default is frozen; three tables are not

Severity: medium. Source: `.planning/audits/drift-2026-12-28.md` D7, checked at `a953817`.

## Evidence

- `README.md:175` and `README.en.md:175` make the claim. `Object.isFrozen` is false for `T2S_PHRASE_CORRECTIONS` (`src/protect.ts:117`), `OPENCC_CONFIGS` (`src/opencc.ts:74`) and `SUPPORTED_FILE_FORMATS` (`src/file.ts:85`).
- It matters: `T2S_PHRASE_CORRECTIONS['头发'] = 'X'` in one caller makes `lockScriptSync('頭髮', 'zh-Hans')` return `X` for the whole process.

## Do

Freeze the three (and the config entries). Extend the frozen check in `test/options.test.ts` to every exported table.
