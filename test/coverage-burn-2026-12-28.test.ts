import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { convertEpub, convertFile, convertJsonText, convertSubtitleText, fileFormatOf } from '../src/file.js';
import { findConversionHacks } from '../src/hack.js';
import { lockScriptSync, warmScript } from '../src/convert.js';
import { findScriptLeaks } from '../src/leak.js';
import { main } from '../src/cli.js';

// Coverage burn 2026-12-28 — gap list: .planning/audits/coverage-2026-12-28.md.
// Product code untouched. `it.fails` marks a SUSPECTED BUG: the test states the
// behaviour we want and currently fails; once fixed, vitest reports an
// unexpected pass — flip it to `it`.

vi.setConfig({ testTimeout: 30_000 });

const ESM = 'tongwen-core/esm/converter/index.js';

describe('a converter that loads but THROWS while converting (never-throw contract)', () => {
	afterEach(() => {
		vi.doUnmock(ESM);
		vi.doUnmock('opencc-js');
		vi.doUnmock('node:module');
		vi.resetModules();
	});

	/** convert.ts on an engine whose `phrase` throws for the directions `broken` names. */
	async function withFaultyEngine(broken: (direction: 's2t' | 't2s') => boolean) {
		vi.resetModules();
		const real = await vi.importActual<typeof import('tongwen-core/esm/converter/index.js')>(ESM);
		vi.doMock(ESM, () => ({
			...real,
			createConverterMap: (maps: { s2t: unknown[]; t2s: unknown[] }) => {
				const conv = real.createConverterMap(maps as never);
				const direction = maps.s2t.length ? 's2t' : 't2s';
				return {
					phrase: (lang: never, line: string) => {
						if (broken(direction)) throw new Error(`${direction} fault`);
						return conv.phrase(lang, line);
					}
				};
			}
		}));
		const c = await import('../src/convert.js');
		// One direction at a time: when s2t and t2s import the engine concurrently,
		// vitest hands one of them the real module about half the time.
		await c.warmScript('zh-Hans');
		await c.warmScript('zh-Hant');
		return c;
	}

	it('both directions broken: sync API answers null, lock and batch answer the input', async () => {
		const c = await withFaultyEngine(() => true);
		expect(c.s2tConvertLineSync('头发')).toBeNull();
		expect(c.t2sConvertLineSync('頭髮')).toBeNull();
		expect(c.lockScriptSync('头发占卜', 'zh-Hant')).toBe('头发占卜');
		expect(c.lockScriptSync('頭髮占卜', 'zh-Hans')).toBe('頭髮占卜');
		expect(await c.s2tConvertLines(['头发', '', '占卜'])).toEqual(['头发', '', '占卜']);
		expect(await c.t2sConvertLines(['頭髮', '', '占卜'])).toEqual(['頭髮', '', '占卜']);
	});

	it('only t2s broken: s2t still converts, without the merge', async () => {
		const c = await withFaultyEngine((d) => d === 't2s');
		expect(c.t2sConvertLineSync('頭髮')).toBeNull();
		expect(c.lockScriptSync('头发', 'zh-Hant')).toBe('頭髮');
		expect(await c.s2tConvertLines(['头发'])).toEqual(['頭髮']);
	});

	it('a fault is not sticky: the next call converts', async () => {
		let broken = true;
		const c = await withFaultyEngine(() => broken);
		expect(c.lockScriptSync('头发', 'zh-Hant')).toBe('头发');
		broken = false;
		expect(c.lockScriptSync('头发', 'zh-Hant')).toBe('頭髮');
	});

	it('OpenCC: sync answers null, async and lock answer the input', async () => {
		vi.resetModules();
		vi.doMock('opencc-js', () => {
			const Converter = () => () => {
				throw new Error('opencc fault');
			};
			return { default: { Converter }, Converter };
		});
		const o = await import('../src/opencc.js');
		const c = await import('../src/convert.js');
		expect(await o.convertWithConfig('头发\n占卜', 's2t')).toBe('头发\n占卜');
		expect(o.isConfigWarm('s2t')).toBe(true);
		expect(o.convertWithConfigSync('头发', 's2t')).toBeNull();
		expect(c.lockScriptSync('头发', 'zh-Hant', { engine: 'opencc' })).toBe('头发');
	});

	it('the CJS engine fallback converts both ways when the ESM build cannot load', async () => {
		vi.resetModules();
		const real = await vi.importActual<typeof import('node:module')>('node:module');
		const required: string[] = [];
		vi.doMock('node:module', () => ({
			...real,
			createRequire: (from: string) => {
				const req = real.createRequire(from);
				return (id: string) => {
					required.push(id);
					return req(id);
				};
			}
		}));
		vi.doMock(ESM, () => {
			throw new Error('ERR_UNSUPPORTED_DIR_IMPORT');
		});
		const c = await import('../src/convert.js');
		await c.warmScript('zh-Hans'); // one at a time, as above
		expect(await c.s2tConvertLines(['头发', '周杰倫'])).toEqual(['頭髮', '周杰倫']);
		expect(await c.t2sConvertLines(['頭髮'])).toEqual(['头发']);
		expect(required.filter((id) => id === 'tongwen-core/cjs/converter/index.js')).toHaveLength(2);
	});
});

