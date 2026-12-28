// @dawn-studio/zh-convert — shared word-protection layer.
//
// Words in PROTECTED_WORDS must never be altered by ANY conversion engine
// (tongwen or OpenCC), in any direction. The mechanism: swap each protected
// word for a Private Use Area placeholder before conversion, restore it
// after — PUA chars and digits appear in no conversion dictionary, so the
// placeholders survive every engine untouched.
//
// Extracted from convert.ts in 0.5.0 so the OpenCC path (./opencc.ts) shares
// the exact same protection + 占-normalization as the tongwen path.

/**
 * THE block list: words that must NEVER be altered by conversion, in ANY
 * direction (no locale change — the block is script-agnostic). It lives here
 * and only here: an app that patches a word after conversion, or keeps its own
 * list, fails the hack lint (./hack.ts). To protect a word, add it to this
 * array; test/block-list.test.ts covers every entry by itself.
 *
 * Rationale: tongwen's s2t maps 占 → 佔, but divination vocabulary
 * (占卜/占卦/…) keeps 占 in Traditional. Blocking the single char covers
 * every compound, titles ("陳敬仲占") and verb use ("去占一卦").
 */
export const PROTECTED_WORDS: readonly string[] = Object.freeze(['占']);

// Placeholder wrap for protected text: PUA open/close + slot index. PUA chars
// and digits are in no tongwen dict, so they survive both directions untouched.
const PLACEHOLDER = /\uE000(\d+)\uE001/g;

/** A protected line: `text` goes through the engine, `restore` puts the originals back. */
export interface ProtectedText {
	text: string;
	restore: (s: string) => string;
}

/**
 * Swap every match of `pattern` for a placeholder. Placeholders already in the
 * text (an outer layer: ASS blocks around protected words) are left alone and
 * new slots are numbered after them, so nested layers never restore each
 * other's text. `pattern` must be global and must not match a placeholder.
 */
export function protectMatches(text: string, pattern: string): ProtectedText {
	let base = 0;
	for (const m of text.matchAll(PLACEHOLDER)) base = Math.max(base, Number(m[1]) + 1);
	const originals: string[] = [];
	// One pass, existing placeholders matched first: a protected digit can
	// never rewrite a slot number.
	const out = text.replace(new RegExp(`\uE000\\d+\uE001|${pattern}`, 'g'), (m) => {
		if (m[0] === '\uE000') return m;
		originals.push(m);
		return `\uE000${base + originals.length - 1}\uE001`;
	});
	if (originals.length === 0) return { text, restore: (s) => s };
	return { text: out, restore: (s) => s.replace(PLACEHOLDER, (m, i: string) => originals[Number(i) - base] ?? m) };
}

export function protectWords(text: string, words: readonly string[]): ProtectedText {
	const present = words.filter((w) => w && text.includes(w)).sort((a, b) => b.length - a.length);
	if (present.length === 0) return { text, restore: (s) => s };
	return protectMatches(text, present.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));
}

/**
 * s2t 後正規化(繁體路徑限定):
 * 1. 佔 → 占 reverse-normalization for divination compounds.
 *    佔卜/佔卦/… have no legitimate 佔 reading — always a mis-conversion of 占.
 *    佔有/佔領 etc. are untouched. This self-heals text converted BEFORE the
 *    PROTECTED_WORDS block existed (old caches, old records) on re-lock.
 * 2. 占有 → 佔有: the ONE phrase where 占 → 佔 is correct Traditional.
 *    (PROTECTED_WORDS shields 占, so this restores the phrase after conversion.)
 */
export function normalizeZhanS2t(text: string): string {
	return text
		.replace(/佔(?=[卜星卦例辭斷驗夢候法])/g, '占')
		.replace(/([起問善])佔/g, '$1占')
		.replace(/占有/g, '佔有');
}

/**
 * Compounds whose 著 (zhù/zhú reading — "to write / manifest") is CORRECT in
 * Simplified and must never become 着. Listed in BOTH script forms because
 * normalizeZheT2s runs on post-conversion text (mostly Simplified, but a
 * surviving Traditional spelling must also be recognised). NOTE: 合著
 * (co-authored) is deliberately ABSENT — as a bare substring it collides
 * with durative V+著 after 合-final verbs (混合著, 融合著), which is the
 * far more common case in prose; that collision is exactly how the
 * 2026-11-24 miss happened (a protectWords pass shielded 混合著's 著).
 */
export const ZHE_KEEP_COMPOUNDS: readonly string[] = [
	'著名', '著作', '顯著', '显著', '名著', '土著', '著稱', '著称',
	'著述', '著錄', '著录', '編著', '编著', '譯著', '译著', '專著',
	'专著', '論著', '论著', '原著', '巨著', '新著', '遺著', '遗著',
	'著者', '著書', '著书', '著譯', '著译', '著有'
];

const ZHE_KEEP_RE = new RegExp(`(${ZHE_KEEP_COMPOUNDS.join('|')})|著`, 'g');

/**
 * t2s 後正規化(簡體路徑限定):
 * 1. T2S_PHRASE_CORRECTIONS (below): whole-phrase fixes to tongwen's
 *    output (显着 → 显著, 夥伴 → 伙伴).
 * 2. Durative 著 (the zhe particle — V+著, 著呢, 執著, 穿著…) must be 着
 *    in Simplified, but the phrase table only covers some V+著 compounds
 *    (間隔著→间隔着 converts; 混合著 slips through unchanged — found by
 *    the trilingual-blog 驗+改 pass, 2026-11-24). Every 著 outside the
 *    zhù-reading keep-compounds converts to 着.
 * Runs post-conversion; already-Simplified 著名 etc. pass through
 * untouched, and text with no 著/显着 is returned as-is.
 */
/**
 * Whole-phrase t2s corrections: outputs of tongwen's phrase table that are
 * wrong or non-standard in Simplified, fixed at the house layer.
 * - 显着 → 显著 (variant rendering of 顯著; 显著 is the standard form)
 * - 夥伴 → 伙伴 (tongwen leaves 夥 unconverted in this compound; the
 *   Simplified form is 伙伴 — found by the trilingual-blog 驗+改 pass,
 *   human-ai-symbiosis, 2026-11-24)
 */
export const T2S_PHRASE_CORRECTIONS: Readonly<Record<string, string>> = {
	'显着': '显著',
	'夥伴': '伙伴',
	// 計畫 (Taiwan register, "plan" as noun) — tongwen's char map yields the
	// non-word 计画; the standard Simplified noun is 计划. 计画 has no other
	// legitimate reading, so the whole-phrase fix is safe. (W3 corpus, 2026-11-25)
	'计画': '计划',
	// 透過計劃來… ("by means of the plan") — after the 计画 fix above, 透过计划
	// in the by-means-of sense is 通过计划 in standard Simplified. Bare 透过 is
	// left alone: 透过窗户 (through a medium) is correct as-is. Order matters:
	// this entry must run after 计画→计划. (W3 corpus, 2026-11-25)
	'透过计划': '通过计划'
};

export function normalizeZheT2s(
	text: string,
	corrections: Readonly<Record<string, string>> = T2S_PHRASE_CORRECTIONS,
	zhe = true
): string {
	const keys = Object.keys(corrections).filter(Boolean);
	if (!(zhe && text.includes('著')) && !keys.some((k) => text.includes(k))) return text;
	let out = text;
	for (const from of keys) {
		out = out.split(from).join(corrections[from]!);
	}
	return zhe ? out.replace(ZHE_KEEP_RE, (m, keep) => keep ?? '着') : out;
}
