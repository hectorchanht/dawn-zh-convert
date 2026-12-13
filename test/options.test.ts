import { describe, it, expect, beforeAll } from 'vitest';
// CONFIG-SURFACE (conv-458): every knob is an option, every default a frozen
// export the code reads. Each test fails if its knob stops being honoured.
import {
	DEFAULT_CONVERT_OPTIONS,
	DEFAULT_DETECT_OPTIONS,
	DEFAULT_FILE_CONVERT_OPTIONS,
	T2S_PHRASE_CORRECTIONS,
	PROTECTED_WORDS,
	detectLang,
	lockScriptSync,
	s2tConvertLines,
	t2sConvertLines,
	convertWithConfig,
	convertJsonText,
	warmScript
} from '../src/index.js';

beforeAll(async () => {
	await warmScript('zh-Hant');
	await warmScript('zh-Hans');
});

const t2s = async (s: string, o?: object) => (await t2sConvertLines([s], o))[0];
const s2t = async (s: string, o?: object) => (await s2tConvertLines([s], o))[0];

describe('default objects', () => {
	it('DEFAULT_CONVERT_OPTIONS is frozen, deep, and holds today\'s defaults', () => {
		expect(Object.isFrozen(DEFAULT_CONVERT_OPTIONS)).toBe(true);
		expect(Object.isFrozen(DEFAULT_CONVERT_OPTIONS.normalizers)).toBe(true);
		expect(Object.isFrozen(DEFAULT_CONVERT_OPTIONS.protectedWords)).toBe(true);
		expect(Object.isFrozen(DEFAULT_CONVERT_OPTIONS.phraseCorrections)).toBe(true);
		expect(Object.keys(DEFAULT_CONVERT_OPTIONS).sort()).toEqual([
			'engine',
			'guard',
			'includeBuiltinPhraseCorrections',
			'includeBuiltinProtected',
			'normalizers',
			'phraseCorrections',
			'protectedWords'
		]);
		expect(DEFAULT_CONVERT_OPTIONS.engine).toBe('tongwen');
		expect(DEFAULT_CONVERT_OPTIONS.normalizers).toEqual({ zhe: true, zhan: true });
		expect(DEFAULT_CONVERT_OPTIONS.includeBuiltinProtected).toBe(true);
		expect(DEFAULT_CONVERT_OPTIONS.includeBuiltinPhraseCorrections).toBe(true);
	});

	it('DEFAULT_DETECT_OPTIONS / DEFAULT_FILE_CONVERT_OPTIONS', () => {
		expect(Object.isFrozen(DEFAULT_DETECT_OPTIONS)).toBe(true);
		expect(DEFAULT_DETECT_OPTIONS).toEqual({ ambiguous: 'zh-Hant' });
		expect(Object.isFrozen(DEFAULT_FILE_CONVERT_OPTIONS)).toBe(true);
		expect(DEFAULT_FILE_CONVERT_OPTIONS.convertJsonKeys).toBe(false);
		expect(DEFAULT_FILE_CONVERT_OPTIONS.engine).toBe(DEFAULT_CONVERT_OPTIONS.engine);
	});

	it('passing the defaults explicitly changes nothing (backwards compatible)', async () => {
		const lines = ['混合著顯著的計畫', '他去占一次', '佔卜與占有', '头发', 'こんにちは'];
		for (const l of lines) {
			expect(lockScriptSync(l, 'zh-Hans', { ...DEFAULT_CONVERT_OPTIONS })).toBe(lockScriptSync(l, 'zh-Hans'));
			expect(lockScriptSync(l, 'zh-Hant', { ...DEFAULT_CONVERT_OPTIONS })).toBe(lockScriptSync(l, 'zh-Hant'));
		}
		expect(await t2sConvertLines(lines, {})).toEqual(await t2sConvertLines(lines));
	});
});

