import { describe, it, expect, vi, afterEach } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { scriptOfHtml } from '../src/cli.js';
import {
	convertDocx,
	convertEpub,
	convertFile,
	convertHtml,
	convertJsonText,
	convertSubtitleText,
	convertXlsx
} from '../src/file.js';
import { s2tConvertLines } from '../src/convert.js';
import { convertWithConfig, type OpenCCConfigName } from '../src/opencc.js';

// Coverage burn 2026-12-21: paths that had no direct test. Pure additions —
// product code untouched. `it.fails` marks a SUSPECTED BUG: the test states
// the behaviour we want and currently fails; when the bug is fixed vitest
// reports it as an unexpected pass, so flip it to `it`.

// Cold dictionary builds dominate the runtime of the first tests.
vi.setConfig({ testTimeout: 30_000 });

const zip = (parts: Record<string, string>) =>
	zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])));
const partOf = (data: Uint8Array, name: string) => strFromU8(unzipSync(data)[name]!);

describe('dictionary load failure — a later call retries', () => {
	afterEach(() => {
		vi.doUnmock('opencc-js/dict/STCharacters');
		vi.doUnmock('tongwen-dict/dist/s2t-char.min.json');
		vi.doUnmock('opencc-js');
		vi.resetModules();
	});

	it('leak lint REJECTS when its tables cannot load (never a blind pass), then recovers', async () => {
		vi.resetModules();
		vi.doMock('opencc-js/dict/STCharacters', () => {
			throw new Error('chunk load failed');
		});
		const leak = await import('../src/leak.js');
		await expect(leak.findScriptLeaks('图', 'zh-Hant')).rejects.toThrow();
		await expect(leak.warmLeakLint()).rejects.toThrow();
		expect(leak.findScriptLeaksSync('图', 'zh-Hant')).toBeNull();

		vi.doUnmock('opencc-js/dict/STCharacters');
		expect((await leak.findScriptLeaks('图', 'zh-Hant')).map((l) => l.expected)).toEqual(['圖']);
	});

	it('s2t: identity while the dict is broken, converts once it loads', async () => {
		vi.resetModules();
		vi.doMock('tongwen-dict/dist/s2t-char.min.json', () => {
			throw new Error('chunk load failed');
		});
		const c = await import('../src/convert.js');
		expect(await c.s2tConvertLines(['头发'])).toEqual(['头发']);

		vi.doUnmock('tongwen-dict/dist/s2t-char.min.json');
		expect(await c.s2tConvertLines(['头发'])).toEqual(['頭髮']);
	});

	it('OpenCC: identity while the import is broken, converts once it loads', async () => {
		vi.resetModules();
		vi.doMock('opencc-js', () => {
			throw new Error('chunk load failed');
		});
		const o = await import('../src/opencc.js');
		expect(await o.convertWithConfig('头发', 's2t')).toBe('头发');
		expect(o.isConfigWarm('s2t')).toBe(false);

		vi.doUnmock('opencc-js');
		expect(await o.convertWithConfig('头发', 's2t')).toBe('頭髮');
	});
});

describe('convertHtml — tokenizer edges', () => {
	it.each([
		['a ">" inside a quoted attribute does not end the tag', '<a title="a > 头发">头发</a>', '<a title="a > 头发">頭髮</a>'],
		['raw-text tags match case-insensitively', '<SCRIPT>"头发"</SCRIPT >头发', '<SCRIPT>"头发"</SCRIPT >頭髮'],
		['a self-closing script does not swallow the text after it', '<script src="x"/>头发', '<script src="x"/>頭髮'],
		['CDATA passes through verbatim', '<![CDATA[头发]]>头发', '<![CDATA[头发]]>頭髮'],
		['an unterminated comment is kept whole', '头发<!-- 头发', '頭髮<!-- 头发'],
		['an unterminated script is kept whole', '头发<script>头发', '頭髮<script>头发'],
		['an unterminated tag is kept whole', '头发<p 头发', '頭髮<p 头发']
	])('%s', async (_name, input, expected) => {
		expect(await convertHtml(input, 'zh-Hant')).toBe(expected);
	});
});

