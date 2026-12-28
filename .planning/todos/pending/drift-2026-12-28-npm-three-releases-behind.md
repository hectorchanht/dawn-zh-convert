# npm serves 0.7.0, the README documents 0.10.0

Severity: high. Source: `.planning/audits/drift-2026-12-28.md` D2, checked at `a953817`.

## Evidence

- `npm view @dawn-studio/zh-convert version` → 0.7.0 (last modified 2026-11-28). `package.json` says 0.10.0.
- The 0.7.0 tarball has no `leak.js`, `hack.js`, `options.js` or `cli.js`, so after `npm i` (`README.md:18`) the lint, the `DEFAULT_*` exports and the CLI are missing.
- `npx zh-leak-lint` (`README.md:161`) resolves a package name nobody owns on npm (404) unless the package is already installed. Anyone could register it.
- Known since 2026-12-22 as G2; one more release (0.10.0) has been tagged since. 0.9.0 has no git tag; 0.8.0, 0.8.1, 0.8.2 and 0.10.0 do.

## Do

Publish the current version, or document the GitHub tag install. In both READMEs use `npx -p @dawn-studio/zh-convert zh-leak-lint`.
