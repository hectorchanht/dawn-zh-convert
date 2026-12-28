# The leak lint parses HTML with regexes and passes pages it did not read

Severity: medium. Source: `.planning/audits/drift-2026-12-28.md` D4, checked at `a953817`.

## Evidence

- `src/cli.ts:48`, `:56`, `:63` and `:78` match only double-quoted attributes. `lang='zh-Hant'` skips the page with exit 0 (B11), single-quoted `alt` / `aria-label` (B10) and `<input value>` (B20) are not read, and nested endonyms break (B12).
- That is four bugs with one cause, in a tool whose header says a failure is "never a silent pass".
- `src/file.ts` already has a quote-aware tokenizer (`splitMarkup`), so the repo has two HTML readers.

## Do

Reuse a vetted parser (`htmlparser2` or `parse5`) in the CLI, or at least share `splitMarkup`. Flip B10, B11, B12 and B20.
