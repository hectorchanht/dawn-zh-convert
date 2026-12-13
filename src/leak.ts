// @dawn-studio/zh-convert — script-leak lint (added in 0.8.0).
//
// The display-layer rule (Dawn Playbook §E): an app renders every string
// pre-converted ONCE into the UI-selected script. This module is the automated
// check on that rule: given text that a surface renders under a zh-Hant UI, it
// finds Simplified-only characters (and, for a zh-Hans UI, Traditional-only
// ones). A finding = a surface skipped the display layer, or the converter
// missed a character.
//
//     import { findScriptLeaks } from '@dawn-studio/zh-convert';
//     await findScriptLeaks('命盘排盤', 'zh-Hant');
//     // → [{ char: '盘', index: 1, expected: '盤', line: 1, context: '命盘排盤' }]
//
// How a character is judged — character level, no phrase context:
//   - zh-Hant UI: a leak is a character that OpenCC's STCharacters table maps
//     to a DIFFERENT character (it has a Traditional form of its own) and that
//     is not also a standard Traditional character (SHARED_HANZI['zh-Hant']).
//   - zh-Hans UI: the mirror — TSCharacters keys that map elsewhere, minus
//     SHARED_HANZI['zh-Hans'].
//   - Lines with kana or hangul are Japanese/Korean and are skipped: 国 in a
//     Japanese line is shinjitai, not a leak.
//
// SHARED_HANZI exists because one Simplified character is often ALSO a normal
// Traditional character (里 in 公里, 台 in 台灣, 占 in 占卜, 凶 in 吉凶). Those
// cannot be judged one character at a time, so the lint never flags them —
// the converter (phrase-aware) is what handles them.
//
// FIX ROUTE (canon): a false positive or a missed leak is fixed HERE — extend
// SHARED_HANZI or the converter corpus, with a test — never with a per-app
// table or a third-party converter.
//
// Unlike the converters, this lint is NOT never-throw: it is a test tool, and
// a lint that silently passes when its tables fail to load is a broken gate.
// findScriptLeaks rejects if the tables cannot load.

import type { ZhScript } from './convert.js';

/** One leaked character. `index` is the UTF-16 offset into the whole input;
 *  `line` is 1-based; `context` is the line it sits on (trimmed to 40 chars
 *  around the hit). */
export interface ScriptLeak {
	char: string;
	index: number;
	line: number;
	expected: string;
	context: string;
}

/**
 * Characters that sit in the conversion tables but are ALSO standard in the
 * target script, so the lint never flags them on their own. Keyed by the UI
 * script the text is checked against.
 *
 *   zh-Hant: Simplified-table characters that are normal Traditional too
 *            (incl. Cantonese written usage: 吓 in 試吓 / 等吓).
 *   zh-Hans: Traditional-table characters that are normal Simplified too.
 */
export const SHARED_HANZI: Readonly<Record<ZhScript, string>> = Object.freeze({
	'zh-Hant':
		'于云余台干后斗范朴准里丑么仆凶几吁咸尸岳征恒杰涌游秘采郁辟雇岩峰群唇床挂晒栖洒涂痴皂粽羡吃占伙佣凄划厘咨夸帘昵杠柜灶炖熏瓮肴膻蝎跖霉吓',
	'zh-Hans': '乾夥'
});

type CharTable = Map<string, string>;

let tablesPromise: Promise<Record<ZhScript, CharTable>> | null = null;
let syncTables: Record<ZhScript, CharTable> | null = null;

/** True for a character in the CJK Unified Ideographs basic block
 *  (U+4E00–U+9FFF) — the characters real text is written in. */
function isBasicHan(c: string): boolean {
	const cp = c.codePointAt(0) ?? 0;
	return c.length === 1 && cp >= 0x4e00 && cp <= 0x9fff;
}

/**
 * Parse an opencc-js character dict ("k v|k v|…", first candidate only) into
 * the map the lint and the converter's residual pass share: only entries whose
 * target is a basic-block character (嗰 → 𠮶 is not a real-world correction),
 * minus `shared` (characters normal in the target script).
 */
export function parseOpenCCCharDict(raw: string, shared = ''): Map<string, string> {
	const m = new Map<string, string>();
	for (const entry of raw.split('|')) {
		const sp = entry.indexOf(' ');
		if (sp <= 0) continue;
		const k = entry.slice(0, sp);
		const v = entry.slice(sp + 1).split(' ')[0] ?? '';
		if (v && v !== k && isBasicHan(v)) m.set(k, v);
	}
	for (const c of shared) m.delete(c);
	return m;
}

function buildTables(st: string, ts: string): Record<ZhScript, CharTable> {
	return {
		'zh-Hant': parseOpenCCCharDict(st, SHARED_HANZI['zh-Hant']),
		'zh-Hans': parseOpenCCCharDict(ts, SHARED_HANZI['zh-Hans'])
	};
}

/** Load the character tables (lazy, memoized; ~150 KB, never in the initial
 *  bundle). Rejects if they cannot load — the lint must not pass blind. */
export function warmLeakLint(): Promise<void> {
	return loadTables().then(() => undefined);
}

function loadTables(): Promise<Record<ZhScript, CharTable>> {
	if (!tablesPromise) {
		tablesPromise = Promise.all([
			import('opencc-js/dict/STCharacters'),
			import('opencc-js/dict/TSCharacters')
		]).then(([st, ts]) => (syncTables = buildTables(st.default, ts.default)));
		tablesPromise.catch(() => {
			tablesPromise = null; // let a later call retry
		});
	}
	return tablesPromise;
}

const KANA_OR_HANGUL = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function scan(text: string, table: CharTable): ScriptLeak[] {
	const out: ScriptLeak[] = [];
	let offset = 0;
	let lineNo = 0;
	for (const line of text.split('\n')) {
		lineNo++;
		if (!KANA_OR_HANGUL.test(line)) {
			let i = 0;
			for (const ch of line) {
				const expected = table.get(ch);
				if (expected) {
					const from = Math.max(0, i - 20);
					out.push({
						char: ch,
						index: offset + i,
						line: lineNo,
						expected,
						context: line.slice(from, i + 20).trim()
					});
				}
				i += ch.length;
			}
		}
		offset += line.length + 1;
	}
	return out;
}

/**
 * Find characters in `text` that do not belong in a `uiScript` UI.
 * Empty array = clean. Rejects only if the lint tables cannot load.
 */
export async function findScriptLeaks(text: string, uiScript: ZhScript): Promise<ScriptLeak[]> {
	const tables = await loadTables();
	return text ? scan(text, tables[uiScript]) : [];
}

/** Sync variant: null until warmLeakLint() (or findScriptLeaks) has loaded
 *  the tables once. */
export function findScriptLeaksSync(text: string, uiScript: ZhScript): ScriptLeak[] | null {
	if (!syncTables) return null;
	return text ? scan(text, syncTables[uiScript]) : [];
}

/** Human-readable one-line-per-hit report, for test failure messages and the
 *  CLI. */
export function formatScriptLeaks(leaks: readonly ScriptLeak[], label = ''): string {
	const head = label ? `${label}: ` : '';
	return leaks
		.map((l) => `${head}line ${l.line}: ${l.char} → ${l.expected}  「${l.context}」`)
		.join('\n');
}
