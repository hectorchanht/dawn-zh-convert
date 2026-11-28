import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import {
	SUPPORTED_FILE_FORMATS,
	fileFormatOf,
	convertFile,
	convertPlainText,
	convertSubtitleText,
	convertHtml,
	convertJsonText,
	convertDocx,
	convertEpub
} from '../src/file.js';

// File-level conversion (0.6.0+): files in, converted files out, format
// preserved. These pin the PLUMBING (what may and may not change inside each
// format) — conversion quality itself is pinned by convert.test.ts, because
// files are converted through the same line engine.

describe('fileFormatOf', () => {
	it('maps known extensions, case-insensitively', () => {
		expect(fileFormatOf('novel.docx')).toBe('docx');
		expect(fileFormatOf('BOOK.EPUB')).toBe('epub');
		expect(fileFormatOf('chapter1.XHTML')).toBe('html');
		expect(fileFormatOf('subs.srt')).toBe('srt');
		expect(fileFormatOf('srt')).toBe('srt');
	});

	it('returns null for formats the lib honestly cannot do (pdf, archives, binaries)', () => {
		expect(fileFormatOf('paper.pdf')).toBeNull();
		expect(fileFormatOf('archive.tar.gz')).toBeNull();
		expect(fileFormatOf('photo.png')).toBeNull();
		expect(fileFormatOf('')).toBeNull();
	});

	it('SUPPORTED_FILE_FORMATS covers every mapped format', () => {
		for (const ext of ['txt', 'md', 'csv', 'lrc', 'srt', 'vtt', 'ass', 'ssa', 'html', 'json', 'docx', 'xlsx', 'pptx', 'epub']) {
			expect(SUPPORTED_FILE_FORMATS).toContain(ext);
			expect(fileFormatOf(`x.${ext}`)).not.toBeNull();
		}
	});
});

describe('convertPlainText / convertFile — plain text family', () => {
	it('converts a whole document s2t, line-wise, blanks preserved', async () => {
		expect(await convertPlainText('简体中文\n\n头发', 'zh-Hant')).toBe('簡體中文\n\n頭髮');
	});

	it('round-trips t2s back to the original', async () => {
		const trad = await convertPlainText('简体中文与头发', 'zh-Hant');
		expect(await convertPlainText(trad, 'zh-Hans')).toBe('简体中文与头发');
	});

	it('is idempotent on already-Traditional text', async () => {
		expect(await convertPlainText('臺灣簡體字', 'zh-Hant')).toBe('臺灣簡體字');
	});

	it('leaves Japanese lines untouched (the kana guard applies per line)', async () => {
		expect(await convertPlainText('さくら\n简体', 'zh-Hant')).toBe('さくら\n簡體');
	});

	it('honours the OpenCC engine opts (s2twp phrase localisation)', async () => {
		expect(await convertPlainText('鼠标', 'zh-Hant', { engine: 'opencc', config: 's2twp' })).toBe(
			'滑鼠'
		);
	});

	it('convertFile returns the same kind it was given (string→string, bytes→bytes)', async () => {
		expect(await convertFile('简体', 'note.txt', 'zh-Hant')).toBe('簡體');
		const bytes = new TextEncoder().encode('简体');
		const out = await convertFile(bytes, 'note.md', 'zh-Hant');
		expect(out).toBeInstanceOf(Uint8Array);
		expect(new TextDecoder().decode(out as Uint8Array)).toBe('簡體');
	});

	it('convertFile passes unsupported formats through unchanged', async () => {
		const bytes = new Uint8Array([1, 2, 3]);
		expect(await convertFile(bytes, 'paper.pdf', 'zh-Hant')).toBe(bytes);
		expect(await convertFile('简体', 'photo.png', 'zh-Hant')).toBe('简体');
	});
});

