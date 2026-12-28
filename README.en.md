# @dawn-studio/zh-convert

**[繁體中文](README.md) | [English](README.en.md)**

Chinese script conversion for Dawn Studio apps: **Simplified ⇄ Traditional** (phrase-aware, idempotent), lazy-loaded, never-throw. Extracted from OpenMusic's battle-tested `zh-convert` + `i18n/detect` modules.

Default engine: [`tongwen-core`](https://www.npmjs.com/package/tongwen-core) + [`tongwen-dict`](https://www.npmjs.com/package/tongwen-dict) (both MIT) — declared as real dependencies, installed automatically. Since 0.5.0 there is also an **opt-in OpenCC engine** (config-based, see below). This package adds the house layer:

- **Lazy, memoized dict loads** via dynamic `import()` — the ~72 KB s2t / ~22 KB t2s tables stay out of the initial bundle, fetched at most once.
- **Synchronous handles** (`s2tConvertLineSync`, `t2sConvertLineSync`) published once warm — no-flash first renders.
- **Idempotent s2t merge** — tongwen's s2t phrase table is keyed on Simplified, so direct s2t of an already-Traditional 周杰倫 misses the phrase and per-char maps 杰 → 傑 (→ 周傑倫). The merge folds to Simplified first, then per code point keeps the source spelling wherever t2s changed the char.
- **Never-throw** — any import/build/convert failure degrades to identity, never a throw.
- **Japanese guard** — the kana/hangul-first classifier means Japanese lines (kana present) are never wrongly Traditionalized.

## Install

```bash
npm i @dawn-studio/zh-convert
```

## Quick start

```ts
import {
  lockScriptSync,   // force one line into a script — the entry point most apps want
  warmScript,       // await dict builds so the first render doesn't flash
  s2tConvertLines,  // batch Simplified → Traditional (position-aligned)
  t2sConvertLines,  // batch Traditional → Simplified
  isChineseLine,    // predicate: safe to convert offline?
  detectLang,       // pure classifier: en | zh-Hant | zh-Hans | ja | ko
  shouldTranslate,  // per-text-unit "should this be translated?" decision
} from '@dawn-studio/zh-convert';

// 1. Warm early (e.g. app boot) when the target is Traditional:
await warmScript('zh-Hant');

// 2. Force any upstream text into the user's script — Chinese only, everything
//    else passes through untouched, never throws, never returns null:
lockScriptSync('周杰伦', 'zh-Hant'); // → '周杰倫'
lockScriptSync('周杰倫', 'zh-Hant'); // → '周杰倫' (idempotent — source spelling kept)
lockScriptSync('こんにちは', 'zh-Hant'); // → 'こんにちは' (Japanese untouched)
```

Batch conversion (lyrics, search results):

```ts
await s2tConvertLines(['头发', '', '简体中文']); // → ['頭髮', '', '簡體中文']
await t2sConvertLines(['止戰之殤']);              // → ['止战之殇']
```

No-flash sync path for render loops — returns `null` until warm:

```ts
import { warmS2T, s2tConvertLineSync } from '@dawn-studio/zh-convert';
warmS2T(); // fire-and-forget at boot
// ... in render:
const text = s2tConvertLineSync(name) ?? name;
```

## API

| Export | Description |
|---|---|
| `lockScriptSync(text, target, opts?)` | Force one line into `'zh-Hant'`/`'zh-Hans'`. Never throws, never null. **Use this.** |
| `warmScript(target)` | Await the dict build(s) a lock target needs. Never rejects. |
| `s2tConvertLines(lines, opts?)` | Batch s2t, position-aligned, blanks preserved. |
| `t2sConvertLines(lines, opts?)` | Batch t2s, position-aligned. No-op on already-Simplified input. |
| `s2tConvertLineSync(text)` | Sync s2t (idempotent merge). `null` until warm. Gate on `isChineseLine` first. |
| `t2sConvertLineSync(text)` | Sync t2s. `null` until warm. |
| `warmS2T()` / `warmT2S()` | Fire-and-forget warmers. |
| `isChineseLine(text)` | `true` only for detected Chinese — kana/hangul lines return `false`. |
| `detectLang(text, opts?)` | Pure classifier → `'en' \| 'zh-Hant' \| 'zh-Hans' \| 'ja' \| 'ko'`. Kana/hangul win over Han; ambiguous Han → `opts.ambiguous` (default `'zh-Hant'`). |
| `shouldTranslate(text, target, whitelist)` | Per-unit translation decision; Chinese targets always route through the converter (detection is unreliable on the small char-set). |
| `convertWithConfig(text, config, opts?)` | **OpenCC path.** Async config-based conversion (per-line guard + protection). Never throws — identity on failure. |
| `convertWithConfigSync(text, config, opts?)` | **OpenCC path.** Sync conversion once warm; `null` while cold. No guard — gate first. |
| `warmConfig(config)` | **OpenCC path.** Await a config's lazy build. Never rejects. |
| `isConfigWarm(config)` | **OpenCC path.** Whether a config's sync handle is ready. |
| `OPENCC_CONFIGS` / `openccConfig(name)` | **OpenCC path.** The preset config table / lookup (unknown names fall back to `s2t`). |
| `convertFile(data, filename, target, opts?)` | **File path (0.6.0+).** Whole-file conversion dispatched by extension — see below. Same kind out as in (string/bytes). Unsupported/corrupt → input unchanged. |
| `convertPlainText(text, target, opts?)` | **File path.** Whole plain-text document (txt/md/csv/lrc), line-wise. |
| `convertSubtitleText(text, format, target, opts?)` | **File path.** Subtitle content (srt/vtt/ass/ssa); ASS `{...}` override blocks protected. |
| `convertHtml(html, target, opts?)` | **File path.** HTML text nodes only — tags, attributes, comments, `<script>`/`<style>` verbatim. |
| `convertJsonText(json, target, opts?)` | **File path.** JSON string values (keys opt-in via `convertJsonKeys`); order + detected indent preserved. |
| `convertDocx(bytes, target, opts?)` | **File path.** DOCX `<w:t>` text in document/header/footer/note parts; rest byte-identical. |
| `convertEpub(bytes, target, opts?)` | **File path.** EPUB XHTML text + OPF/NCX metadata; `mimetype` stays first + stored. |
| `fileFormatOf(filename)` / `SUPPORTED_FILE_FORMATS` | **File path.** Extension → format lookup (null when unsupported) / the supported-format list. |

## File-level conversion (0.6.0+) — files in, files out

The line API made every consumer hand-roll file plumbing (the zhconvert SaaS grew a private jszip + iconv-lite stack just for uploads). Since 0.6.0 the library takes whole files — the universality pattern of [KnifeLemon/Filee](https://github.com/KnifeLemon/Filee) (MIT; a 263-format offline file converter), implemented with JS-native plumbing because Filee itself is a .NET desktop app and this package runs in browsers, on the edge and in Node. The conversion **engine is unchanged** — files are converted through `s2tConvertLines`/`t2sConvertLines`, so phrase quality, idempotency, protected words, the Japanese guard and never-throw all carry over.

```ts
import { convertFile, fileFormatOf } from '@dawn-studio/zh-convert';

if (fileFormatOf(file.name)) {
  const out = await convertFile(await file.text(), file.name, 'zh-Hant'); // string formats
  const outBytes = await convertFile(new Uint8Array(await file.arrayBuffer()), 'book.epub', 'zh-Hans');
}
```

Supported: `txt md csv lrc` (line-wise) · `srt vtt ass ssa` (subtitle text; ASS override blocks protected) · `html htm xhtml` (text nodes only) · `json` (string values; keys with `convertJsonKeys: true`) · `docx` (`<w:t>` runs) · `xlsx` (`<t>` runs in sharedStrings + worksheet inline strings, + docProps) · `pptx` (`<a:t>` runs in slides/notes/layouts/masters, + docProps) · `epub` (XHTML + OPF/NCX). **PDF is deliberately unsupported** — faithful PDF text rewrite needs a native engine (Filee delegates it to PDFium-class engines); there is no honest pure-JS equivalent, so `fileFormatOf('x.pdf')` is `null` and `convertFile` returns PDFs unchanged. Known ceilings: OOXML text split across runs converts per run (a phrase spanning a run boundary converts per-char); HTML entity-encoded Han (`&#x6F22;`) is ASCII and is not decoded; JSON re-serialisation normalises number spellings. Zip plumbing is [`fflate`](https://www.npmjs.com/package/fflate) (MIT, zero-dependency), dynamically imported — string-only callers never download it.

## OpenCC engine (0.5.0+) — config-based conversion

Modelled on [OpenCC](https://github.com/byvoid/opencc)'s preset **config** system — the same config names as upstream OpenCC and the [online converter](https://opencc.js.org/converter?config=s2t) (`?config=s2t`). Implemented with [`opencc-js`](https://www.npmjs.com/package/opencc-js) (the pure-JavaScript port of OpenCC; dictionaries derived from OpenCC data, MIT AND Apache-2.0) — **not** the official `opencc` npm package, which is a native addon and cannot run in browsers or on the edge.

```ts
import { convertWithConfig, convertWithConfigSync, warmConfig, OPENCC_CONFIGS } from '@dawn-studio/zh-convert';

await convertWithConfig('鼠标', 's2twp');        // → '滑鼠' (Taiwan phrases)
await convertWithConfig('軟體', 'tw2sp');        // → '软件' (Mainland phrases)
await warmConfig('s2t');                          // warm the sync handle…
convertWithConfigSync('汉字', 's2t');             // → '漢字' (null while cold)
```

Or route the existing APIs through OpenCC with `ConvertOptions`:

```ts
await s2tConvertLines(['鼠标'], { engine: 'opencc', config: 's2twp' }); // → ['滑鼠']
lockScriptSync('汉字', 'zh-Hant', { engine: 'opencc' }); // sync handle — warmConfig('s2t') first; cold → identity
```

The default engine stays `tongwen`; OpenCC is strictly opt-in. The OpenCC path keeps every house guarantee: lazy per-config loading (dynamic `import()`, never in the initial bundle), never-throw identity fallback, the same Chinese-only guard, and `PROTECTED_WORDS` protection (占 never becomes 佔 on OpenCC paths either; 占有→佔有 still works).

### Config table (upstream OpenCC names ↔ opencc-js locales)

Rough script-lock equivalents: `zh-Hant` ≈ `s2t`, `zh-Hans` ≈ `t2s` — the regional configs (`s2tw`, `s2hk`, …) additionally normalize regional variants/phrases, which the script lock deliberately does not do.

| config | from → to | meaning |
|---|---|---|
| `s2t` | cn → t | Simplified → Traditional (OpenCC standard) |
| `t2s` | t → cn | Traditional (OpenCC standard) → Simplified |
| `s2tw` | cn → tw | Simplified → Traditional (Taiwan standard) |
| `tw2s` | tw → cn | Traditional (Taiwan) → Simplified |
| `s2hk` | cn → hk | Simplified → Traditional (Hong Kong standard) |
| `hk2s` | hk → cn | Traditional (Hong Kong) → Simplified |
| `s2twp` | cn → twp | Simplified → Traditional (Taiwan, with Taiwan phrases: 鼠标→滑鼠, 软件→軟體) |
| `tw2sp` | twp → cn | Traditional (Taiwan) → Simplified (with Mainland phrases: 軟體→软件) |
| `t2tw` | t → tw | Traditional (OpenCC standard) → Traditional (Taiwan) |
| `tw2t` | tw → t | Traditional (Taiwan) → Traditional (OpenCC standard) |
| `t2hk` | t → hk | Traditional (OpenCC standard) → Traditional (Hong Kong) |
| `hk2t` | hk → t | Traditional (Hong Kong) → Traditional (OpenCC standard) |
| `s2hkp` | cn → hkp | Simplified → Traditional (Hong Kong, with Hong Kong phrases) |
| `hk2sp` | hkp → cn | Traditional (Hong Kong) → Simplified (with Mainland phrases; upstream: still developing) |

## Script-leak lint (0.8.0+) — the check on the display layer

Dawn rule (Playbook §E): an app renders every string **pre-converted once into the UI-selected script** (zht → `zh-Hant`, zhs → `zh-Hans`) — no per-surface ad-hoc conversion, no surface that ignores the UI locale. The leak lint is the automated check on that rule: Simplified-only characters in a `zh-Hant` UI fail, Traditional-only characters in a `zh-Hans` UI fail.

```ts
import { findScriptLeaks, formatScriptLeaks } from '@dawn-studio/zh-convert';

const leaks = await findScriptLeaks(renderedText, 'zh-Hant');
// [{ char: '盘', expected: '盤', index: 3, line: 1, context: '八字命盘' }]
if (leaks.length) throw new Error(formatScriptLeaks(leaks, 'home page'));
```

CLI — files or live URLs; the UI script comes from `<html lang>` (`--script` to force it):

```bash
npx zh-leak-lint https://example.app/ ./dist/index.html
npx zh-leak-lint --script zh-Hans ./fixtures/zhs-strings.txt
```

Exit 0 = clean, 1 = any leak or any unreadable input, 2 = usage. A page whose `<html lang>` names no script is reported `skip`, never `ok`.

- **Character level.** A leak is a character OpenCC's `STCharacters` (`TSCharacters` for zh-Hans) maps to a different form, minus `SHARED_HANZI` — characters that are normal in both scripts (里 公里, 台 台灣, 占 占卜, 凶 吉凶, 乾 乾坤). Kana/hangul lines are skipped (国 in Japanese is not a leak).
- **Not never-throw.** It is a test tool: `findScriptLeaks` rejects if its tables cannot load — a gate must not pass blind.
- **Endonym rule.** Text inside an element whose `lang` names the other script is exempt (a language picker's `<button lang="zh-Hans">简</button>` on a 繁 page). Mark endonyms with `lang`; nothing else is exempt.
- **Residual t2s pass (0.8.1).** The default t2s converter now finishes with OpenCC's `TSCharacters` for variants tongwen's table lacks (牀 → 床, 峯 → 峰); targets outside the CJK basic block are never applied (Cantonese 嗰 stays).
- **Fix route.** A false positive or a missed leak is fixed in this package (`SHARED_HANZI` or the converter corpus, with a test) — never a per-app table or a third-party converter.

## Options

Every setting is an option and every default is exported as a frozen object the
code itself reads — read or spread it instead of copying literals:

```ts
import { DEFAULT_CONVERT_OPTIONS, lockScriptSync, type ConvertOptions } from '@dawn-studio/zh-convert';

lockScriptSync('こんにちは世界', 'zh-Hant');                                  // → unchanged (default guard)
lockScriptSync('简体', 'zh-Hant', { guard: () => true });                     // → '簡體' (allow all)
lockScriptSync('混合著', 'zh-Hans', { normalizers: { zhe: false } });          // → engine output, 著 kept
await t2sConvertLines(['訊息'], { phraseCorrections: { 讯息: '信息' } });     // → ['信息']
const opts: ConvertOptions = { ...DEFAULT_CONVERT_OPTIONS, includeBuiltinProtected: false };
```

### ConvertOptions (defaults in `DEFAULT_CONVERT_OPTIONS`)

`lockScriptSync`, `s2tConvertLines`, `t2sConvertLines`, `convertWithConfig(Sync)` and
every file converter accept it. Both engines (tongwen and OpenCC) honour every key.

| option | type | default | why |
|---|---|---|---|
| `guard` | `(text: string) => boolean` | `isChineseLine` | Rejected lines pass through untouched. The default is the kana/hangul-first classifier — right for mixed-language text; a pure-kanji Japanese line still converts, so override it for stricter screening. |
| `protectedWords` | `readonly string[]` | `[]` | Extra words shielded from conversion in every direction, added to `PROTECTED_WORDS`. |
| `includeBuiltinProtected` | `boolean` | `true` | Keep the built-in `PROTECTED_WORDS` (`占`, so divination 占卜/占卦 never becomes 佔). `false` protects only your `protectedWords` — for a corpus where 占 → 佔 is wanted. |
| `phraseCorrections` | `Record<string, string>` | `{}` | Extra whole-phrase fixes `{ wrong: right }` applied to t2s output, merged over `T2S_PHRASE_CORRECTIONS` (same key → yours wins). For house terms tongwen gets wrong. |
| `includeBuiltinPhraseCorrections` | `boolean` | `true` | Keep the built-in `T2S_PHRASE_CORRECTIONS` (显着→显著, 夥伴→伙伴, 计画→计划, 透过计划→通过计划). `false` applies only yours. |
| `normalizers` | `{ zhe?: boolean; zhan?: boolean }` | `{ zhe: true, zhan: true }` | House normalizers after conversion. `zhe` (t2s): durative 著 → 着 outside 著名/顯著/… keep-compounds. `zhan` (s2t): stale 佔卜/佔卦 → 占, and 占有 → 佔有. Turn one off to get the raw engine output. |
| `engine` | `'tongwen' \| 'opencc'` | `'tongwen'` | Conversion engine. `'opencc'` routes the async batch converters directly; `lockScriptSync` uses the warm OpenCC sync handle (cold → identity). |
| `config` | `OpenCCConfigName` | `'s2t'` / `'t2s'` per entry point | OpenCC config name; only used when `engine: 'opencc'`. Not in the defaults object because it depends on direction. |

### FileConvertOptions (defaults in `DEFAULT_FILE_CONVERT_OPTIONS`)

Every `ConvertOptions` key, plus:

| option | type | default | why |
|---|---|---|---|
| `convertJsonKeys` | `boolean` | `false` | JSON only: also convert object keys. Off because keys are usually programmatic identifiers. |

### detectLang(text, opts?) (defaults in `DEFAULT_DETECT_OPTIONS`)

| option | type | default | why |
|---|---|---|---|
| `ambiguous` | `'zh-Hant' \| 'zh-Hans'` | `'zh-Hant'` | Answer for Han text with both or neither script signal (e.g. 中文). Traditional by default (house display script); set `'zh-Hans'` for a Simplified-first corpus. A clear signal always wins. |

### The block list

Words that no conversion may change, in any direction, live only in `PROTECTED_WORDS` (`src/protect.ts`). An app must not
patch text after conversion or keep its own list. To protect a word: add it to that array, release, bump the app's
version. `test/block-list.test.ts` runs every entry through every engine and direction by itself.

`findConversionHacks(source)` (0.10.0+) checks app source for such patches: `.replace('佔', '占')`, `{ 佔: '占' }`,
`protectedWords: ['占']`, private-use characters that hide text. It returns `[{ kind, line, text }]`; empty = clean.
`protectedWords` typed by a user are fine.

Data tables are exported too: `PROTECTED_WORDS`, `T2S_PHRASE_CORRECTIONS`, `SHARED_HANZI`, `OPENCC_CONFIGS`.

## Notes

- Engines & attribution: the tongwen dictionaries are MIT (tongwen-core/tongwen-dict); the OpenCC dictionaries come from OpenCC data via opencc-js (opencc-js is MIT AND Apache-2.0; OpenCC data is Apache-2.0). This package itself is Apache-2.0.
- s2t and t2s dicts are built **separately** — a t2s-only caller never downloads s2t's 148 KB phrase table.
- Deep-imports `tongwen-core/esm/*` (not the top-level index): the index eval-time references the DOM global `NodeFilter` and throws where there is no DOM.
- Known ceiling of the default guard: a Japanese line with **zero kana** (pure kanji) detects as Chinese and will be converted. Override `guard` if your corpus needs stricter screening.

## License

Apache-2.0
