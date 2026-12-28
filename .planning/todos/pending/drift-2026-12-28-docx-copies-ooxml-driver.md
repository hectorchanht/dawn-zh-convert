# `convertDocx` is a copy of the shared OOXML driver, and has drifted from it

Severity: medium. Source: `.planning/audits/drift-2026-12-28.md` D8, checked at `a953817`.

## Evidence

- dup-sweep: `src/file.ts:441 ≡ src/file.ts:524`, 11 lines. `convertOoxml` is documented as the shared driver, but only xlsx and pptx use it.
- The copies already differ: the docx title in `docProps/core.xml` is not converted, while xlsx and pptx titles are (`src/file.ts:457`).
- Smaller, below the sweep's threshold: `decodeEntities` (`src/cli.ts:27`) and `unescapeXml` (`src/file.ts:380`) are two versions of one entity decoder.

## Do

Make `convertDocx` call `convertOoxml(data, DOCX_TEXT_PART, WT_RE, …)` and drop `convertDocxPart`. This starts converting docx titles: update `README.md:84` and add a test. Share one entity decoder.