describe('convertSubtitleText', () => {
	const srt = '1\n00:00:01,000 --> 00:00:02,000\n简体字幕\n\n2\n00:00:03,000 --> 00:00:04,000\n头发';

	it('converts dialogue but never the timing lines (srt)', async () => {
		const out = await convertSubtitleText(srt, 'srt', 'zh-Hant');
		expect(out).toContain('00:00:01,000 --> 00:00:02,000');
		expect(out).toContain('簡體字幕');
		expect(out).toContain('頭髮');
	});

	it('protects ASS override blocks — a Simplified font name inside {...} is NOT converted', async () => {
		// {\fn微软雅黑} names a font; converting it to 微軟雅黑 would break the
		// reference. Only the dialogue text after the block may convert.
		const ass =
			'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\fn微软雅黑}简体字幕';
		const out = await convertSubtitleText(ass, 'ass', 'zh-Hant');
		expect(out).toContain('{\\fn微软雅黑}');
		expect(out).toContain('簡體字幕');
	});
});

describe('convertHtml', () => {
	it('converts text nodes only — tags, attributes, script and style are verbatim', async () => {
		const html =
			'<p title="简体">简体 &amp; 头发</p><script>var s = "简体";</script><style>/* 简体 */</style>';
		const out = await convertHtml(html, 'zh-Hant');
		expect(out).toBe(
			'<p title="简体">簡體 &amp; 頭髮</p><script>var s = "简体";</script><style>/* 简体 */</style>'
		);
	});

	it('treats a literal < in text as text, not a tag opener', async () => {
		expect(await convertHtml('<p>a < b 简体</p>', 'zh-Hant')).toBe('<p>a < b 簡體</p>');
	});

	it('leaves comments untouched', async () => {
		expect(await convertHtml('<!-- 简体 --><p>简体</p>', 'zh-Hant')).toBe(
			'<!-- 简体 --><p>簡體</p>'
		);
	});
});

describe('convertJsonText', () => {
	it('converts string values, keeps keys, order and compactness', async () => {
		const out = await convertJsonText('{"name":"简体","n":1,"arr":["头发"]}', 'zh-Hant');
		expect(out).toBe('{"name":"簡體","n":1,"arr":["頭髮"]}');
	});

	it('preserves detected indentation and a trailing newline', async () => {
		const input = '{\n  "name": "简体"\n}\n';
		expect(await convertJsonText(input, 'zh-Hant')).toBe('{\n  "name": "簡體"\n}\n');
	});

	it('converts keys only when convertJsonKeys is set', async () => {
		const input = '{"简体":"简体"}';
		expect(await convertJsonText(input, 'zh-Hant')).toBe('{"简体":"簡體"}');
		expect(await convertJsonText(input, 'zh-Hant', { convertJsonKeys: true })).toBe(
			'{"簡體":"簡體"}'
		);
	});

	it('returns unparseable JSON unchanged (never throws)', async () => {
		expect(await convertJsonText('{oops 简体', 'zh-Hant')).toBe('{oops 简体');
	});
});

function buildDocx(documentXml: string, extra: Record<string, string> = {}): Uint8Array {
	const enc = new TextEncoder();
	const entries: Record<string, Uint8Array> = {
		'[Content_Types].xml': enc.encode('<?xml version="1.0"?><Types/>'),
		'word/document.xml': enc.encode(documentXml),
		// A part that is NOT a text part: its Han bytes must survive untouched.
		'word/styles.xml': enc.encode('<w:styles><w:style w:name="简体"/></w:styles>'),
		...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, enc.encode(v)]))
	};
	return zipSync(entries);
}

const DOCX_XML =
	'<?xml version="1.0" encoding="UTF-8"?>' +
	'<w:document><w:body>' +
	'<w:p><w:r><w:t>简体</w:t></w:r><w:r><w:t>中文</w:t></w:r></w:p>' +
	'<w:p><w:r><w:t xml:space="preserve">Tom &amp; 头发</w:t></w:r></w:p>' +
	'</w:body></w:document>';

