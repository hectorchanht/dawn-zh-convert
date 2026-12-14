import { describe, it, expect, vi, afterEach } from 'vitest';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { htmlToText, dropOtherScriptElements, main } from '../src/cli.js';
import { findScriptLeaks, formatScriptLeaks, parseOpenCCCharDict } from '../src/leak.js';
import { convertFile, convertSubtitleText, convertPlainText } from '../src/file.js';

// Coverage burn 2026-12-14: paths that had no direct test. Pure additions —
// product code untouched. `it.fails` marks a SUSPECTED BUG: the test states
// the behaviour we want and currently fails; when the bug is fixed vitest
// reports it as an unexpected pass, so flip it to `it`.

const fx = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

// One console spy for the whole file: a second vi.spyOn per describe would
// leave the first describe reading a spy that no longer receives calls.
const log = vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});
const out = () => log.mock.calls.map((c) => String(c[0])).join('\n');
afterEach(() => {
	log.mockClear();
	vi.unstubAllGlobals();
});

describe('parseOpenCCCharDict (shared by the lint and the residual pass)', () => {
	it('keeps the first candidate, drops identity / malformed / non-basic-block / shared entries', () => {
		const m = parseOpenCCCharDict('盘 盤|发 發 髮|台 台|嗰 𠮶|bad|  x|里 裏', '里');
		expect(m.get('盘')).toBe('盤');
		expect(m.get('发')).toBe('發'); // first candidate only
		expect(m.has('台')).toBe(false); // identity
		expect(m.has('嗰')).toBe(false); // astral target
		expect(m.has('bad')).toBe(false); // no space
		expect(m.has('里')).toBe(false); // in `shared`
		expect(m.size).toBe(2);
	});

	it('empty dict → empty map', () => {
		expect(parseOpenCCCharDict('').size).toBe(0);
	});
});

describe('findScriptLeaks — positions are exact', () => {
	it('index is the UTF-16 offset into the whole input, line is 1-based, across lines', async () => {
		const text = '正常一行\n命盘排盤\n𠀀图';
		const leaks = await findScriptLeaks(text, 'zh-Hant');
		expect(leaks.map((l) => [l.char, l.line, l.index])).toEqual([
			['盘', 2, 6],
			['图', 3, 12] // 𠀀 is a surrogate pair (2 UTF-16 units)
		]);
		for (const l of leaks) expect(text.slice(l.index, l.index + 1)).toBe(l.char);
	});

	it('context is trimmed to ±20 chars around the hit', async () => {
		const long = '一'.repeat(50) + '图' + '二'.repeat(50);
		const [leak] = await findScriptLeaks(long, 'zh-Hant');
		expect(leak!.context).toBe('一'.repeat(20) + '图' + '二'.repeat(19));
	});

	it('formatScriptLeaks prefixes the label on every line; empty list → empty string', async () => {
		const leaks = await findScriptLeaks('图\n盘', 'zh-Hant');
		expect(formatScriptLeaks(leaks, 'home')).toBe('home: line 1: 图 → 圖  「图」\nhome: line 2: 盘 → 盤  「盘」');
		expect(formatScriptLeaks([])).toBe('');
	});
});

describe('zh-leak-lint CLI — paths the existing suite skips', () => {

	it('--script=zh-Hant (equals form) is honoured', async () => {
		expect(await main(['--script=zh-Hant', fx('no-lang.html')])).toBe(1);
	});

	it('a plain-text file with --script auto is a skip, never a pass', async () => {
		const txt = join(mkdtempSync(join(tmpdir(), 'zh-leak-')), 'seeded.txt');
		writeFileSync(txt, '命盘\n');
		expect(await main([txt])).toBe(0);
		expect(out()).toContain('skip');
	});

	it('one bad input among several makes the whole run exit 1', async () => {
		expect(await main([fx('zht-clean.html'), fx('zht-seeded.html')])).toBe(1);
		expect(out()).toMatch(/ok .*zht-clean/);
		expect(out()).toMatch(/LEAK .*zht-seeded/);
	});

	it('URL input: HTTP error is FAIL (exit 1), not a pass', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503 })));
		expect(await main(['https://example.invalid/'])).toBe(1);
		expect(out()).toContain('FAIL  https://example.invalid/  HTTP 503');
	});

	it('URL input: network rejection is FAIL', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
		expect(await main(['http://example.invalid/'])).toBe(1);
		expect(out()).toContain('ECONNREFUSED');
	});

	it('URL input: HTML by content-type, script from <html lang>, leak found', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				new Response('<html lang="zh-TW"><body><p>命盘</p></body></html>', {
					status: 200,
					headers: { 'content-type': 'text/html; charset=utf-8' }
				})
			)
		);
		expect(await main(['https://example.invalid/page'])).toBe(1);
		expect(out()).toContain('[zh-Hant]');
		expect(out()).toContain('盘 → 盤');
	});

	it('zh-Hans mirror page: a Traditional-only char leaks', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('<html lang="zh-CN"><p>头發</p></html>', { status: 200 }))
		);
		expect(await main(['https://example.invalid/cn'])).toBe(1);
		expect(out()).toContain('[zh-Hans]');
	});
});

