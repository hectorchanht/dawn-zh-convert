import { describe, expect, it } from 'vitest';
import {
	OPENCC_CONFIGS,
	PROTECTED_WORDS,
	convertSubtitleText,
	convertWithConfig,
	lockScriptSync,
	s2tConvertLines,
	t2sConvertLines,
	warmScript
} from '../src/index.js';

// The block list (conv-688): words that no locale change may alter. It lives in
// PROTECTED_WORDS and nowhere else; every entry added there is covered here
// without a new test. conv-689 (Hector 2026-10-23): 「佔 should stay as 占」.

const engines: [string, (s: string) => Promise<string>][] = [
	['tongwen s2t', async (s) => (await s2tConvertLines([s]))[0]!],
	['tongwen t2s', async (s) => (await t2sConvertLines([s]))[0]!],
	...OPENCC_CONFIGS.map((c): [string, (s: string) => Promise<string>] => [
		`opencc ${c.name}`,
		(s) => convertWithConfig(s, c.name)
	])
];

describe('block list — every entry, every engine, every direction', () => {
	it('holds 占 and cannot be changed by an app', () => {
		expect(PROTECTED_WORDS).toContain('占');
		expect(Object.isFrozen(PROTECTED_WORDS)).toBe(true);
	});

	describe.each([...PROTECTED_WORDS])('%s', (w) => {
		it.each(engines)('%s leaves it unchanged, alone and between converted words', async (_n, convert) => {
			expect(await convert(w)).toBe(w);
			for (const [before, after] of [['头发', '头发'], ['頭髮', '頭髮'], ['去', '一卦'], ['0', '1']]) {
				const out = await convert(`中${before}${w}${after}`);
				expect(out).toContain(w);
				expect(out.split(w)).toHaveLength(2);
			}
		});

		it('round-trips in both directions', async () => {
			await Promise.all([warmScript('zh-Hant'), warmScript('zh-Hans')]);
			const hant = `頭髮${w}簡體`;
			const hans = `头发${w}简体`;
			expect(lockScriptSync(hans, 'zh-Hant')).toBe(hant);
			expect(lockScriptSync(hant, 'zh-Hans')).toBe(hans);
			expect(lockScriptSync(lockScriptSync(hant, 'zh-Hans'), 'zh-Hant')).toBe(hant);
			expect(lockScriptSync(lockScriptSync(hans, 'zh-Hant'), 'zh-Hans')).toBe(hans);
		});

		it('leaves ASS override blocks on the same line alone', async () => {
			const block = '{\\fn微软雅黑}';
			expect(await convertSubtitleText(`${block}${w}头发{\\i1}${w}`, 'ass', 'zh-Hant')).toBe(`${block}${w}頭髮{\\i1}${w}`);
		});
	});
});

describe('conv-689 — 佔 stays 占', () => {
	it.each(['易經占例庫', '占辭原文', '陳敬仲占', '占卜', '占卦', '去占一卦'])('%s: never becomes 佔', async (s) => {
		expect(await s2tConvertLines([s])).toEqual([s]);
		expect(await s2tConvertLines(await t2sConvertLines([s]))).toEqual([s]);
	});

	it.each([['易經佔例庫', '易經占例庫'], ['佔卜', '占卜'], ['佔卦', '占卦'], ['佔辭', '占辭']])(
		'%s (converted by an old build) is shown as %s',
		async (stale, right) => {
			expect(await s2tConvertLines([stale])).toEqual([right]);
		}
	);
});

describe('words an app adds with protectedWords', () => {
	it.each([[['0']], [['1', '占']], [['头发', '头']], [['a.b', '(', '$&']]])('%j do not corrupt the block list or each other', async (words) => {
		const src = `占${words.join('占')}简体0`;
		expect(await s2tConvertLines([src], { protectedWords: words })).toEqual([src.replace('简体', '簡體')]);
	});
});
