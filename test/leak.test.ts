import { describe, it, expect } from 'vitest';
import {
	findScriptLeaks,
	findScriptLeaksSync,
	warmLeakLint,
	formatScriptLeaks,
	SHARED_HANZI
} from '../src/leak.js';
import { lockScriptSync, warmScript } from '../src/convert.js';
import ST from 'opencc-js/dict/STCharacters';
import TS from 'opencc-js/dict/TSCharacters';

// The acceptance fixtures (conversion conv-456): a seeded 簡體 leak in a zht
// fixture must FAIL the lint; the clean fixture must PASS.
const ZHT_CLEAN = [
	'八字命盤排盤：年柱、月柱、日柱、時柱。',
	'紫微斗數十二宮，命宮主星與四化。',
	'吉凶占卜，于氏在台灣公里外；著作與後記。',
	'設定 · 語言 · 繁體中文'
].join('\n');
const ZHT_SEEDED = ZHT_CLEAN.replace('命盤', '命盘').replace('語言', '语言');

const ZHS_CLEAN = ['八字命盘排盘：年柱、月柱、日柱、时柱。', '紫微斗数十二宫，命宫主星与四化。', '显著、乾坤'].join('\n');
const ZHS_SEEDED = ZHS_CLEAN.replace('命盘', '命盤');

describe('findScriptLeaks — acceptance fixtures', () => {
	it('clean zht fixture passes', async () => {
		expect(await findScriptLeaks(ZHT_CLEAN, 'zh-Hant')).toEqual([]);
	});

	it('seeded 簡體 leak in zht fixture fails, naming each char, line and fix', async () => {
		const leaks = await findScriptLeaks(ZHT_SEEDED, 'zh-Hant');
		expect(leaks.map((l) => [l.char, l.expected, l.line])).toEqual([
			['盘', '盤', 1],
			['语', '語', 4]
		]);
		expect(ZHT_SEEDED.slice(leaks[0]!.index, leaks[0]!.index + 1)).toBe('盘');
		expect(formatScriptLeaks(leaks, 'fixture')).toContain('fixture: line 1: 盘 → 盤');
	});

	it('clean zhs fixture passes', async () => {
		expect(await findScriptLeaks(ZHS_CLEAN, 'zh-Hans')).toEqual([]);
	});

	it('seeded 繁體 leak in zhs fixture fails', async () => {
		const leaks = await findScriptLeaks(ZHS_SEEDED, 'zh-Hans');
		expect(leaks.map((l) => l.char)).toEqual(['盤']);
	});
});

describe('findScriptLeaks — scope', () => {
	it('skips Japanese (kana) and Korean lines', async () => {
		expect(await findScriptLeaks('国の歴史を学ぶ\n한국어 国', 'zh-Hant')).toEqual([]);
	});

	it('ignores Latin, digits, punctuation and empty input', async () => {
		expect(await findScriptLeaks('', 'zh-Hant')).toEqual([]);
		expect(await findScriptLeaks('OpenMusic 2026 — ok!', 'zh-Hans')).toEqual([]);
	});

	it('every SHARED_HANZI char is a real table key (the list cannot rot)', () => {
		const keys = (raw: string) => new Set(raw.split('|').map((e) => e.split(' ')[0]));
		const st = keys(ST);
		const ts = keys(TS);
		const missHant = [...SHARED_HANZI['zh-Hant']].filter((c) => !st.has(c));
		const missHans = [...SHARED_HANZI['zh-Hans']].filter((c) => !ts.has(c));
		expect(missHant).toEqual([]);
		expect(missHans).toEqual([]);
	});

	it('the lint agrees with the converter: zh-Hant lock output is leak-free', async () => {
		await warmScript('zh-Hant');
		const simp = '这个应用让你学习八字命盘，紫微斗数与易经卦象，设置语言后显示繁体。';
		const locked = lockScriptSync(simp, 'zh-Hant');
		expect(locked).not.toBe(simp);
		expect(await findScriptLeaks(locked, 'zh-Hant')).toEqual([]);
		expect((await findScriptLeaks(simp, 'zh-Hant')).length).toBeGreaterThan(5);
	});

	it('the sync handle is published after warm', async () => {
		await warmLeakLint();
		expect(findScriptLeaksSync('盘', 'zh-Hant')?.map((l) => l.char)).toEqual(['盘']);
	});
});

describe('residual t2s pass (0.8.1) — leaks the lint found on a live zh-Hans page', () => {
	it('牀 → 床 and other variants tongwen t2s missed', async () => {
		await warmScript('zh-Hans');
		expect(lockScriptSync('皇帝的牀只有一米多寬', 'zh-Hans')).toBe('皇帝的床只有一米多宽');
		expect(lockScriptSync('起牀、峯巒、獎狀', 'zh-Hans')).toBe('起床、峰峦、奖状');
	});

	it('Cantonese 嗰 stays (its OpenCC target 𠮶 is not a basic-block char) and is not a leak', async () => {
		await warmScript('zh-Hans');
		expect(lockScriptSync('嗰度', 'zh-Hans')).toBe('嗰度');
		expect(await findScriptLeaks('嗰度', 'zh-Hans')).toEqual([]);
	});

	it('SHARED zh-Hans chars survive t2s (乾坤, 夥)', async () => {
		await warmScript('zh-Hans');
		expect(lockScriptSync('乾坤', 'zh-Hans')).toBe('乾坤');
	});

	it('zh-Hans lock output is leak-free on a mixed paragraph', async () => {
		await warmScript('zh-Hans');
		const t = '知命 · 八字紫微合參 · 文化與自我反思工具，非宿命預測。皇帝的牀，峯頂。';
		expect(await findScriptLeaks(lockScriptSync(t, 'zh-Hans'), 'zh-Hans')).toEqual([]);
	});
});

describe('fleet sweep 2026-12-13 false positives (0.8.2)', () => {
	it('Cantonese 吓 (試吓, goldenseam) is not a zh-Hant leak', async () => {
		expect(await findScriptLeaks('縫入甲格（試吓換走兜嗰塊）', 'zh-Hant')).toEqual([]);
	});
});