describe('findConversionHacks — a gate, so it must not pass blind', () => {
	const DICT = 'opencc-js/dict/TSCharacters';
	afterEach(() => {
		vi.doUnmock(DICT);
		vi.resetModules();
	});

	it('REJECTS when its tables cannot load, then recovers', async () => {
		vi.resetModules();
		vi.doMock(DICT, () => {
			throw new Error('chunk load failed');
		});
		const hack = await import('../src/hack.js');
		await expect(hack.findConversionHacks("s.replace('佔', '占')")).rejects.toThrow();

		vi.doUnmock(DICT);
		expect(await hack.findConversionHacks("s.replace('佔', '占')")).toHaveLength(1);
	});

	it('reports every patch of a mixed file, in line order, with its own line', async () => {
		const src = [
			"import { lockScriptSync } from '@dawn-studio/zh-convert';",
			"const PH = '\\u{E000}';",
			"const FIX = { 佔: '占' };",
			"lockScriptSync(s, t, { protectedWords: ['占'] });",
			"out.replace('佔', '占').replace('裏', '里');"
		].join('\n');
		expect((await findConversionHacks(src)).map((h) => [h.line, h.kind])).toEqual([
			[2, 'shield'],
			[3, 'table'],
			[4, 'wordlist'],
			[5, 'replace'],
			[5, 'replace']
		]);
	});

	it.each(["# re.sub('佔', '占', s)", "<!-- { 佔: '占' } -->", '', "s.replace(/x/, '發')", '{ 佔: "占領" }'])('clean: %j', async (src) => {
		expect(await findConversionHacks(src)).toEqual([]);
	});

	// SUSPECTED BUG (silent pass): only an expression-bodied arrow is matched,
	// so the same patch with a function body goes through the gate.
	it.fails.each(["s.replace(/佔/g, () => { return '占'; })", "s.replace(/佔/g, function () { return '占'; })"])(
		'catches a replacer with a body: %s',
		async (src) => {
			expect(await findConversionHacks(src)).toHaveLength(1);
		}
	);

	// SUSPECTED BUG (silent pass): tables built entry by entry are not seen.
	it.fails.each(["map.set('佔', '占')", "FIX['佔'] = '占'", "s.translate(str.maketrans('佔', '占'))"])(
		'catches a table built as %s',
		async (src) => {
			expect(await findConversionHacks(src)).toHaveLength(1);
		}
	);

	// SUSPECTED BUG (false alarm): a comment is recognised only at line start.
	it.fails.each(["/*\n  s.replace('佔', '占')\n*/", "run(); // was s.replace('佔', '占')"])('ignores commented-out code: %j', async (src) => {
		expect(await findConversionHacks(src)).toEqual([]);
	});
});

describe('text that already holds private-use characters', () => {
	it.each(['\uE0000\uE001', '\uE0007\uE001', '\uE000', '\uE001\uE000'])('%j next to a protected word survives', async (pua) => {
		await warmScript('zh-Hant');
		expect(lockScriptSync(`${pua}占卜头发${pua}`, 'zh-Hant')).toBe(`${pua}占卜頭髮${pua}`);
	});
});

describe('leak positions', () => {
	it('index is a UTF-16 offset into the whole input, across CRLF and astral characters', async () => {
		const text = '𠮷\r\n国の\r\n𠮷头';
		const [leak, ...rest] = await findScriptLeaks(text, 'zh-Hant');
		expect(rest).toEqual([]);
		expect(leak).toMatchObject({ char: '头', line: 3, expected: '頭' });
		expect(text.slice(leak!.index, leak!.index + 1)).toBe('头');
	});
});