describe('convertDocx', () => {
	it('converts <w:t> text (incl. entities), leaves non-text parts byte-identical', async () => {
		const out = await convertDocx(buildDocx(DOCX_XML), 'zh-Hant');
		const entries = unzipSync(out);
		const doc = new TextDecoder().decode(entries['word/document.xml']);
		expect(doc).toContain('<w:t>簡體</w:t>');
		expect(doc).toContain('<w:t>中文</w:t>');
		expect(doc).toContain('Tom &amp; 頭髮');
		const styles = new TextDecoder().decode(entries['word/styles.xml']);
		expect(styles).toContain('简体');
	});

	it('round-trips back to Simplified', async () => {
		const trad = await convertDocx(buildDocx(DOCX_XML), 'zh-Hant');
		const back = await convertDocx(trad, 'zh-Hans');
		const doc = new TextDecoder().decode(unzipSync(back)['word/document.xml']);
		expect(doc).toContain('<w:t>简体</w:t>');
		expect(doc).toContain('Tom &amp; 头发');
	});

	it('returns corrupt input unchanged (never throws)', async () => {
		const junk = new Uint8Array([9, 9, 9, 9]);
		expect(await convertDocx(junk, 'zh-Hant')).toBe(junk);
	});

	it('convertFile dispatches .docx by extension', async () => {
		const out = await convertFile(buildDocx(DOCX_XML), 'letter.docx', 'zh-Hant');
		expect(out).toBeInstanceOf(Uint8Array);
		const doc = new TextDecoder().decode(unzipSync(out as Uint8Array)['word/document.xml']);
		expect(doc).toContain('簡體');
	});
});

function buildXlsx(): Uint8Array {
	const enc = new TextEncoder();
	return zipSync({
		'[Content_Types].xml': enc.encode('<?xml version="1.0"?><Types/>'),
		'xl/sharedStrings.xml': enc.encode(
			'<?xml version="1.0"?><sst><si><t>简体中文</t></si><si><t>头发</t></si></sst>'
		),
		'xl/worksheets/sheet1.xml': enc.encode(
			'<?xml version="1.0"?><worksheet><sheetData>' +
				'<row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c>' +
				'<c r="C1" t="inlineStr"><is><t>软件</t></is></c></row>' +
				'</sheetData></worksheet>'
		),
		'docProps/core.xml': enc.encode(
			'<?xml version="1.0"?><cp:coreProperties><dc:title>简体报表</dc:title></cp:coreProperties>'
		),
		// Not a text part: Han bytes must survive untouched.
		'xl/styles.xml': enc.encode('<styleSheet><font><name val="简体"/></font></styleSheet>')
	});
}

describe('convertXlsx', () => {
	it('converts shared strings + inline strings + docProps, leaves the rest untouched', async () => {
		const out = await convertFile(buildXlsx(), 'report.xlsx', 'zh-Hant');
		expect(out).toBeInstanceOf(Uint8Array);
		const entries = unzipSync(out as Uint8Array);
		const dec = new TextDecoder();
		expect(dec.decode(entries['xl/sharedStrings.xml'])).toContain('<t>簡體中文</t>');
		expect(dec.decode(entries['xl/sharedStrings.xml'])).toContain('<t>頭髮</t>');
		const sheet = dec.decode(entries['xl/worksheets/sheet1.xml']);
		expect(sheet).toContain('<t>軟體</t>');
		expect(sheet).toContain('<v>42</v>'); // numbers untouched
		expect(sheet).toContain('<v>0</v>'); // shared-string index untouched
		expect(dec.decode(entries['docProps/core.xml'])).toContain('簡體報表');
		expect(dec.decode(entries['xl/styles.xml'])).toContain('简体'); // byte-identical part
	});

	it('round-trips xlsx back to Simplified', async () => {
		const trad = (await convertFile(buildXlsx(), 'r.xlsx', 'zh-Hant')) as Uint8Array;
		const back = (await convertFile(trad, 'r.xlsx', 'zh-Hans')) as Uint8Array;
		const ss = new TextDecoder().decode(unzipSync(back)['xl/sharedStrings.xml']);
		expect(ss).toContain('<t>简体中文</t>');
	});

	it('returns corrupt xlsx input unchanged (never throws)', async () => {
		const junk = new Uint8Array([7, 7, 7]);
		expect(await convertFile(junk, 'x.xlsx', 'zh-Hant')).toBe(junk);
	});
});

