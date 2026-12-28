// @dawn-studio/zh-convert — conversion-hack lint (added in 0.10.0, conv-688).
//
// Words that conversion must not touch belong in THE block list
// (PROTECTED_WORDS, ./protect.ts). This lint reads an app's SOURCE and finds
// code that patches Chinese script by itself instead:
//
//   replace    .replace('佔', '占'), .replace(/裏(?=面)/g, '里'), .split('佔').join('占'),
//              re.sub(r'佔', '占', s) — text swapped for its other-script variant
//   table      { 佔: '占' } or [['佔', '占'], …] — a hand-made character table (a flat
//              ['佔', '占'] is a list of spellings to match, and is fine)
//   wordlist   protectedWords: ['占'] or includeBuiltinProtected: false — an
//              app's own block list (words a USER types in are fine)
//   shield     a private-use character (U+E000–U+F8FF) in code that converts — an
//              app hiding words from the converter
//
// "Variant" is judged by OpenCC's own tables, so 上 → 下 or 木: '火' is not a
// finding. FIX ROUTE: put the word in PROTECTED_WORDS (or fix the converter)
// here, release, bump the app's pin, delete the app's patch.
//
// Like ./leak.ts this is a test tool and NOT never-throw: it rejects if its
// tables cannot load.

export type ConversionHackKind = 'replace' | 'table' | 'wordlist' | 'shield';

/** One app-level conversion patch; `line` is 1-based, `text` the matched source. */
export interface ConversionHack {
	kind: ConversionHackKind;
	line: number;
	text: string;
}

const HAN = /\p{Script=Han}/u;
const STR = String.raw`(?:'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|` + '`(?:\\\\.|[^`\\\\])*`)';
const REGEX = String.raw`\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*`;
const ARROW = String.raw`(?:(?:\([^)\n]*\)|\w+)\s*=>\s*)?`;
const REPLACE = [
	new RegExp(String.raw`\.replace(?:All)?\(\s*(${REGEX}|${STR})\s*,\s*${ARROW}(${STR})`, 'g'),
	new RegExp(String.raw`\.split\(\s*(${REGEX}|${STR})\s*\)\s*\.join\(\s*(${STR})`, 'g'),
	new RegExp(String.raw`\bre\.sub\(\s*r?(${STR})\s*,\s*r?(${STR})`, 'g')
];
const HAN_RUN = String.raw`\p{Script=Han}+`;
const TABLE = [
	new RegExp(String.raw`(?<![\p{L}\p{N}]|\?\s*['"]?)(['"]?)(${HAN_RUN})\1\s*:\s*(['"\x60])(${HAN_RUN})\3`, 'gu'),
	new RegExp(String.raw`(?<=[[(]\s*|\]\s*,\s*)\[\s*(['"\x60])(${HAN_RUN})\1\s*,\s*(['"\x60])(${HAN_RUN})\3\s*\]`, 'gu')
];
const WORDLIST = /\bprotectedWords\s*[:=]\s*\[[^\]]*\p{Script=Han}[^\]]*\]|\bincludeBuiltinProtected\s*:\s*false/gu;
const SHIELD = /[\uE000-\uF8FF]|\\u(?:\{0*)?(?:e[0-9a-f]{3}|f[0-8][0-9a-f]{2})\b/gi;
const CONVERTS = /zh-convert|opencc|tongwen|lockScript|(?:s2t|t2s)Convert|convertWithConfig/i;
const COMMENT = /^\s*(?:\/\/|\/?\*|#|<!--)/;

type Variant = (a: string, b: string) => boolean;
let variantPromise: Promise<Variant> | null = null;

function loadVariants(): Promise<Variant> {
	if (!variantPromise) {
		variantPromise = Promise.all([
			import('opencc-js/dict/STCharacters'),
			import('opencc-js/dict/TSCharacters')
		]).then(([st, ts]) => {
			// Every candidate counts (干 is 幹, 乾 or 干), so not parseOpenCCCharDict, which keeps the first.
			const forms = new Map<string, Set<string>>();
			// 著 着: absent from the character tables, handled by our own normalizer (./protect.ts).
			for (const entry of `${st.default}|${ts.default}|著 着`.split('|')) {
				const [k, ...to] = entry.split(' ');
				if (!k) continue;
				const set = forms.get(k) ?? new Set([k]);
				for (const v of to) set.add(v);
				forms.set(k, set);
			}
			const of = (c: string) => forms.get(c) ?? new Set([c]);
			// Two characters are variants when one is a form of the other, or both have a form in common.
			return (a, b) => a !== b && [...of(a)].some((f) => of(b).has(f));
		});
		variantPromise.catch(() => {
			variantPromise = null; // let a later call retry
		});
	}
	return variantPromise;
}

/** Same length, and every character that differs is a script variant of its partner. */
function isRespelling(from: string, to: string, variant: Variant): boolean {
	const a = Array.from(from);
	const b = Array.from(to);
	return from !== to && a.length === b.length && a.every((c, i) => c === b[i] || variant(c, b[i]!));
}

/** Find app-level conversion patches in one source file (JS/TS/Svelte/Vue/HTML/Python). */
export async function findConversionHacks(source: string): Promise<ConversionHack[]> {
	const variant = await loadVariants();
	const out: ConversionHack[] = [];
	const add = (kind: ConversionHackKind, at: number, text: string) => {
		const start = source.lastIndexOf('\n', at - 1) + 1;
		if (COMMENT.test(source.slice(start, at + 1))) return;
		out.push({ kind, line: source.slice(0, at).split('\n').length, text: text.replace(/\s+/g, ' ').slice(0, 100) });
	};
	for (const re of REPLACE)
		for (const m of source.matchAll(re)) {
			const from = Array.from(m[1]!.replace(/\(\?<?[=!][^)]*\)/g, '')).filter((c) => HAN.test(c));
			const to = Array.from(m[2]!).filter((c) => HAN.test(c));
			if (to.some((t) => from.some((f) => variant(f, t)))) add('replace', m.index, m[0]);
		}
	for (const re of TABLE)
		for (const m of source.matchAll(re)) if (isRespelling(m[2]!, m[4]!, variant)) add('table', m.index, m[0]);
	for (const m of source.matchAll(WORDLIST)) add('wordlist', m.index, m[0]);
	if (CONVERTS.test(source)) for (const m of source.matchAll(SHIELD)) add('shield', m.index, `U+${(m[0].length > 1 ? m[0].replace(/[^0-9a-f]/gi, '') : m[0].charCodeAt(0).toString(16)).toUpperCase()}`);
	return out.sort((a, b) => a.line - b.line);
}
