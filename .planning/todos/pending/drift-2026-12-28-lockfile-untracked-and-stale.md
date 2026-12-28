# package-lock.json is neither committed nor ignored, and says 0.8.1

Severity: low. Source: `.planning/audits/drift-2026-12-28.md` D11, checked at `a953817`.

## Evidence

- `git status` in the main checkout shows it untracked; its `version` is 0.8.1 while `package.json` says 0.10.0. `.gitignore` does not mention it.
- Each clone therefore resolves its own dev and runtime versions (`fflate` and `opencc-js` are caret ranges), and the dictionary ratchets in the tests depend on `opencc-js` data.

## Do

Refresh and commit it (needed for `npm ci` in the CI todo).
