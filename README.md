# @dawn-studio/zh-convert

**[繁體中文](README.md) | [English](README.en.md)**

供 Dawn Studio app 使用的中文字體轉換：**簡體 ⇄ 繁體**（識別詞組、idempotent），lazy-loaded，never-throw。抽取自 OpenMusic 久經實戰的 `zh-convert` + `i18n/detect` module。

預設引擎：[`tongwen-core`](https://www.npmjs.com/package/tongwen-core) + [`tongwen-dict`](https://www.npmjs.com/package/tongwen-dict)（均為 MIT），宣告為正式 dependency，會自動安裝。自 0.5.0 起，另有**須主動選用的 OpenCC 引擎**（以 config 為本，見下文）。本 package 在其上加入自家一層：

- **Lazy、memoized 字典載入**，經動態 `import()`：約 72 KB 的 s2t／約 22 KB 的 t2s table 不進入初始 bundle，最多只下載一次。
- **同步 handle**（`s2tConvertLineSync`、`t2sConvertLineSync`），warm 後即可使用，首次 render 不閃動。
- **Idempotent s2t merge**：tongwen 的 s2t 詞組 table 以簡體為 key，故對本已是繁體的 周杰倫 直接作 s2t，會錯過該詞組，逐字對應又把 杰 → 傑（→ 周傑倫）。此 merge 先折疊為簡體，再逐個 code point 處理：凡 t2s 曾改動的字，均保留來源寫法。
- **Never-throw**：任何 import／build／轉換失敗均降級為 identity，絕不 throw。
- **日文 guard**：classifier 先判 kana/hangul，故日文行（含 kana）絕不會被誤轉為繁體。

## 安裝

```bash
npm i @dawn-studio/zh-convert
```

## 快速開始

```ts
import {
  lockScriptSync,   // 將一行強制轉為指定字體；大部分 app 只需此 entry point
  warmScript,       // 等待字典 build，首次 render 不閃動
  s2tConvertLines,  // 批次 簡體 → 繁體（位置對齊）
  t2sConvertLines,  // 批次 繁體 → 簡體
  isChineseLine,    // predicate：可否安全作離線轉換？
  detectLang,       // 純 classifier：en | zh-Hant | zh-Hans | ja | ko
  shouldTranslate,  // 逐文字單位決定「應否翻譯」
} from '@dawn-studio/zh-convert';

// 1. target 為繁體時，及早 warm（例如 app 啟動時）：
await warmScript('zh-Hant');

// 2. 將任何上游文字強制轉為使用者的字體；只處理中文，其餘
//    原樣通過，絕不 throw，絕不回傳 null：
lockScriptSync('周杰伦', 'zh-Hant'); // → '周杰倫'
lockScriptSync('周杰倫', 'zh-Hant'); // → '周杰倫' （idempotent，保留來源寫法）
lockScriptSync('こんにちは', 'zh-Hant'); // → 'こんにちは' （日文不變）
```

批次轉換（歌詞、搜尋結果）：

```ts
await s2tConvertLines(['头发', '', '简体中文']); // → ['頭髮', '', '簡體中文']
await t2sConvertLines(['止戰之殤']);              // → ['止战之殇']
```

供 render loop 使用、不閃動的同步路徑；warm 之前回傳 `null`：

```ts
import { warmS2T, s2tConvertLineSync } from '@dawn-studio/zh-convert';
warmS2T(); // 啟動時 fire-and-forget
// ... render 之內：
const text = s2tConvertLineSync(name) ?? name;
```

## API

| 匯出 | 說明 |
|---|---|
| `lockScriptSync(text, target, opts?)` | 將一行強制轉為 `'zh-Hant'`/`'zh-Hans'`。絕不 throw，絕不回傳 null。**請用此函式。** |
| `warmScript(target)` | 等待 lock target 所需的字典 build 完成。絕不 reject。 |
| `s2tConvertLines(lines, opts?)` | 批次 s2t，位置對齊，保留空行。 |
| `t2sConvertLines(lines, opts?)` | 批次 t2s，位置對齊。輸入本已是簡體時為 no-op。 |
| `s2tConvertLineSync(text)` | 同步 s2t（idempotent merge）。warm 之前為 `null`。須先以 `isChineseLine` 把關。 |
| `t2sConvertLineSync(text)` | 同步 t2s。warm 之前為 `null`。 |
| `warmS2T()` / `warmT2S()` | Fire-and-forget 的 warmer。 |
| `isChineseLine(text)` | 只有偵測為中文才回傳 `true`；kana/hangul 行回傳 `false`。 |
| `detectLang(text, opts?)` | 純 classifier → `'en' \| 'zh-Hant' \| 'zh-Hans' \| 'ja' \| 'ko'`。Kana/hangul 優先於漢字；無法判別的漢字 → `opts.ambiguous`（預設 `'zh-Hant'`）。 |
| `shouldTranslate(text, target, whitelist)` | 逐單位決定是否翻譯；中文 target 一律經 converter 處理（字數少時，偵測並不可靠）。 |
| `convertWithConfig(text, config, opts?)` | **OpenCC 路徑。** 以 config 為本的非同步轉換（逐行 guard + 保護）。絕不 throw，失敗時為 identity。 |
| `convertWithConfigSync(text, config, opts?)` | **OpenCC 路徑。** warm 後可同步轉換；cold 時為 `null`。無 guard，須先自行把關。 |
| `warmConfig(config)` | **OpenCC 路徑。** 等待某 config 的 lazy build。絕不 reject。 |
| `isConfigWarm(config)` | **OpenCC 路徑。** 某 config 的同步 handle 是否就緒。 |
| `OPENCC_CONFIGS` / `openccConfig(name)` | **OpenCC 路徑。** 預設 config table／查詢（未知名稱 fallback 至 `s2t`）。 |
| `convertFile(data, filename, target, opts?)` | **檔案路徑（0.6.0+）。** 按副檔名分派的整檔轉換，見下文。輸出與輸入同類（string/bytes）。不支援／已損壞 → 輸入原樣回傳。 |
| `convertPlainText(text, target, opts?)` | **檔案路徑。** 整份純文字文件（txt/md/csv/lrc），逐行處理。 |
| `convertSubtitleText(text, format, target, opts?)` | **檔案路徑。** 字幕內容（srt/vtt/ass/ssa）；ASS `{...}` override block 受保護。 |
| `convertHtml(html, target, opts?)` | **檔案路徑。** 只轉換 HTML text node；tag、attribute、comment、`<script>`/`<style>` 原樣保留。 |
| `convertJsonText(json, target, opts?)` | **檔案路徑。** JSON string value（key 須以 `convertJsonKeys` 主動啟用）；保留次序 + 偵測所得縮排。 |
| `convertDocx(bytes, target, opts?)` | **檔案路徑。** DOCX 的 document/header/footer/note 部分內之 `<w:t>` 文字；其餘 byte-identical。 |
| `convertEpub(bytes, target, opts?)` | **檔案路徑。** EPUB XHTML 文字 + OPF/NCX metadata；`mimetype` 保持在首位 + stored。 |
| `fileFormatOf(filename)` / `SUPPORTED_FILE_FORMATS` | **檔案路徑。** 副檔名 → 格式查詢（不支援時為 null）／支援格式清單。 |

## 檔案層級轉換（0.6.0+）：檔案入，檔案出

逐行 API 迫使每個使用者自行處理檔案（zhconvert SaaS 單為上傳功能，便養出一套私有的 jszip + iconv-lite stack）。自 0.6.0 起，本 library 可接收整個檔案，採用 [KnifeLemon/Filee](https://github.com/KnifeLemon/Filee)（MIT；支援 263 種格式的離線檔案轉換器）的通用模式，但以 JS 原生方式實作，因為 Filee 本身是 .NET 桌面 app，而本 package 於瀏覽器、edge 及 Node 執行。轉換**引擎不變**：檔案經 `s2tConvertLines`/`t2sConvertLines` 轉換，故詞組質素、idempotency、受保護詞、日文 guard 及 never-throw 全部沿用。

```ts
import { convertFile, fileFormatOf } from '@dawn-studio/zh-convert';

if (fileFormatOf(file.name)) {
  const out = await convertFile(await file.text(), file.name, 'zh-Hant'); // string 格式
  const outBytes = await convertFile(new Uint8Array(await file.arrayBuffer()), 'book.epub', 'zh-Hans');
}
```

支援：`txt md csv lrc`（逐行）· `srt vtt ass ssa`（字幕文字；ASS override block 受保護）· `html htm xhtml`（只限 text node）· `json`（string value；設定 `convertJsonKeys: true` 則包括 key）· `docx`（`<w:t>` run）· `xlsx`（sharedStrings 內的 `<t>` run + worksheet inline string，+ docProps）· `pptx`（slides/notes/layouts/masters 內的 `<a:t>` run，+ docProps）· `epub`（XHTML + OPF/NCX）。**刻意不支援 PDF**：忠實改寫 PDF 文字需要 native 引擎（Filee 將其交由 PDFium 級引擎處理），純 JS 並無名副其實的等效方案，故 `fileFormatOf('x.pdf')` 為 `null`，`convertFile` 亦將 PDF 原樣回傳。已知上限：OOXML 文字若分散於多個 run，會逐 run 轉換（跨越 run 邊界的詞組會逐字轉換）；以 HTML entity 編碼的漢字（`&#x6F22;`）屬 ASCII，不會解碼；JSON 重新序列化會統一數字寫法。Zip 處理採用 [`fflate`](https://www.npmjs.com/package/fflate)（MIT，零 dependency），以動態 import 載入，只處理 string 的 caller 絕不會下載它。

## OpenCC 引擎（0.5.0+）：以 config 為本的轉換

仿照 [OpenCC](https://github.com/byvoid/opencc) 的預設 **config** 系統，config 名稱與上游 OpenCC 及[線上轉換器](https://opencc.js.org/converter?config=s2t)（`?config=s2t`）相同。以 [`opencc-js`](https://www.npmjs.com/package/opencc-js) 實作（OpenCC 的純 JavaScript port；字典源自 OpenCC 資料，MIT AND Apache-2.0），**並非**官方 `opencc` npm package；後者為 native addon，無法在瀏覽器或 edge 執行。

```ts
import { convertWithConfig, convertWithConfigSync, warmConfig, OPENCC_CONFIGS } from '@dawn-studio/zh-convert';

await convertWithConfig('鼠标', 's2twp');        // → '滑鼠' （台灣用語）
await convertWithConfig('軟體', 'tw2sp');        // → '软件' （內地用語）
await warmConfig('s2t');                          // warm 同步 handle……
convertWithConfigSync('汉字', 's2t');             // → '漢字' （cold 時為 null）
```

亦可以 `ConvertOptions` 將現有 API 導向 OpenCC：

```ts
await s2tConvertLines(['鼠标'], { engine: 'opencc', config: 's2twp' }); // → ['滑鼠']
lockScriptSync('汉字', 'zh-Hant', { engine: 'opencc' }); // 同步 handle，須先 warmConfig('s2t')；cold → identity
```

預設引擎仍為 `tongwen`；OpenCC 必須主動選用。OpenCC 路徑保留所有自家保證：逐 config lazy 載入（動態 `import()`，絕不進入初始 bundle）、never-throw 的 identity fallback、相同的只限中文 guard，以及 `PROTECTED_WORDS` 保護（在 OpenCC 路徑上，占 同樣絕不變成 佔；占有→佔有 仍然有效）。

### Config table（上游 OpenCC 名稱 ↔ opencc-js locale）

大致等同的 script lock：`zh-Hant` ≈ `s2t`，`zh-Hans` ≈ `t2s`。地區 config（`s2tw`、`s2hk`……）另會統一地區異體字／用語，而 script lock 刻意不作此處理。

| config | 由 → 至 | 意義 |
|---|---|---|
| `s2t` | cn → t | 簡體 → 繁體（OpenCC 標準） |
| `t2s` | t → cn | 繁體（OpenCC 標準）→ 簡體 |
| `s2tw` | cn → tw | 簡體 → 繁體（台灣標準） |
| `tw2s` | tw → cn | 繁體（台灣）→ 簡體 |
| `s2hk` | cn → hk | 簡體 → 繁體（香港標準） |
| `hk2s` | hk → cn | 繁體（香港）→ 簡體 |
| `s2twp` | cn → twp | 簡體 → 繁體（台灣，採用台灣用語：鼠标→滑鼠，软件→軟體） |
| `tw2sp` | twp → cn | 繁體（台灣）→ 簡體（採用內地用語：軟體→软件） |
| `t2tw` | t → tw | 繁體（OpenCC 標準）→ 繁體（台灣） |
| `tw2t` | tw → t | 繁體（台灣）→ 繁體（OpenCC 標準） |
| `t2hk` | t → hk | 繁體（OpenCC 標準）→ 繁體（香港） |
| `hk2t` | hk → t | 繁體（香港）→ 繁體（OpenCC 標準） |
| `s2hkp` | cn → hkp | 簡體 → 繁體（香港，採用香港用語） |
| `hk2sp` | hkp → cn | 繁體（香港）→ 簡體（採用內地用語；上游仍在開發） |

## Script-leak lint（0.8.0+）：顯示層的檢查

Dawn 規則（Playbook §E）：app 所 render 的每個 string，均須**預先轉換一次，成為 UI 所選字體**（zht → `zh-Hant`，zhs → `zh-Hans`）；不可逐個畫面臨時轉換，亦不可有畫面忽略 UI locale。leak lint 即為此規則的自動檢查：`zh-Hant` UI 出現簡體專用字即 fail，`zh-Hans` UI 出現繁體專用字亦 fail。

```ts
import { findScriptLeaks, formatScriptLeaks } from '@dawn-studio/zh-convert';

const leaks = await findScriptLeaks(renderedText, 'zh-Hant');
// [{ char: '盘', expected: '盤', index: 3, line: 1, context: '八字命盘' }]
if (leaks.length) throw new Error(formatScriptLeaks(leaks, 'home page'));
```

CLI 可檢查檔案或線上 URL；UI 字體取自 `<html lang>`（可用 `--script` 強制指定）：

```bash
npx zh-leak-lint https://example.app/ ./dist/index.html
npx zh-leak-lint --script zh-Hans ./fixtures/zhs-strings.txt
```

Exit 0 = 無問題，1 = 有任何 leak 或任何輸入無法讀取，2 = 用法錯誤。`<html lang>` 沒有指明字體的頁面會報告為 `skip`，絕不報 `ok`。

- **字元層級。** leak 是指被 OpenCC 的 `STCharacters`（zh-Hans 則為 `TSCharacters`）對應至另一字形的字元，但不包括 `SHARED_HANZI`，即兩種字體均屬正常的字（里 公里、台 台灣、占 占卜、凶 吉凶、乾 乾坤）。kana/hangul 行會略過（日文的 国 不是 leak）。
- **並非 never-throw。** 它是測試工具：若 table 無法載入，`findScriptLeaks` 會 reject；gate 不可在看不見的情況下放行。
- **Endonym 規則。** 若元素的 `lang` 指明另一種字體，其內文字可獲豁免（例如 繁 頁面上語言選單的 `<button lang="zh-Hans">简</button>`）。請以 `lang` 標示 endonym；除此之外概不豁免。
- **殘餘 t2s pass（0.8.1）。** 預設 t2s converter 現時最後會以 OpenCC 的 `TSCharacters` 處理 tongwen table 所欠的異體字（牀 → 床，峯 → 峰）；目標字若在 CJK 基本區以外，絕不套用（粵語字 嗰 保持不變）。
- **修正途徑。** false positive 或漏判的 leak，一律在本 package 內修正（`SHARED_HANZI` 或 converter corpus，並附測試），絕不在個別 app 自設 table，亦不改用第三方 converter。

## 選項

每項設定均為選項，每個預設值均匯出為 frozen object，code
本身亦讀取同一 object；請直接讀取或展開，切勿抄寫 literal：

```ts
import { DEFAULT_CONVERT_OPTIONS, lockScriptSync, type ConvertOptions } from '@dawn-studio/zh-convert';

lockScriptSync('こんにちは世界', 'zh-Hant');                                  // → 不變（預設 guard）
lockScriptSync('简体', 'zh-Hant', { guard: () => true });                     // → '簡體' （全部放行）
lockScriptSync('混合著', 'zh-Hans', { normalizers: { zhe: false } });          // → 引擎原始輸出，保留 著
await t2sConvertLines(['訊息'], { phraseCorrections: { 讯息: '信息' } });     // → ['信息']
const opts: ConvertOptions = { ...DEFAULT_CONVERT_OPTIONS, includeBuiltinProtected: false };
```

### ConvertOptions（預設值見 `DEFAULT_CONVERT_OPTIONS`）

`lockScriptSync`、`s2tConvertLines`、`t2sConvertLines`、`convertWithConfig(Sync)` 及
所有檔案 converter 均接受此選項。兩個引擎（tongwen 及 OpenCC）均支援每個 key。

| 選項 | 類型 | 預設值 | 原因 |
|---|---|---|---|
| `guard` | `(text: string) => boolean` | `isChineseLine` | 被拒的行原樣通過。預設為先判 kana/hangul 的 classifier，適合多語混合文字；純 kanji 的日文行仍會被轉換，如需更嚴格篩選，請自行覆寫。 |
| `protectedWords` | `readonly string[]` | `[]` | 額外受保護的詞，任何方向均不轉換，附加於 `PROTECTED_WORDS`。 |
| `includeBuiltinProtected` | `boolean` | `true` | 保留內建的 `PROTECTED_WORDS`（`占`，使占卜用語 占卜/占卦 絕不變成 佔）。`false` 則只保護自訂的 `protectedWords`，適用於需要 占 → 佔 的 corpus。 |
| `phraseCorrections` | `Record<string, string>` | `{}` | 額外的整詞修正 `{ wrong: right }`，套用於 t2s 輸出，並覆蓋合併至 `T2S_PHRASE_CORRECTIONS`（key 相同時以自訂者為準）。用於 tongwen 轉錯的自家用語。 |
| `includeBuiltinPhraseCorrections` | `boolean` | `true` | 保留內建的 `T2S_PHRASE_CORRECTIONS`（显着→显著、夥伴→伙伴、计画→计划、透过计划→通过计划）。`false` 則只套用自訂修正。 |
| `normalizers` | `{ zhe?: boolean; zhan?: boolean }` | `{ zhe: true, zhan: true }` | 轉換後的自家 normalizer。`zhe`（t2s）：持續貌 著 → 着，但 著名/顯著/… 等須保留的複合詞除外。`zhan`（s2t）：過時的 佔卜/佔卦 → 占，以及 占有 → 佔有。關閉其中一項，即可取得引擎原始輸出。 |
| `engine` | `'tongwen' \| 'opencc'` | `'tongwen'` | 轉換引擎。`'opencc'` 會直接導向非同步批次 converter；`lockScriptSync` 則使用已 warm 的 OpenCC 同步 handle（cold → identity）。 |
| `config` | `OpenCCConfigName` | 按 entry point 為 `'s2t'` / `'t2s'` | OpenCC config 名稱；只在 `engine: 'opencc'` 時使用。因取決於轉換方向，故不在預設值 object 之內。 |

### FileConvertOptions（預設值見 `DEFAULT_FILE_CONVERT_OPTIONS`）

包括所有 `ConvertOptions` key，另加：

| 選項 | 類型 | 預設值 | 原因 |
|---|---|---|---|
| `convertJsonKeys` | `boolean` | `false` | 只限 JSON：同時轉換 object key。預設關閉，因為 key 通常是程式用的 identifier。 |

### detectLang(text, opts?)（預設值見 `DEFAULT_DETECT_OPTIONS`）

| 選項 | 類型 | 預設值 | 原因 |
|---|---|---|---|
| `ambiguous` | `'zh-Hant' \| 'zh-Hans'` | `'zh-Hant'` | 漢字文字同時帶有兩種字體訊號，或兩者皆無時（例如 中文）的答案。預設為繁體（自家顯示字體）；以簡體為主的 corpus 請設為 `'zh-Hans'`。訊號明確時，一律以訊號為準。 |

### 受保護詞清單（block list）

任何方向均不可轉換的詞，只存於本 package 的 `PROTECTED_WORDS`（`src/protect.ts`）。app 不得於轉換後自行修字，亦不得自設清單。
新增一詞：加入該陣列，發新版本，再於 app 更新版本；`test/block-list.test.ts` 會自動以每個引擎、每個方向測試每一項。

`findConversionHacks(source)`（0.10.0+）檢查 app 原始碼有否自行修字：`.replace('佔', '占')`、`{ 佔: '占' }`、
`protectedWords: ['占']`、以 private-use 字元遮蓋文字。回傳 `[{ kind, line, text }]`，空陣列即無問題。
由使用者輸入的 `protectedWords` 不受限制。

資料 table 亦有匯出：`PROTECTED_WORDS`、`T2S_PHRASE_CORRECTIONS`、`SHARED_HANZI`、`OPENCC_CONFIGS`。

## 備註

- 引擎及出處：tongwen 字典為 MIT（tongwen-core/tongwen-dict）；OpenCC 字典源自 OpenCC 資料，經 opencc-js 取得（opencc-js 為 MIT AND Apache-2.0；OpenCC 資料為 Apache-2.0）。本 package 本身為 Apache-2.0。
- s2t 與 t2s 字典**分開** build：只用 t2s 的 caller 絕不會下載 s2t 的 148 KB 詞組 table。
- Deep import `tongwen-core/esm/*`（而非頂層 index）：該 index 於 eval 時引用 DOM global `NodeFilter`，在沒有 DOM 的環境會 throw。
- 預設 guard 的已知上限：**完全沒有 kana**（純 kanji）的日文行會被偵測為中文，並會被轉換。若 corpus 需要更嚴格的篩選，請覆寫 `guard`。

## 授權

Apache-2.0
