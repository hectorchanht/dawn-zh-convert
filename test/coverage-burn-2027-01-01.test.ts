import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { htmlToText } from '../src/cli.js';
import { lockScriptSync, warmScript } from '../src/convert.js';
import { convertDocx, convertEpub, convertFile, convertHtml, convertJsonText, convertXlsx } from '../src/file.js';
import { findScriptLeaks } from '../src/leak.js';
import { convertWithConfigSync, warmConfig } from '../src/opencc.js';

// Coverage burn 2027-01-01 — gap list: .planning/audits/coverage-2027-01-01.md.
// Product code untouched. `it.fails` marks a SUSPECTED BUG: the test states the
// behaviour we want and currently fails; once fixed, vitest reports an
// unexpected pass — flip it to `it`.

vi.setConfig({ testTimeout: 30_000 });

beforeAll(async () => {
	await warmScript('zh-Hant');
	await Promise.all([warmConfig('s2t'), warmConfig('t2s')]);
});

describe('lazy loading — what each caller downloads', () => {
	const S2T = ['tongwen-dict/dist/s2t-char.min.json', 'tongwen-dict/dist/s2t-phrase.min.json'];
	const T2S = ['tongwen-dict/dist/t2s-char.min.json', 'tongwen-dict/dist/t2s-phrase.min.json'];
	const HEAVY = [...S2T, ...T2S, 'opencc-js/dict/STCharacters', 'opencc-js/dict/TSCharacters', 'opencc-js', 'fflate'];

	afterEach(() => {
		for (const id of HEAVY) vi.doUnmock(id);
		vi.resetModules();
	});

	/** The package entry point on fresh modules, plus the list of heavy modules loaded so far. */
	async function freshPackage() {
		vi.resetModules();
		const loaded: string[] = [];
		for (const id of HEAVY)
			vi.doMock(id, async () => {
				loaded.push(id);
				return { ...(await vi.importActual<object>(id)) };
			});
		return { z: await import('../src/index.js'), loaded };
	}

	it('importing the package and classifying text loads no dictionary, OpenCC or zip code', async () => {
		const { z, loaded } = await freshPackage();
		expect(z.detectLang('头发')).toBe('zh-Hans');
		expect(z.lockScriptSync('头发', 'zh-Hant')).toBe('头发'); // cold → identity
		expect(loaded).toEqual([]);
	});

	it('a t2s-only caller never loads the s2t tables, OpenCC or zip code', async () => {
		const { z, loaded } = await freshPackage();
		expect(await z.t2sConvertLines(['頭髮'])).toEqual(['头发']);
		expect([...loaded].sort()).toEqual([...T2S, 'opencc-js/dict/TSCharacters'].sort());
	});

	it('an OpenCC caller never loads the tongwen tables', async () => {
		const { z, loaded } = await freshPackage();
		expect(await z.convertWithConfig('头发', 's2t')).toBe('頭髮');
		expect(loaded).toEqual(['opencc-js']);
	});

	it('plain-text files never load zip code', async () => {
		const { z, loaded } = await freshPackage();
		expect(await z.convertFile('头发', 'a.txt', 'zh-Hant')).toBe('頭髮');
		expect(loaded).not.toContain('fflate');
		expect(loaded).not.toContain('opencc-js');
	});
});

describe('files — what the caller handed over stays intact', () => {
	it('a Buffer that is a view into a larger one converts only its own bytes, and is not written to', async () => {
		const whole = Buffer.from('国头发国');
		const out = await convertFile(whole.subarray(3, 9), 'a.txt', 'zh-Hant');
		expect(strFromU8(out as Uint8Array)).toBe('頭髮');
		expect(whole.toString()).toBe('国头发国');
	});

	it('epub: a chapter with a Chinese filename is still found by its manifest', async () => {
		const out = unzipSync(
			await convertEpub(
				zipSync({
					'OPS/头发.xhtml': strToU8('<p>头发</p>'),
					'OPS/c.opf': strToU8('<dc:title>头发</dc:title><item href="头发.xhtml"/>')
				}),
				'zh-Hant'
			)
		);
		expect(strFromU8(out['OPS/c.opf']!)).toBe('<dc:title>頭髮</dc:title><item href="头发.xhtml"/>');
		expect(strFromU8(out['OPS/头发.xhtml']!)).toBe('<p>頭髮</p>');
	});

	// SUSPECTED BUG: an Excel table stores its column names a second time, and
	// they must equal the header cells. Only the cells are converted.
	it.fails('xlsx: a table column is still named like its header cell', async () => {
		const out = unzipSync(
			await convertXlsx(
				zipSync({
					'xl/sharedStrings.xml': strToU8('<si><t>头发</t></si>'),
					'xl/tables/table1.xml': strToU8('<tableColumn id="1" name="头发"/>')
				}),
				'zh-Hant'
			)
		);
		const header = /<t>(.*?)<\/t>/.exec(strFromU8(out['xl/sharedStrings.xml']!))![1];
		expect(strFromU8(out['xl/tables/table1.xml']!)).toContain(`name="${header}"`);
	});

	// SUSPECTED BUG: "key order is preserved", but integer-like keys move to the front.
	it.fails('json: a numeric key keeps its place', async () => {
		expect(await convertJsonText('{"b":"头","1":"发"}', 'zh-Hant')).toBe('{"b":"頭","1":"發"}');
	});
});