describe('convertJsonText — values', () => {
	it('nested arrays, null, booleans, numbers and empty containers survive', async () => {
		expect(await convertJsonText('[["头发",null,true,1.5,{"x":[]}]]', 'zh-Hant')).toBe(
			'[["頭髮",null,true,1.5,{"x":[]}]]'
		);
	});

	it('a bare string document converts', async () => {
		expect(await convertJsonText('"头发"', 'zh-Hant')).toBe('"頭髮"');
	});

	// SUSPECTED BUG: the walker assigns into a plain {}, so a "__proto__" key
	// sets the prototype instead of a property and vanishes from the output.
	it.fails('a "__proto__" key is not dropped', async () => {
		expect(await convertJsonText('{"__proto__":{"a":"头发"}}', 'zh-Hant')).toBe('{"__proto__":{"a":"頭髮"}}');
	});

	// SUSPECTED BUG: integers above 2^53 (snowflake ids) change VALUE, not just
	// spelling — the documented caveat only covers 1e3 → 1000.
	it.fails('an integer above 2^53 keeps its value', async () => {
		expect(await convertJsonText('{"id":12345678901234567890}', 'zh-Hant')).toContain('12345678901234567890');
	});

	// SUSPECTED BUG: JSON.parse rejects a leading BOM, so the file silently
	// comes back unconverted (string input; the bytes path strips the BOM).
	it.fails('a string with a leading BOM is still converted', async () => {
		expect(await convertFile('\uFEFF{"a":"头发"}', 'a.json', 'zh-Hant')).toContain('頭髮');
	});
});

describe('subtitle + protected-word placeholders', () => {
	it('ASS blocks are restored in order on the zh-Hans path', async () => {
		expect(await convertSubtitleText('{\\fn微軟正黑體}顯著{\\i1}看著', 'ass', 'zh-Hans')).toBe(
			'{\\fn微軟正黑體}显著{\\i1}看着'
		);
	});

	it('the longer protected word wins over a shorter overlapping one', async () => {
		expect(await s2tConvertLines(['头发和头'], { protectedWords: ['头', '头发'] })).toEqual(['头发和头']);
	});

	// SUSPECTED BUG (data loss, default options): protectAssLine and
	// protectWords both write U+E000 <n> U+E001. On a line that also contains
	// the built-in protected word 占, both use slot 0, so restoring 占 also
	// overwrites the first {...} block: "{\fnX}占卜" → "占占卜".
	it.fails('an ASS override block survives on a line that contains 占', async () => {
		expect(await convertSubtitleText('{\\fn微软雅黑}占卜头发', 'ass', 'zh-Hant')).toBe('{\\fn微软雅黑}占卜頭髮');
	});

	// SUSPECTED BUG: protecting a digit rewrites the slot number inside an
	// earlier placeholder, so 占 comes back as "0".
	it.fails('a digit as a protected word does not corrupt other placeholders', async () => {
		expect(await s2tConvertLines(['占头发'], { protectedWords: ['0'] })).toEqual(['占頭髮']);
	});
});