describe('normalizers', () => {
	it('zhe: durative 著 → 着 by default; off keeps the engine output', async () => {
		expect(await t2s('混合著')).toBe('混合着');
		expect(await t2s('混合著', { normalizers: { zhe: false } })).toContain('著');
		// zhù-reading compounds are untouched either way
		expect(await t2s('著名', { normalizers: { zhe: false } })).toBe('著名');
	});

	it('zhan: 占有 → 佔有 and stale 佔卜 → 占卜 by default; off skips both', async () => {
		expect(await s2t('占有')).toBe('佔有');
		expect(await s2t('佔卜')).toBe('占卜');
		expect(await s2t('占有', { normalizers: { zhan: false } })).toBe('占有');
		expect(await s2t('佔卜', { normalizers: { zhan: false } })).toBe('佔卜');
	});

	it('one switch off leaves the other on', async () => {
		expect(await s2t('佔卜', { normalizers: { zhe: false } })).toBe('占卜');
		expect(await t2s('混合著', { normalizers: { zhan: false } })).toBe('混合着');
	});
});

describe('protected words', () => {
	it('built-in 占 is protected by default; includeBuiltinProtected:false drops it', async () => {
		expect(PROTECTED_WORDS).toContain('占');
		expect(await s2t('他去占一次')).toBe('他去占一次');
		expect(await s2t('他去占一次', { includeBuiltinProtected: false })).toBe('他去佔一次');
	});

	it('extras still apply with the built-ins dropped', async () => {
		const o = { includeBuiltinProtected: false, protectedWords: ['头发'] };
		expect(await s2t('头发占', o)).toBe('头发佔');
	});
});

describe('phrase corrections', () => {
	it('built-in table applies by default; includeBuiltinPhraseCorrections:false skips it', async () => {
		expect(T2S_PHRASE_CORRECTIONS['计画']).toBe('计划');
		expect(await t2s('計畫')).toBe('计划');
		expect(await t2s('計畫', { includeBuiltinPhraseCorrections: false })).toBe('计画');
	});

	it('extras extend the table; same key overrides the built-in', async () => {
		expect(await t2s('訊息', { phraseCorrections: { 讯息: '信息' } })).toBe('信息');
		expect(await t2s('計畫', { phraseCorrections: { 计画: '规划' } })).toBe('规划');
		// built-ins still on alongside an unrelated extra
		expect(await t2s('計畫', { phraseCorrections: { 讯息: '信息' } })).toBe('计划');
	});

	it('an empty key is ignored, not a crash', async () => {
		expect(await t2s('計畫', { phraseCorrections: { '': 'x' } })).toBe('计划');
	});

	it('the OpenCC engine honours the same knobs', async () => {
		expect(await convertWithConfig('訊息', 't2s', { phraseCorrections: { 讯息: '信息' } })).toBe('信息');
		expect(await convertWithConfig('占有', 's2t', { normalizers: { zhan: false } })).toBe('占有');
		expect(await convertWithConfig('占有', 's2t')).toBe('佔有');
	});
});

describe('detectLang ambiguous', () => {
	it('ambiguous Han defaults to zh-Hant; { ambiguous } overrides', () => {
		expect(detectLang('中文')).toBe('zh-Hant');
		expect(detectLang('中文', { ambiguous: 'zh-Hans' })).toBe('zh-Hans');
		expect(detectLang('中文', { ambiguous: DEFAULT_DETECT_OPTIONS.ambiguous })).toBe('zh-Hant');
	});

	it('a clear signal wins over the ambiguous default', () => {
		expect(detectLang('简体', { ambiguous: 'zh-Hant' })).toBe('zh-Hans');
		expect(detectLang('繁體', { ambiguous: 'zh-Hans' })).toBe('zh-Hant');
		expect(detectLang('こんにちは', { ambiguous: 'zh-Hans' })).toBe('ja');
	});
});

describe('file options', () => {
	it('convertJsonKeys defaults to DEFAULT_FILE_CONVERT_OPTIONS (false)', async () => {
		const out = await convertJsonText('{"头发":"头发"}', 'zh-Hant');
		expect(JSON.parse(out)).toEqual({ 头发: '頭髮' });
		const keys = await convertJsonText('{"头发":"头发"}', 'zh-Hant', { convertJsonKeys: true });
		expect(JSON.parse(keys)).toEqual({ 頭髮: '頭髮' });
	});
});
