// @dawn-studio/zh-convert — the config surface (conv-458).
//
// Every conversion knob's default lives HERE, once, as a frozen export the code
// itself reads — no second copy of a literal anywhere else. Both engines
// (tongwen in ./convert.ts, OpenCC in ./opencc.ts) resolve options and run
// post-processing through the helpers below, so they cannot drift apart.

import { detectLang } from './detect.js';
import { PROTECTED_WORDS, T2S_PHRASE_CORRECTIONS, normalizeZhanS2t, normalizeZheT2s } from './protect.js';
import type { OpenCCConfigName } from './opencc.js';

/** Which house normalizers run after conversion. */
export interface NormalizerOptions {
	/** t2s only: durative 著 → 着 outside the zhù-reading keep-compounds (著名, 顯著 …). */
	zhe?: boolean;
	/** s2t only: stale divination 佔卜/佔卦 … → 占, and 占有 → 佔有. */
	zhan?: boolean;
}

/**
 * Conversion options — the forward-compatible knob surface. Every exported
 * converter entry point accepts this; every key is optional and its default is
 * in `DEFAULT_CONVERT_OPTIONS`.
 */
export interface ConvertOptions {
	/**
	 * Line-eligibility predicate. Lines it rejects pass through untouched.
	 * Defaults to `isChineseLine` (kana/hangul-first classifier): a Japanese
	 * line with ZERO kana (pure kanji) still detects as Chinese and WILL be
	 * converted — override this guard if your app needs stricter screening.
	 */
	guard?: (text: string) => boolean;
	/**
	 * Extra words to protect from conversion, ADDED to PROTECTED_WORDS (unless
	 * `includeBuiltinProtected: false`). Protected words are swapped for
	 * placeholders before conversion and restored after — in EVERY direction.
	 */
	protectedWords?: readonly string[];
	/** Keep the built-in PROTECTED_WORDS (`占`). `false` protects only `protectedWords`. */
	includeBuiltinProtected?: boolean;
	/**
	 * Extra whole-phrase t2s fixes `{ wrong: right }`, applied to the Simplified
	 * output after conversion. Merged over T2S_PHRASE_CORRECTIONS (same key → yours wins).
	 */
	phraseCorrections?: Readonly<Record<string, string>>;
	/** Keep the built-in T2S_PHRASE_CORRECTIONS. `false` applies only `phraseCorrections`. */
	includeBuiltinPhraseCorrections?: boolean;
	/** Toggle the house normalizers (both on by default). */
	normalizers?: NormalizerOptions;
	/**
	 * Conversion engine. Default 'tongwen'. 'opencc' routes through the OpenCC
	 * engine: the async batch converters honour it directly; `lockScriptSync`
	 * honours it via the warm sync handle (`warmConfig(config)` first; cold → identity).
	 */
	engine?: 'tongwen' | 'opencc';
	/**
	 * OpenCC config name (only used when `engine: 'opencc'`). Defaults per
	 * entry point: 's2t' for s2t paths, 't2s' for t2s paths.
	 */
	config?: OpenCCConfigName;
}

/**
 * `true` only for detected Chinese ('zh-Hant' | 'zh-Hans') — kana/hangul lines
 * (Japanese/Korean) and empty / pure-Latin lines return false. The default guard.
 */
export function isChineseLine(text: string): boolean {
	const lang = detectLang(text);
	return lang === 'zh-Hant' || lang === 'zh-Hans';
}

const freezeList = <T>(a: T[]): readonly T[] => Object.freeze(a);

/** Every ConvertOptions default (`config` defaults per direction: 's2t' / 't2s'). */
export const DEFAULT_CONVERT_OPTIONS = Object.freeze({
	guard: isChineseLine as (text: string) => boolean,
	protectedWords: freezeList<string>([]),
	includeBuiltinProtected: true,
	phraseCorrections: Object.freeze({}) as Readonly<Record<string, string>>,
	includeBuiltinPhraseCorrections: true,
	normalizers: Object.freeze({ zhe: true, zhan: true }) as Readonly<Required<NormalizerOptions>>,
	engine: 'tongwen' as 'tongwen' | 'opencc'
});

/** The effective line guard. */
export function resolveGuard(opts?: ConvertOptions): (text: string) => boolean {
	return opts?.guard ?? DEFAULT_CONVERT_OPTIONS.guard;
}

/** The effective engine. */
export function resolveEngine(opts?: ConvertOptions): 'tongwen' | 'opencc' {
	return opts?.engine ?? DEFAULT_CONVERT_OPTIONS.engine;
}

/** The effective protected-word list (built-ins + extras, or extras only). */
export function resolveProtectedWords(opts?: ConvertOptions): readonly string[] {
	const extra = opts?.protectedWords ?? DEFAULT_CONVERT_OPTIONS.protectedWords;
	const builtin = opts?.includeBuiltinProtected ?? DEFAULT_CONVERT_OPTIONS.includeBuiltinProtected;
	if (!builtin) return extra;
	return extra.length > 0 ? [...PROTECTED_WORDS, ...extra] : PROTECTED_WORDS;
}

/** The effective t2s phrase-correction table (insertion order = apply order). */
export function resolvePhraseCorrections(opts?: ConvertOptions): Readonly<Record<string, string>> {
	const extra = opts?.phraseCorrections ?? DEFAULT_CONVERT_OPTIONS.phraseCorrections;
	const builtin = opts?.includeBuiltinPhraseCorrections ?? DEFAULT_CONVERT_OPTIONS.includeBuiltinPhraseCorrections;
	if (!builtin) return extra;
	return Object.keys(extra).length > 0 ? { ...T2S_PHRASE_CORRECTIONS, ...extra } : T2S_PHRASE_CORRECTIONS;
}

/** The effective normalizer switches. */
export function resolveNormalizers(opts?: ConvertOptions): Readonly<Required<NormalizerOptions>> {
	return { ...DEFAULT_CONVERT_OPTIONS.normalizers, ...opts?.normalizers };
}

/** Post-conversion house layer shared by both engines. */
export function postProcess(text: string, traditional: boolean, opts?: ConvertOptions): string {
	const n = resolveNormalizers(opts);
	if (traditional) return n.zhan ? normalizeZhanS2t(text) : text;
	return normalizeZheT2s(text, resolvePhraseCorrections(opts), n.zhe);
}