describe('zh-leak-lint — several inputs, live pages', () => {
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	afterEach(() => {
		log.mockClear();
		vi.unstubAllGlobals();
	});
	const page = (body: string, type = 'text/html') => new Response(body, { headers: { 'content-type': type } });
	const lines = () => log.mock.calls.map((c) => String(c[0]).split(/\s/)[0]);

	it('one bad page fails the run without hiding the pages after it', async () => {
		const pages: Record<string, () => Response> = {
			'https://x.test/leak': () => page('<html lang="zh-HK"><p>&#22836;</p></html>'),
			'https://x.test/bad': () => page('<html lang="zh-HK"><p>&#x110000;</p></html>'),
			'https://x.test/ok': () => page('<html lang="zh-HK"><p>頭髮</p></html>')
		};
		vi.stubGlobal('fetch', vi.fn(async (u: string) => pages[u]!()));
		expect(await main(Object.keys(pages))).toBe(1);
		expect(lines()).toEqual(['LEAK', 'FAIL', 'ok']);
	});

	it('a network error is FAIL; --script=… lints a plain-text response', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('ENOTFOUND'))));
		expect(await main(['https://x.test/'])).toBe(1);
		vi.stubGlobal('fetch', vi.fn(async () => page('头发', 'text/plain')));
		expect(await main(['--script=zh-Hant', 'https://x.test/a.txt'])).toBe(1);
		expect(await main(['--script=zh-Hans', 'https://x.test/a.txt'])).toBe(0);
		expect(lines()).toEqual(['FAIL', 'LEAK', 'ok']);
	});
});

describe('files', () => {
	it.each([
		['a.html', '<p>头发</p>', '<p>頭髮</p>'],
		['a.json', '{"a":"头发"}', '{"a":"頭髮"}'],
		['a.srt', '1\n00:00:01,000 --> 00:00:02,000\n头发', '1\n00:00:01,000 --> 00:00:02,000\n頭髮']
	])('%s: bytes in, bytes out', async (name, src, expected) => {
		const out = await convertFile(strToU8(src), name, 'zh-Hant');
		expect(out).toBeInstanceOf(Uint8Array);
		expect(strFromU8(out as Uint8Array)).toBe(expected);
	});

	it('fileFormatOf reads the last extension, through paths, case and spaces', () => {
		expect(['C:\\字幕\\头发.SRT', ' a.b.docx ', '.txt', 'docx', 'a.b/c', 'a.txt?x=1'].map(fileFormatOf)).toEqual([
			'srt', 'docx', 'txt', 'docx', null, null
		]);
	});

	it('epub: mimetype is stored uncompressed, as the spec requires', async () => {
		const out = await convertEpub(
			zipSync({ 'a.xhtml': strToU8('<p>头发</p>'), mimetype: strToU8('application/epub+zip') }),
			'zh-Hant'
		);
		// Local file header: method at 8 (0 = stored), name at 30, then the raw data.
		expect([out[8], out[9]]).toEqual([0, 0]);
		expect(strFromU8(out.slice(30, 58))).toBe('mimetypeapplication/epub+zip');
		expect(strFromU8(unzipSync(out)['a.xhtml']!)).toBe('<p>頭髮</p>');
	});

	// SUSPECTED BUG: {\fn…} blocks are shielded because converting a font name
	// breaks the reference, but the Style: line naming the same font is not.
	it.fails('ass: the font name in a Style: line is left alone', async () => {
		expect(await convertSubtitleText('Style: Main,微软雅黑,20', 'ass', 'zh-Hant')).toBe('Style: Main,微软雅黑,20');
	});

	// SUSPECTED BUG: the style is renamed where it is defined, not in {\r…}.
	it.fails('ass: a {\\r…} reset still names a style that exists', async () => {
		const out = await convertSubtitleText('Style: 说明,Arial,20\nDialogue: 0,0:00:01.00,0:00:02.00,说明,,0,0,0,,{\\r说明}头发', 'ass', 'zh-Hant');
		expect(/\{\\r([^}]*)\}/.exec(out)![1]).toBe(/^Style: ([^,]*)/.exec(out)![1]);
	});

	// SUSPECTED BUG: the same font reference in SubRip markup.
	it.fails('srt: <font face="…"> is left alone', async () => {
		expect(await convertSubtitleText('<font face="微软雅黑">头发</font>', 'srt', 'zh-Hant')).toBe('<font face="微软雅黑">頭髮</font>');
	});

	// SUSPECTED BUG: re-serialising turns every CRLF into LF.
	it.fails('json: CRLF line endings are kept', async () => {
		expect(await convertJsonText('{\r\n  "a": "头发"\r\n}\r\n', 'zh-Hant')).toBe('{\r\n  "a": "頭髮"\r\n}\r\n');
	});
});
