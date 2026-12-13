import { describe, it, expect, vi, afterEach } from 'vitest';
import { fileURLToPath } from 'node:url';
import { htmlToText, scriptOfHtml, dropOtherScriptElements, main } from '../src/cli.js';

const fx = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

describe('zh-leak-lint CLI', () => {
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	const err = vi.spyOn(console, 'error').mockImplementation(() => {});
	afterEach(() => {
		log.mockClear();
		err.mockClear();
	});
	const out = () => log.mock.calls.map((c) => String(c[0])).join('\n');

	it('htmlToText keeps visible text + alt/aria, drops script/style bodies', () => {
		const html = '<html lang="zh-Hant"><title>標題</title><nav aria-label="主選單"></nav><p>正文 &amp; 內容</p><script>var 简="x"</script><style>.简{}</style><img alt="圖說"></html>';
		const t = htmlToText(html);
		expect(t).toContain('標題');
		expect(t).toContain('正文 & 內容');
		expect(t).toContain('主選單');
		expect(t).toContain('圖說');
		expect(t).not.toContain('简');
	});

	it('scriptOfHtml maps <html lang> to the promised UI script', () => {
		expect(scriptOfHtml('<html lang="zh-Hant">')).toBe('zh-Hant');
		expect(scriptOfHtml('<html lang="zh-HK">')).toBe('zh-Hant');
		expect(scriptOfHtml('<html lang="zh-CN">')).toBe('zh-Hans');
		expect(scriptOfHtml('<html lang="zh">')).toBeNull();
		expect(scriptOfHtml('<html lang="en">')).toBeNull();
	});

	it('clean zht page exits 0', async () => {
		expect(await main([fx('zht-clean.html')])).toBe(0);
		expect(out()).toMatch(/^ok {4}.*zht-clean\.html {2}\[zh-Hant\]/);
	});

	it('seeded zht page exits 1 and names each leak (text + alt)', async () => {
		expect(await main([fx('zht-seeded.html')])).toBe(1);
		expect(out()).toContain('LEAK');
		expect(out()).toContain('盘 → 盤');
		expect(out()).toContain('图 → 圖');
	});

	it('a page without a script in <html lang> is a skip, not a pass; --script forces it', async () => {
		expect(await main([fx('no-lang.html')])).toBe(0);
		expect(out()).toContain('skip');
		expect(await main(['--script', 'zh-Hant', fx('no-lang.html')])).toBe(1);
	});

	it('an unreadable input fails (never a silent pass); bad usage exits 2', async () => {
		expect(await main([fx('does-not-exist.html')])).toBe(1);
		expect(out()).toContain('FAIL');
		expect(await main([])).toBe(2);
		expect(await main(['--script', 'zh-XX', fx('zht-clean.html')])).toBe(2);
	});

	it('endonym rule: an element lang-marked with the other script is exempt', async () => {
		expect(await main([fx('zht-endonym.html')])).toBe(0);
		expect(dropOtherScriptElements('<b lang="zh-Hans">简</b><b lang="zh-Hant">繁</b>', 'zh-Hant')).toBe(' <b lang="zh-Hant">繁</b>');
		// unmarked 简 still leaks
		expect(await main(['--script', 'zh-Hant', fx('zht-seeded.html')])).toBe(1);
	});
});
