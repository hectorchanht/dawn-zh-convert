import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import stRaw from 'opencc-js/dict/STCharacters';
import tsRaw from 'opencc-js/dict/TSCharacters';
import { htmlToText } from '../src/cli.js';
import { lockScriptSync, s2tConvertLines, t2sConvertLines, warmScript } from '../src/convert.js';
import { convertDocx, convertHtml, convertJsonText, convertPlainText, convertPptx, convertSubtitleText } from '../src/file.js';
import { findScriptLeaksSync, warmLeakLint } from '../src/leak.js';
import { convertWithConfig, warmConfig } from '../src/opencc.js';

// Coverage gap pass 2026-12-22 — seam map and remaining gaps:
// .planning/audits/coverage-2026-12-22.md. Product code untouched. `it.fails`
// marks a SUSPECTED BUG: the test states the behaviour we want and currently
// fails; once fixed, vitest reports an unexpected pass — flip it to `it`.

vi.setConfig({ testTimeout: 30_000, hookTimeout: 120_000 });

const require = createRequire(import.meta.url);
const repo = fileURLToPath(new URL('..', import.meta.url));

describe('the BUILT package in plain Node (every other test runs src/ through Vite)', () => {
	let dir = '';
	const node = (...args: string[]) => {
		const r = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
		return { code: r.status, out: r.stdout, err: r.stderr };
	};
	const evalModule = (code: string) => node('--input-type=module', '-e', code);

	beforeAll(() => {
		// A throwaway copy: the test never writes to (or trusts) the repo's own dist/.
		dir = realpathSync(mkdtempSync(join(tmpdir(), 'zh-convert-pkg-')));
		for (const f of ['package.json', 'tsconfig.json', 'README.md', 'src']) cpSync(join(repo, f), join(dir, f), { recursive: true });
		const tsPkg = require.resolve('typescript/package.json');
		symlinkSync(dirname(dirname(tsPkg)), join(dir, 'node_modules'));
		const built = node(join(dirname(tsPkg), 'bin/tsc'), '-p', 'tsconfig.json');
		expect(built.code, built.out + built.err).toBe(0);
		mkdirSync(join(dir, 'bin'));
		symlinkSync('../dist/cli.js', join(dir, 'bin/zh-leak-lint')); // what npm does for "bin"
	});
	afterAll(() => {
		if (dir) rmSync(dir, { recursive: true, force: true });
	});

	it('imports by package name and converts both ways (tongwen engine + JSON dicts load outside a bundler)', () => {
		const r = evalModule(`
			import { s2tConvertLines, t2sConvertLines, convertWithConfig, convertFile } from '@dawn-studio/zh-convert';
			console.log(JSON.stringify([
				await s2tConvertLines(['头发']), await t2sConvertLines(['止戰之殤']),
				await convertWithConfig('鼠标', 's2twp'), await convertFile('头发', 'a.txt', 'zh-Hant')
			]));`);
		expect(r.code, r.err).toBe(0);
		expect(JSON.parse(r.out)).toEqual([['頭髮'], ['止战之殇'], '滑鼠', '頭髮']);
	});

	it('exports every name in the README API table', () => {
		const api = readFileSync(join(repo, 'README.md'), 'utf8').split('## API')[1]!.split('\n## ')[0]!;
		const names = new Set<string>();
		for (const row of api.split('\n').filter((l) => l.startsWith('| `')))
			for (const m of row.split(' | ')[0]!.matchAll(/`(\w+)/g)) names.add(m[1]!);
		expect(names.size).toBeGreaterThan(20);
		const r = evalModule(`import * as z from '@dawn-studio/zh-convert'; console.log(JSON.stringify(Object.keys(z)));`);
		expect(r.code, r.err).toBe(0);
		const exported = JSON.parse(r.out) as string[];
		expect([...names].filter((n) => !exported.includes(n))).toEqual([]);
	});

	it('package.json entry points exist after a build', () => {
		const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
		for (const p of [pkg.main, pkg.types, pkg.exports['.'].default, pkg.exports['.'].types, pkg.bin['zh-leak-lint']])
			expect(existsSync(join(dir, p)), p).toBe(true);
	});

	it('zh-leak-lint run as an installed bin: real exit codes 0 / 1 / 2', () => {
		expect(readFileSync(join(dir, 'dist/cli.js'), 'utf8')).toMatch(/^#!\/usr\/bin\/env node\n/);
		const fx = (n: string) => join(repo, 'test/fixtures', n);
		const clean = node('bin/zh-leak-lint', fx('zht-clean.html'));
		expect([clean.code, clean.out.slice(0, 2)]).toEqual([0, 'ok']);
		const seeded = node('bin/zh-leak-lint', fx('zht-seeded.html'));
		expect([seeded.code, seeded.out.slice(0, 4)]).toEqual([1, 'LEAK']);
		expect(node('bin/zh-leak-lint').code).toBe(2);
	});
});

describe('t2s dictionary load failure', () => {
	afterEach(() => {
		vi.doUnmock('tongwen-dict/dist/t2s-char.min.json');
		vi.resetModules();
	});

	it('warmers swallow it, the lock stays identity, and a later warm recovers', async () => {
		vi.resetModules();
		vi.doMock('tongwen-dict/dist/t2s-char.min.json', () => {
			throw new Error('chunk load failed');
		});
		const c = await import('../src/convert.js');
		c.warmT2S();
		await expect(c.warmScript('zh-Hans')).resolves.toBeUndefined();
		expect(c.lockScriptSync('頭髮', 'zh-Hans')).toBe('頭髮');
		// s2t still works without t2s (direct conversion, no merge)
		await expect(c.warmScript('zh-Hant')).resolves.toBeUndefined();
		expect(c.lockScriptSync('头发', 'zh-Hant')).toBe('頭髮');

		vi.doUnmock('tongwen-dict/dist/t2s-char.min.json');
		await c.warmScript('zh-Hans');
		expect(c.lockScriptSync('頭髮', 'zh-Hans')).toBe('头发');
	});
});

describe('seams whose removal no earlier test noticed (mutation survivors)', () => {
	it('OpenCC path: the default guard leaves a kana line alone although its kanji are convertible', async () => {
		expect(await convertWithConfig('国の会\n国会', 's2t')).toBe('国の会\n國會');
		expect(await convertWithConfig('国の会', 's2t', { guard: () => true })).toBe('國の會');
	});

	it('s2t merge: a phrase that changes length does not shift or truncate the rest of the line', async () => {
		expect(await s2tConvertLines(['公交车頭髮'])).toEqual(['公車頭髮']);
	});
});

describe('options reach every layer', () => {
	it('lockScriptSync honours an explicit OpenCC config, not just the direction default', async () => {
		await Promise.all([warmConfig('s2twp'), warmConfig('s2t')]);
		expect(lockScriptSync('鼠标', 'zh-Hant', { engine: 'opencc', config: 's2twp' })).toBe('滑鼠');
		expect(lockScriptSync('鼠标', 'zh-Hant', { engine: 'opencc' })).toBe('鼠標');
	});

	it('binary formats pass engine and protectedWords through to the converter', async () => {
		const docx = zipSync({ 'word/document.xml': strToU8('<w:t>鼠标头发</w:t>') });
		const out = await convertDocx(docx, 'zh-Hant', { engine: 'opencc', config: 's2twp', protectedWords: ['头发'] });
		expect(strFromU8(unzipSync(out)['word/document.xml']!)).toBe('<w:t>滑鼠头发</w:t>');
	});

	it('pptx: layouts, masters and docProps convert; charts and themes do not', async () => {
		const convertible = ['ppt/slideLayouts/slideLayout1.xml', 'ppt/slideMasters/slideMaster1.xml'];
		const verbatim = ['ppt/charts/chart1.xml', 'ppt/theme/theme1.xml'];
		const src = Object.fromEntries([...convertible, ...verbatim].map((n) => [n, strToU8('<a:t>头发</a:t>')]));
		src['docProps/core.xml'] = strToU8('<dc:title>头发</dc:title>');
		const out = unzipSync(await convertPptx(zipSync(src), 'zh-Hant'));
		for (const n of convertible) expect(strFromU8(out[n]!), n).toBe('<a:t>頭髮</a:t>');
		for (const n of verbatim) expect(strFromU8(out[n]!), n).toBe('<a:t>头发</a:t>');
		expect(strFromU8(out['docProps/core.xml']!)).toBe('<dc:title>頭髮</dc:title>');
	});
});

// Whole-table sweeps. The limits are today's counts: a dictionary bump or
// converter change that makes things worse fails; when a count drops, lower it.
describe('ratchets — converter over its complete dictionaries', () => {
	const keys = (raw: string) => raw.split('|').map((e) => e.split(' ')[0]!);
	const phrases = (name: string) => Object.keys(require(`tongwen-dict/dist/${name}.min.json`) as Record<string, string>);
	const basicHan = (c: string) => /^[\u4e00-\u9fff]$/.test(c);

	beforeAll(async () => {
		await Promise.all([warmScript('zh-Hant'), warmLeakLint()]);
	});

	it.each([
		['zh-Hant', stRaw, 189],
		['zh-Hans', tsRaw, 1]
	] as const)('%s: characters the lock leaves as a leak by its own lint', (script, raw, max) => {
		const all = keys(raw).filter(basicHan);
		expect(all.length).toBeGreaterThan(2000);
		const leaky = all.filter((k) => findScriptLeaksSync(lockScriptSync(k, script), script)!.length > 0);
		expect(leaky.length, leaky.join('')).toBeLessThanOrEqual(max);
	});

	it.each([
		['zh-Hant', 's2t-phrase', 26],
		['zh-Hans', 't2s-phrase', 31]
	] as const)('%s: phrases whose second lock changes the result again', (script, dict, max) => {
		const all = phrases(dict);
		expect(all.length).toBeGreaterThan(500);
		const unstable = all.filter((k) => {
			const once = lockScriptSync(k, script);
			return lockScriptSync(once, script) !== once;
		});
		expect(unstable.length, unstable.join(' ')).toBeLessThanOrEqual(max);
	});
});

describe('SUSPECTED BUGS found by this pass', () => {
	// tongwen's char pass turns 著 into 着 before ZHE_KEEP_COMPOUNDS runs, so
	// text that is already correct Simplified is damaged (README: "No-op on
	// already-Simplified input").
	it.fails.each(['专著', '编著', '论著', '著书', '著称', '遗著', '著录'])('t2s leaves already-Simplified %s alone', async (w) => {
		expect(await t2sConvertLines([w])).toEqual([w]);
	});

	// The t2s phrase table maps the short Taiwan name to the long one, and the
	// short one is a prefix of the already-Simplified name.
	it.fails.each(['塔吉克斯坦', '厄瓜多尔'])('t2s does not duplicate the end of %s', async (w) => {
		expect(await t2sConvertLines([w])).toEqual([w]);
	});

	it.fails('t2s leaves already-Simplified 乾清宫 alone', async () => {
		expect(await t2sConvertLines(['乾清宫'])).toEqual(['乾清宫']);
	});

	// s2tMerge assumes phrase maps keep length; 226 s2t phrases do not. One of
	// them anywhere on the line drops the whole line to direct s2t, which
	// respells names the merge exists to protect: 周杰倫 → 周傑倫.
	it.fails('a length-changing phrase (公交车 → 公車) does not respell 周杰倫 on the same line', async () => {
		expect(await s2tConvertLines(['周杰倫坐公交车'])).toEqual(['周杰倫坐公車']);
	});

	it.fails('s2t converts 强 in 强类型 (output 强型別 fails our own leak lint)', async () => {
		expect((await s2tConvertLines(['强类型']))[0]).not.toContain('强');
	});

	// The tongwen batch path swallows a throwing opts.guard; these paths do not,
	// although each is documented as never throwing.
	const guard = () => {
		throw new Error('guard');
	};
	it.fails('lockScriptSync never throws, even when opts.guard does', async () => {
		await warmScript('zh-Hant');
		let out: unknown;
		try {
			out = lockScriptSync('头发', 'zh-Hant', { guard });
		} catch (e) {
			out = e;
		}
		expect(out).toBe('头发');
	});
	it.fails('convertWithConfig never throws, even when opts.guard does', async () => {
		expect(await convertWithConfig('头发', 's2t', { guard }).catch((e) => e)).toBe('头发');
	});

	// Data loss: two keys that convert to the same text collapse into one.
	it.fails('convertJsonKeys does not drop an entry when two keys collide', async () => {
		const out = await convertJsonText('{"头发":1,"頭髮":2}', 'zh-Hant', { convertJsonKeys: true });
		expect(out).toContain('1');
	});

	// Silent pass: a submit button's label is its value attribute.
	it.fails('the lint reads <input type="submit" value="…">', () => {
		expect(htmlToText('<input type="submit" value="提交图">')).toContain('图');
	});
});

describe('never-throw at the file layer', () => {
	const guard = () => {
		throw new Error('guard');
	};
	const opts = { guard, engine: 'opencc' as const }; // the engine path that lets a guard error out

	it.each([
		['convertPlainText', '头发', (s: string) => convertPlainText(s, 'zh-Hant', opts)],
		['convertSubtitleText srt', '头发', (s: string) => convertSubtitleText(s, 'srt', 'zh-Hant', opts)],
		['convertSubtitleText ass', '{\\i1}头发', (s: string) => convertSubtitleText(s, 'ass', 'zh-Hant', opts)],
		['convertHtml', '<p>头发</p>', (s: string) => convertHtml(s, 'zh-Hant', opts)],
		['convertJsonText', '{"a":"头发"}', (s: string) => convertJsonText(s, 'zh-Hant', opts)]
	])('%s returns its input when conversion faults', async (_name, src, run) => {
		expect(await run(src)).toBe(src);
	});

	it('convertDocx returns the same bytes when conversion faults', async () => {
		const docx = zipSync({ 'word/document.xml': strToU8('<w:t>头发</w:t>') });
		expect(await convertDocx(docx, 'zh-Hant', opts)).toBe(docx);
	});
});