describe('Japanese guard inside marked-up files', () => {
	it('html: a Japanese sentence in one text node is untouched', async () => {
		const html = '<p>日本の国会と学校</p>';
		expect(await convertHtml(html, 'zh-Hant')).toBe(html);
	});

	// SUSPECTED BUG: the guard sees one text node at a time, so a kanji-only piece
	// of a Japanese sentence (bold, a link, ruby) is taken for Chinese.
	it.fails.each(['<p>日本の<b>国会</b>です</p>', '<ruby>学校<rt>がっこう</rt></ruby>'])('html: %s is untouched', async (html) => {
		expect(await convertHtml(html, 'zh-Hant')).toBe(html);
	});

	// SUSPECTED BUG: the same, per Word run.
	it.fails('docx: a Japanese sentence split into runs is untouched', async () => {
		const xml = '<w:p><w:r><w:t>学校</w:t></w:r><w:r><w:t>の国会</w:t></w:r></w:p>';
		const out = await convertDocx(zipSync({ 'word/document.xml': strToU8(xml) }), 'zh-Hant');
		expect(strFromU8(unzipSync(out)['word/document.xml']!)).toBe(xml);
	});
});

describe('the house layer that runs after the engine', () => {
	// SUSPECTED BUG: protected words are restored BEFORE the house fixes run, so
	// those fixes rewrite them. README: "shielded from conversion in every direction".
	const overridden = [
		['占有', 'zh-Hant', 's2t'],
		['混合著', 'zh-Hans', 't2s'],
		['夥伴', 'zh-Hans', 't2s']
	] as const;
	it.fails.each(overridden)('tongwen: protectedWords keeps %s on the way to %s', (word, target) => {
		expect(lockScriptSync(word, target, { protectedWords: [word] })).toBe(word);
	});
	it.fails.each(overridden)('OpenCC: protectedWords keeps %s on the way to %s', (word, _target, config) => {
		expect(convertWithConfigSync(word, config, { protectedWords: [word] })).toBe(word);
	});

	it('佔領 and 霸佔 are kept in Traditional text', () => {
		expect(lockScriptSync('佔領、霸佔', 'zh-Hant')).toBe('佔領、霸佔');
	});

	// SUSPECTED BUG: the divination repair (起佔, 問佔, 佔法 …) looks at one
	// neighbouring character, so it also rewrites "occupy" after 起 or before 法.
	it.fails.each(['一起佔領', '發起佔領', '侵佔法國'])('already-Traditional %s is unchanged', (text) => {
		expect(lockScriptSync(text, 'zh-Hant')).toBe(text);
	});

	// SUSPECTED BUG: these zhù-reading words are missing from ZHE_KEEP_COMPOUNDS.
	it.fails.each(['成绩卓著', '臭名昭著', '拙著'])('already-Simplified %s keeps 著', (text) => {
		expect(lockScriptSync(text, 'zh-Hans')).toBe(text);
	});
});

describe('leak lint on a page that also shows Japanese', () => {
	const leaks = async (html: string) => (await findScriptLeaks(htmlToText(html), 'zh-Hant')).map((l) => l.char);

	it('kana in another block does not hide a leak', async () => {
		expect(await leaks('<p>头发</p><p>カラオケ</p>')).toEqual(['头', '发']);
	});

	// SUSPECTED BUG (silent pass): cells, options and labels are joined into one
	// line, and a line with any kana is skipped whole.
	it.fails.each([
		'<tr><td>头发</td><td>カラオケ</td></tr>',
		'<select><option>头发</option><option>にほんご</option></select>'
	])('kana next to it does not hide a leak: %s', async (html) => {
		expect(await leaks(html)).toEqual(['头', '发']);
	});
});
