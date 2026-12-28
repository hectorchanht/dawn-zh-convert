# Internal labels are back in the public package after 0.2.1 removed them

Severity: low. Source: `.planning/audits/drift-2026-12-28.md` D12, checked at `a953817`.

## Evidence

- `a673971` (0.2.1) rewrote every internal reference in shipped comments and README. Since then: `conv-458` (`src/options.ts:1`), `conv-688` (`src/hack.ts:1`), "W3 corpus" (`src/protect.ts:122`, `:127`), "per Hector" (`src/detect.ts:29`), "Playbook §E" (`src/leak.ts:3`, `README.en.md:148`).
- The package is public (`publishConfig.access`), and nothing checks for this.

## Do

Decide whether the 0.2.1 rule still holds. If yes, reword and add a small test; if no, say so in `CLAUDE.md`.