describe('OOXML / EPUB packages', () => {
	it('docx: headers, footers, notes and comments convert; numeric entities decode', async () => {
		const names = ['header1', 'footer2', 'footnotes', 'endnotes', 'comments'].map((n) => `word/${n}.xml`);
		const out = await convertDocx(zip(Object.fromEntries(names.map((n) => [n, '<w:t>头&#21457;</w:t>']))), 'zh-Hant');
		for (const n of names) expect(partOf(out, n)).toBe('<w:t>頭髮</w:t>');
	});

	it('docx: an escaped entity is not double-decoded', async () => {
		const out = await convertDocx(zip({ 'word/document.xml': '<w:t>头发&amp;lt;</w:t>' }), 'zh-Hant');
		expect(partOf(out, 'word/document.xml')).toBe('<w:t>頭髮&amp;lt;</w:t>');
	});

	it('docx: <w:tab/> and <w:tbl> are not mistaken for <w:t>', async () => {
		const xml = '<w:tab/><w:tbl><w:t>头发</w:t></w:tbl>';
		const out = await convertDocx(zip({ 'word/document.xml': xml }), 'zh-Hant');
		expect(partOf(out, 'word/document.xml')).toBe('<w:tab/><w:tbl><w:t>頭髮</w:t></w:tbl>');
	});

	it('nothing to convert → the very same bytes object, not a re-zip', async () => {
		const docx = zip({ 'word/document.xml': '<w:t>hello</w:t>' });
		const xlsx = zip({ 'xl/sharedStrings.xml': '<t>hello</t>' });
		const epub = zip({ 'a.xhtml': '<p>hello</p>' });
		expect(await convertDocx(docx, 'zh-Hant')).toBe(docx);
		expect(await convertXlsx(xlsx, 'zh-Hant')).toBe(xlsx);
		expect(await convertEpub(epub, 'zh-Hant')).toBe(epub);
	});

	it('epub: NCX and .html convert, CSS does not, mimetype is moved first', async () => {
		const src = zip({
			'toc.ncx': '<text>头发</text>',
			'a.html': '<p>头发</p>',
			's.css': '/*头发*/',
			mimetype: 'application/epub+zip'
		});
		const out = (await convertFile(src, 'b.epub', 'zh-Hant')) as Uint8Array;
		expect(Object.keys(unzipSync(out))[0]).toBe('mimetype');
		expect(partOf(out, 'toc.ncx')).toBe('<text>頭髮</text>');
		expect(partOf(out, 'a.html')).toBe('<p>頭髮</p>');
		expect(partOf(out, 's.css')).toBe('/*头发*/');
	});

	it('epub: corrupt input is returned unchanged', async () => {
		const junk = new Uint8Array([1, 2, 3]);
		expect(await convertEpub(junk, 'zh-Hant')).toBe(junk);
	});

	it.each(['a.docx', 'a.xlsx', 'a.pptx', 'a.epub'])('a string passed as %s is returned unchanged', async (name) => {
		expect(await convertFile('头发', name, 'zh-Hant')).toBe('头发');
	});

	// SUSPECTED BUG (file corruption): the run regexes accept a self-closing
	// <w:t xml:space="preserve"/> as an OPEN tag, so the markup up to the next
	// </w:t> is treated as text and re-escaped (&lt;/w:r&gt;…): invalid XML.
	it.fails('docx: a self-closing <w:t …/> does not corrupt the markup after it', async () => {
		const xml = '<w:r><w:t xml:space="preserve"/></w:r><w:r><w:t>头发</w:t></w:r>';
		const out = await convertDocx(zip({ 'word/document.xml': xml }), 'zh-Hant');
		expect(partOf(out, 'word/document.xml')).toBe(xml.replace('头发', '頭髮'));
	});

	it.fails('xlsx: a self-closing <t …/> does not corrupt the markup after it', async () => {
		const xml = '<si><t xml:space="preserve"/></si><si><t>头发</t></si>';
		const out = await convertXlsx(zip({ 'xl/sharedStrings.xml': xml }), 'zh-Hant');
		expect(partOf(out, 'xl/sharedStrings.xml')).toBe(xml.replace('头发', '頭髮'));
	});
});

describe('small fallbacks', () => {
	it('an unknown OpenCC config name behaves as s2t', async () => {
		expect(await convertWithConfig('头发', 'nope' as OpenCCConfigName)).toBe('頭髮');
	});

	it('scriptOfHtml: xml:lang is ignored, region subtags work, bare zh promises nothing', () => {
		expect(scriptOfHtml('<html xml:lang="zh-CN" lang="zh-TW">')).toBe('zh-Hant');
		expect(scriptOfHtml('<html lang="zh-Hant-HK">')).toBe('zh-Hant');
		expect(scriptOfHtml('<html lang="zh">')).toBeNull();
	});
});