function buildPptx(): Uint8Array {
	const enc = new TextEncoder();
	return zipSync({
		'[Content_Types].xml': enc.encode('<?xml version="1.0"?><Types/>'),
		'ppt/slides/slide1.xml': enc.encode(
			'<?xml version="1.0"?><p:sld><p:cSld><p:spTree><p:sp><p:txBody>' +
				'<a:p><a:r><a:t>简体演示</a:t></a:r></a:p>' +
				'<a:p><a:r><a:t>头发</a:t></a:r></a:p>' +
				'</p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
		),
		'ppt/notesSlides/notesSlide1.xml': enc.encode(
			'<?xml version="1.0"?><p:notes><p:cSld><p:spTree><p:sp><p:txBody>' +
				'<a:p><a:r><a:t>备注软件</a:t></a:r></a:p>' +
				'</p:txBody></p:sp></p:spTree></p:cSld></p:notes>'
		),
		// Not a text part: Han bytes must survive untouched.
		'ppt/theme/theme1.xml': enc.encode('<a:theme name="简体主题"/>')
	});
}

describe('convertPptx', () => {
	it('converts <a:t> runs in slides + notes, leaves non-text parts untouched', async () => {
		const out = await convertFile(buildPptx(), 'deck.pptx', 'zh-Hant');
		expect(out).toBeInstanceOf(Uint8Array);
		const entries = unzipSync(out as Uint8Array);
		const dec = new TextDecoder();
		const slide = dec.decode(entries['ppt/slides/slide1.xml']);
		expect(slide).toContain('<a:t>簡體演示</a:t>');
		expect(slide).toContain('<a:t>頭髮</a:t>');
		expect(dec.decode(entries['ppt/notesSlides/notesSlide1.xml'])).toContain('<a:t>備註軟體</a:t>');
		expect(dec.decode(entries['ppt/theme/theme1.xml'])).toContain('简体主题');
	});

	it('round-trips pptx back to Simplified', async () => {
		const trad = (await convertFile(buildPptx(), 'd.pptx', 'zh-Hant')) as Uint8Array;
		const back = (await convertFile(trad, 'd.pptx', 'zh-Hans')) as Uint8Array;
		const slide = new TextDecoder().decode(unzipSync(back)['ppt/slides/slide1.xml']);
		expect(slide).toContain('<a:t>简体演示</a:t>');
	});

	it('returns corrupt pptx input unchanged (never throws)', async () => {
		const junk = new Uint8Array([3, 3]);
		expect(await convertFile(junk, 'x.pptx', 'zh-Hant')).toBe(junk);
	});
});

function buildEpub(): Uint8Array {
	const enc = new TextEncoder();
	return zipSync({
		mimetype: [enc.encode('application/epub+zip'), { level: 0 }],
		'META-INF/container.xml': enc.encode('<?xml version="1.0"?><container/>'),
		'OEBPS/content.opf': enc.encode(
			'<?xml version="1.0"?><package><metadata><dc:title>简体书名</dc:title></metadata></package>'
		),
		'OEBPS/ch1.xhtml': enc.encode(
			'<html><head><script>var s = "简体";</script></head><body><p>头发与简体</p></body></html>'
		)
	});
}

describe('convertEpub', () => {
	it('converts XHTML text + OPF metadata, keeps script verbatim', async () => {
		const out = await convertEpub(buildEpub(), 'zh-Hant');
		const entries = unzipSync(out);
		const ch = new TextDecoder().decode(entries['OEBPS/ch1.xhtml']);
		expect(ch).toContain('<p>頭髮與簡體</p>');
		expect(ch).toContain('var s = "简体";');
		const opf = new TextDecoder().decode(entries['OEBPS/content.opf']);
		expect(opf).toContain('<dc:title>簡體書名</dc:title>');
	});

	it('keeps mimetype first and STORED (EPUB spec) in the rewritten package', async () => {
		const out = await convertEpub(buildEpub(), 'zh-Hant');
		// First local file header: PK\x03\x04, compression method (uint16 LE @8) must be 0.
		expect(out[0]).toBe(0x50);
		expect(out[8]).toBe(0);
		expect(out[9]).toBe(0);
		const names = Object.keys(unzipSync(out));
		expect(names[0]).toBe('mimetype');
	});

	it('round-trips chapter text back to Simplified', async () => {
		const trad = await convertEpub(buildEpub(), 'zh-Hant');
		const back = await convertEpub(trad, 'zh-Hans');
		const ch = new TextDecoder().decode(unzipSync(back)['OEBPS/ch1.xhtml']);
		expect(ch).toContain('<p>头发与简体</p>');
	});
});