describe('htmlToText — what counts as visible', () => {
	it('reads meta description, decodes numeric entities, drops comments/noscript/svg/template', () => {
		const t = htmlToText(
			'<meta name="description" content="描述"><p>&#x5716;&#22294;</p><!-- 图 --><noscript>图</noscript><svg><text>图</text></svg><template>图</template>'
		);
		expect(t).toContain('描述');
		expect(t).toContain('圖圖');
		expect(t).not.toContain('图');
	});

	// SUSPECTED BUG: attribute scan only matches double quotes. alt='图' is
	// valid HTML and visible to screen readers, but the lint never sees it — a
	// silent pass.
	it.fails('reads single-quoted alt/aria-label attributes', () => {
		expect(htmlToText("<img alt='图'><nav aria-label='菜单'></nav>")).toContain('图');
	});
});

describe('CLI <html lang> parsing — quoting variants', () => {

	// SUSPECTED BUG: scriptOfHtml only accepts lang="…"; lang='zh-Hant' or
	// unquoted lang=zh-Hant (both valid HTML) make the page a "skip" (exit 0),
	// so a leaking page passes CI unless --script is forced.
	it.fails("single-quoted <html lang='zh-Hant'> is linted, not skipped", async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response("<html lang='zh-Hant'><p>命盘</p></html>", { status: 200 }))
		);
		expect(await main(['https://example.invalid/'])).toBe(1);
	});

	// SUSPECTED BUG (loud, not silent): the endonym regex is non-greedy, so a
	// lang="zh-Hans" element that nests the same tag closes at the INNER close
	// tag, and the rest of its Simplified text is reported as a leak.
	it.fails('endonym exemption covers nested same-name tags', () => {
		const html = '<div lang="zh-Hans"><div>简</div>体中文</div>';
		expect(dropOtherScriptElements(html, 'zh-Hant').trim()).toBe('');
	});
});

describe('file conversion — line endings and encodings', () => {
	it('CRLF srt: timing lines and \\r\\n are preserved, dialogue converted', async () => {
		const srt = '1\r\n00:00:01,000 --> 00:00:02,000\r\n头发\r\n';
		expect(await convertSubtitleText(srt, 'srt', 'zh-Hant')).toBe('1\r\n00:00:01,000 --> 00:00:02,000\r\n頭髮\r\n');
	});

	it('CRLF plain text keeps CRLF', async () => {
		expect(await convertPlainText('头发\r\n软件\r\n', 'zh-Hant')).toMatch(/^頭髮\r\n.+\r\n$/);
	});

	it('a string BOM at the start of a txt survives', async () => {
		expect(await convertFile('﻿头发', 'a.txt', 'zh-Hant')).toBe('﻿頭髮');
	});

	// SUSPECTED BUG: convertFile decodes bytes with `new TextDecoder()`, whose
	// default strips a UTF-8 BOM, and re-encodes without it. A BOM'd CSV from
	// Excel comes back BOM-less, and Excel then opens it as ANSI (mojibake).
	it.fails('UTF-8 BOM bytes in a .csv survive a round through convertFile', async () => {
		const bytes = new TextEncoder().encode('﻿名称,头发\n');
		const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes.slice(3)]);
		const out = (await convertFile(withBom, 'a.csv', 'zh-Hant')) as Uint8Array;
		expect([...out.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	});

	// SUSPECTED BUG: non-UTF-8 bytes (GBK/Big5 text files are common) are
	// decoded as UTF-8 with U+FFFD replacement and re-encoded — the file is
	// silently destroyed. The never-throw contract says unsupported input comes
	// back UNCHANGED.
	it.fails('GBK bytes are returned unchanged, not replaced with U+FFFD', async () => {
		const gbk = new Uint8Array([0xcd, 0xb7, 0xb7, 0xa2]); // "头发" in GBK
		const out = (await convertFile(gbk, 'a.txt', 'zh-Hant')) as Uint8Array;
		expect([...out]).toEqual([...gbk]);
	});
});
