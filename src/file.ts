// @dawn-studio/zh-convert — file-level conversion (0.6.0+): whole FILES in,
// converted files out, format preserved.
//
// WHY THIS MODULE EXISTS: the line API made every consumer hand-roll its own
// file plumbing (the zhconvert SaaS grew a private jszip + iconv-lite stack
// just to accept uploads). The pointer came from KnifeLemon/Filee (MIT,
// C#/.NET — a 263-format offline file converter) whose universality is
// exactly "files in, files out, format preserved, no upload". Filee itself
// cannot be a dependency here: it is a .NET desktop app + CLI, and this
// package is pure TypeScript that runs in browsers, on the edge and in Node.
// So Filee's format-coverage IDEA is implemented with JS-native plumbing
// (fflate, MIT, zero-dependency, dynamically imported so string-only callers
// never pay for it), while the conversion ENGINE stays this package's own
// tongwen/OpenCC paths: files are converted THROUGH s2tConvertLines /
// t2sConvertLines, so every house guarantee (phrase-aware, idempotent,
// PROTECTED_WORDS, the kana/hangul Japanese guard, never-throw) is inherited,
// never re-implemented.
//
// Format scope (v1 — everything honestly feasible in pure JS):
//   plain      txt md markdown csv lrc        → line-wise
//   subtitles  srt vtt ass ssa                → line-wise; ASS/SSA {...} override
//                                               blocks are protected (font names
//                                               and codes inside them are NOT text)
//   markup     html htm xhtml                 → text nodes only; tags, attributes,
//                                               comments and <script>/<style>
//                                               bodies pass through verbatim
//   data       json                           → string VALUES converted (keys only
//                                               with convertJsonKeys); key order and
//                                               detected indent are preserved
//   documents  docx                           → <w:t> text in document/header/footer/
//                                               footnote/endnote/comment parts
//              xlsx                           → <t> text in sharedStrings + worksheet
//                                               inline strings (+ docProps text)
//              pptx                           → <a:t> text in slides/notes/layouts/
//                                               masters (+ docProps text)
//   ebooks     epub                           → XHTML text nodes + OPF/NCX text;
//                                               mimetype stays first + stored
// PDF is deliberately NOT supported: faithful PDF text rewrite is a native-
// engine problem (Filee itself delegates it to PDFium-class engines) and
// there is no honest pure-JS equivalent — convertFile returns PDFs unchanged
// and fileFormatOf('x.pdf') is null so callers can say so up front.
//
// Never-throw, like the rest of the package: corrupt archives, unparseable
// JSON and unsupported formats all degrade to the INPUT, unchanged.

import { s2tConvertLines, t2sConvertLines } from './convert.js';
import type { ConvertOptions, ZhScript } from './convert.js';
import { DEFAULT_CONVERT_OPTIONS } from './options.js';

/** File-conversion options: every ConvertOptions knob, plus file-only ones. */
export interface FileConvertOptions extends ConvertOptions {
	/**
	 * JSON only: also convert object KEYS (default false — keys are usually
	 * programmatic identifiers; values are the human text).
	 */
	convertJsonKeys?: boolean;
}

/** Every FileConvertOptions default: DEFAULT_CONVERT_OPTIONS plus the file-only keys. */
export const DEFAULT_FILE_CONVERT_OPTIONS = Object.freeze({
	...DEFAULT_CONVERT_OPTIONS,
	convertJsonKeys: false
});

/** The file formats convertFile understands. `fileFormatOf` maps extensions to these. */
export type ZhFileFormat =
	| 'txt'
	| 'md'
	| 'csv'
	| 'lrc'
	| 'srt'
	| 'vtt'
	| 'ass'
	| 'ssa'
	| 'html'
	| 'json'
	| 'docx'
	| 'xlsx'
	| 'pptx'
	| 'epub';

/** Every format this module converts — the checklist for callers building UIs. */
export const SUPPORTED_FILE_FORMATS: readonly ZhFileFormat[] = [
	'txt',
	'md',
	'csv',
	'lrc',
	'srt',
	'vtt',
	'ass',
	'ssa',
	'html',
	'json',
	'docx',
	'xlsx',
	'pptx',
	'epub'
];

const FORMAT_BY_EXT: Readonly<Record<string, ZhFileFormat>> = {
	txt: 'txt',
	text: 'txt',
	md: 'md',
	markdown: 'md',
	csv: 'csv',
	lrc: 'lrc',
	srt: 'srt',
	vtt: 'vtt',
	ass: 'ass',
	ssa: 'ssa',
	html: 'html',
	htm: 'html',
	xhtml: 'html',
	json: 'json',
	docx: 'docx',
	xlsx: 'xlsx',
	pptx: 'pptx',
	epub: 'epub'
};

const PLAIN_FORMATS: ReadonlySet<ZhFileFormat> = new Set(['txt', 'md', 'csv', 'lrc']);
const SUBTITLE_FORMATS: ReadonlySet<ZhFileFormat> = new Set(['srt', 'vtt', 'ass', 'ssa']);

/**
 * Map a filename (or bare extension) to its file format, or null when this
 * module does not convert it ('x.pdf' → null, 'chapter1.XHTML' → 'html',
 * 'archive.tar.gz' → null). Case-insensitive.
 */
export function fileFormatOf(filenameOrExt: string): ZhFileFormat | null {
	if (!filenameOrExt) return null;
	const clean = filenameOrExt.trim().toLowerCase();
	const ext = clean.includes('.') ? (clean.split('.').pop() ?? '') : clean;
	return FORMAT_BY_EXT[ext] ?? null;
}

/** Direction dispatch onto the existing batch converters — the ONLY engine path. */
async function convertLines(
	lines: string[],
	target: ZhScript,
	opts?: ConvertOptions
): Promise<string[]> {
	return target === 'zh-Hant' ? s2tConvertLines(lines, opts) : t2sConvertLines(lines, opts);
}

/** Whole-string conversion, line-wise (so the per-line guard still applies). */
async function convertText(
	text: string,
	target: ZhScript,
	opts?: ConvertOptions
): Promise<string> {
	if (!text) return text;
	const lines = text.split('\n');
	const out = await convertLines(lines, target, opts);
	return out.join('\n');
}

/**
 * Convert a plain-text document (txt/md/csv/lrc content) to `target`.
 * Line-wise: timestamps, numbers and markup punctuation carry no Han and pass
 * through untouched; the per-line guard keeps Japanese/Korean lines safe.
 * Never throws.
 */
export async function convertPlainText(
	text: string,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string> {
	try {
		return await convertText(text, target, opts);
	} catch {
		return text;
	}
}

// ASS/SSA override blocks {...} hold drawing commands, style codes and FONT
// NAMES — converting a Traditional font name inside one would break the
// reference, so blocks are swapped for private-use placeholders first (the
// house protect pattern) and restored after conversion.
function protectAssLine(line: string): { text: string; restore: (s: string) => string } {
	const blocks: string[] = [];
	const text = line.replace(/\{[^}]*\}/g, (block) => {
		blocks.push(block);
		return `\uE000${blocks.length - 1}\uE001`;
	});
	return {
		text,
		restore: (s: string) =>
			s.replace(/\uE000(\d+)\uE001/g, (m, i: string) => blocks[Number(i)] ?? m)
	};
}

/**
 * Convert subtitle content (srt/vtt/ass/ssa) to `target`. Cue timings and
 * numbers pass through (no Han); ASS/SSA {...} override blocks are protected.
 * Never throws.
 */
export async function convertSubtitleText(
	text: string,
	format: 'srt' | 'vtt' | 'ass' | 'ssa',
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string> {
	try {
		if (format !== 'ass' && format !== 'ssa') return await convertText(text, target, opts);
		const lines = text.split('\n');
		const guarded = lines.map(protectAssLine);
		const out = await convertLines(
			guarded.map((g) => g.text),
			target,
			opts
		);
		return out.map((line, i) => (guarded[i] ? guarded[i].restore(line) : line)).join('\n');
	} catch {
		return text;
	}
}

interface MarkupSegment {
	markup: boolean;
	text: string;
}

/**
 * Split HTML/XML into markup spans (tags, comments, CDATA, raw-text element
 * bodies) and text nodes. A '<' only opens markup when followed by a letter,
 * '/', '!' or '?' — a literal "a < b" in text stays text.
 */
function splitMarkup(source: string, rawTextTags: ReadonlySet<string>): MarkupSegment[] {
	const segments: MarkupSegment[] = [];
	const n = source.length;
	let i = 0;
	let textStart = 0;
	const pushText = (end: number) => {
		if (end > textStart) segments.push({ markup: false, text: source.slice(textStart, end) });
	};
	while (i < n) {
		const lt = source.indexOf('<', i);
		if (lt === -1) break;
		const next = source[lt + 1] ?? '';
		if (!/[a-zA-Z/!?]/.test(next)) {
			i = lt + 1;
			continue;
		}
		// Markup span starts at lt: flush the text before it.
		pushText(lt);
		let end: number;
		if (source.startsWith('<!--', lt)) {
			const close = source.indexOf('-->', lt + 4);
			end = close === -1 ? n : close + 3;
		} else if (source.startsWith('<![CDATA[', lt)) {
			const close = source.indexOf(']]>', lt + 9);
			end = close === -1 ? n : close + 3;
		} else {
			// A tag: scan to '>' respecting quoted attribute values.
			let j = lt + 1;
			let quote = '';
			while (j < n) {
				const c = source[j] ?? '';
				if (quote) {
					if (c === quote) quote = '';
				} else if (c === '"' || c === "'") {
					quote = c;
				} else if (c === '>') {
					break;
				}
				j++;
			}
			end = j < n ? j + 1 : n;
			// Raw-text elements (script/style in HTML): body + close tag are markup too.
			const tagMatch = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(source.slice(lt, end));
			const tagName = tagMatch?.[1]?.toLowerCase() ?? '';
			const selfClosing = /\/\s*>$/.test(source.slice(lt, end));
			if (tagName && rawTextTags.has(tagName) && !selfClosing) {
				const closeRe = new RegExp(`</${tagName}\\s*>`, 'i');
				const rest = source.slice(end);
				const closeMatch = closeRe.exec(rest);
				end = closeMatch ? end + closeMatch.index + closeMatch[0].length : n;
			}
		}
		segments.push({ markup: true, text: source.slice(lt, end) });
		i = end;
		textStart = end;
	}
	pushText(n);
	return segments;
}

const HTML_RAW_TEXT_TAGS: ReadonlySet<string> = new Set(['script', 'style']);
const NO_RAW_TEXT_TAGS: ReadonlySet<string> = new Set();

/** Shared markup walker: convert ONLY the text nodes, keep markup byte-identical. */
async function convertMarkup(
	source: string,
	target: ZhScript,
	rawTextTags: ReadonlySet<string>,
	opts?: FileConvertOptions
): Promise<string> {
	const segments = splitMarkup(source, rawTextTags);
	const out: string[] = [];
	for (const seg of segments) {
		out.push(seg.markup ? seg.text : await convertText(seg.text, target, opts));
	}
	return out.join('');
}

/**
 * Convert an HTML document to `target`: text nodes are converted; tags,
 * attributes, comments and <script>/<style> bodies pass through verbatim.
 * (HTML entities like &#x6F22; are ASCII and are NOT decoded, so entity-encoded
 * Han is left as-is — a known, documented ceiling.) Never throws.
 */
export async function convertHtml(
	html: string,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string> {
	try {
		return await convertMarkup(html, target, HTML_RAW_TEXT_TAGS, opts);
	} catch {
		return html;
	}
}

/** XML flavour of the markup walker (OPF/NCX): every element's text is text. */
async function convertXmlText(
	xml: string,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string> {
	return convertMarkup(xml, target, NO_RAW_TEXT_TAGS, opts);
}

/**
 * Convert JSON text to `target`: string VALUES are converted (keys only when
 * `convertJsonKeys` is set). Key order is preserved; the indent is detected
 * from the input (compact input stays compact, a trailing newline is kept).
 * Unparseable input is returned unchanged. Note: re-serialisation normalises
 * number spellings (1e3 → 1000) — this is a text tool, not a JSON editor.
 * Never throws.
 */
export async function convertJsonText(
	jsonText: string,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string> {
	try {
		let value: unknown;
		try {
			value = JSON.parse(jsonText);
		} catch {
			return jsonText;
		}
		const walk = async (v: unknown): Promise<unknown> => {
			if (typeof v === 'string') return convertText(v, target, opts);
			if (Array.isArray(v)) {
				const out: unknown[] = [];
				for (const item of v) out.push(await walk(item));
				return out;
			}
			if (v !== null && typeof v === 'object') {
				const out: Record<string, unknown> = {};
				for (const [k, val] of Object.entries(v)) {
					const key = (opts?.convertJsonKeys ?? DEFAULT_FILE_CONVERT_OPTIONS.convertJsonKeys) ? await convertText(k, target, opts) : k;
					out[key] = await walk(val);
				}
				return out;
			}
			return v;
		};
		const converted = await walk(value);
		const indentMatch = /\n([ \t]+)\S/.exec(jsonText);
		const indent = indentMatch?.[1];
		let out = indent ? JSON.stringify(converted, null, indent) : JSON.stringify(converted);
		if (jsonText.endsWith('\n') && !out.endsWith('\n')) out += '\n';
		return out;
	} catch {
		return jsonText;
	}
}

const XML_ENTITIES: Readonly<Record<string, string>> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'"
};

function unescapeXml(s: string): string {
	return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, body: string) => {
		if (body.startsWith('#x')) {
			const cp = parseInt(body.slice(2), 16);
			return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
		}
		if (body.startsWith('#')) {
			const cp = parseInt(body.slice(1), 10);
			return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
		}
		return XML_ENTITIES[body] ?? m;
	});
}

function escapeXml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// The DOCX parts whose <w:t> runs carry the document's human text.
const DOCX_TEXT_PART = /^word\/(document|header\d+|footer\d+|footnotes|endnotes|comments)\.xml$/;
const WT_RE = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;

/** Convert every text run matched by `re` inside one OOXML part. */
async function convertRunsPart(
	xml: string,
	re: RegExp,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string> {
	const matches = [...xml.matchAll(re)];
	if (matches.length === 0) return xml;
	const converted = await Promise.all(
		matches.map((m) => convertText(unescapeXml(m[2] ?? ''), target, opts))
	);
	let idx = 0;
	return xml.replace(re, () => {
		const m = matches[idx];
		const inner = converted[idx] ?? '';
		idx++;
		return `${m?.[1] ?? ''}${escapeXml(inner)}${m?.[3] ?? ''}`;
	});
}

/** Convert every <w:t> run's text inside one DOCX XML part. */
async function convertDocxPart(
	xml: string,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string> {
	return convertRunsPart(xml, WT_RE, target, opts);
}

/**
 * Shared OOXML driver: unzip, convert the text runs of every part the
 * caller's pattern claims, convert docProps/core.xml (document title /
 * creator metadata) as XML text, rezip only when something changed.
 * Every other part is byte-identical. Corrupt input is returned unchanged.
 */
async function convertOoxml(
	data: Uint8Array,
	runPart: RegExp,
	runRe: RegExp,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<Uint8Array> {
	try {
		const { unzipSync, zipSync } = await import('fflate');
		const entries = unzipSync(data);
		const dec = new TextDecoder();
		const enc = new TextEncoder();
		let changed = false;
		for (const name of Object.keys(entries)) {
			const part = entries[name];
			if (!part) continue;
			let converted: string | null = null;
			if (runPart.test(name)) {
				converted = await convertRunsPart(dec.decode(part), runRe, target, opts);
			} else if (name === 'docProps/core.xml') {
				converted = await convertXmlText(dec.decode(part), target, opts);
			}
			if (converted !== null && converted !== dec.decode(part)) {
				entries[name] = enc.encode(converted);
				changed = true;
			}
		}
		if (!changed) return data;
		return zipSync(entries);
	} catch {
		return data;
	}
}

// XLSX text lives in <t> runs: the shared-strings table (every cell's text)
// and inline strings inside worksheet parts. Numbers, formulas and styles
// are not <t> runs and pass through untouched.
const XLSX_RUN_PART = /^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/;
const T_RE = /(<t(?:\s[^>]*)?>)([\s\S]*?)(<\/t>)/g;

/**
 * Convert an XLSX file's text to `target`, preserving the package: only
 * the <t> runs in sharedStrings + worksheet inline strings (and the
 * docProps title/creator metadata) change; formulas, numbers, styles and
 * every other part are byte-identical. Text split across rich-text runs
 * converts per run (the standard OOXML caveat). Corrupt input is returned
 * unchanged. Never throws.
 */
export async function convertXlsx(
	data: Uint8Array,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<Uint8Array> {
	return convertOoxml(data, XLSX_RUN_PART, T_RE, target, opts);
}

// PPTX text lives in <a:t> runs inside slides, notes slides, layouts and
// masters. Shapes, media, animations and timings are not <a:t> runs and
// pass through untouched.
const PPTX_RUN_PART = /^ppt\/(slides|notesSlides|slideLayouts|slideMasters)\/[^/]+\.xml$/;
const AT_RE = /(<a:t(?:\s[^>]*)?>)([\s\S]*?)(<\/a:t>)/g;

/**
 * Convert a PPTX file's text to `target`, preserving the package: only
 * the <a:t> runs in slide/notes/layout/master parts (and the docProps
 * title/creator metadata) change; everything else is byte-identical.
 * Text split across runs converts per run (the standard OOXML caveat).
 * Corrupt input is returned unchanged. Never throws.
 */
export async function convertPptx(
	data: Uint8Array,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<Uint8Array> {
	return convertOoxml(data, PPTX_RUN_PART, AT_RE, target, opts);
}

/**
 * Convert a DOCX file's text to `target`, preserving the package: only the
 * <w:t> runs in document/header/footer/footnote/endnote/comment parts change;
 * styles, numbering, media and every other part are byte-identical. Text split
 * across runs is converted per run (a phrase spanning a run boundary converts
 * per-char — the standard DOCX caveat). Corrupt input is returned unchanged.
 * Never throws.
 */
export async function convertDocx(
	data: Uint8Array,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<Uint8Array> {
	try {
		const { unzipSync, zipSync } = await import('fflate');
		const entries = unzipSync(data);
		const dec = new TextDecoder();
		const enc = new TextEncoder();
		let changed = false;
		for (const name of Object.keys(entries)) {
			if (!DOCX_TEXT_PART.test(name)) continue;
			const part = entries[name];
			if (!part) continue;
			const xml = dec.decode(part);
			const converted = await convertDocxPart(xml, target, opts);
			if (converted !== xml) {
				entries[name] = enc.encode(converted);
				changed = true;
			}
		}
		if (!changed) return data;
		return zipSync(entries);
	} catch {
		return data;
	}
}

/**
 * Convert an EPUB file's text to `target`, preserving the package: XHTML
 * content documents convert like HTML (text nodes only), the OPF manifest
 * (title/creator metadata) and NCX convert as XML text; everything else is
 * byte-identical, and `mimetype` is rewritten first + stored, per the EPUB
 * spec. Corrupt input is returned unchanged. Never throws.
 */
export async function convertEpub(
	data: Uint8Array,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<Uint8Array> {
	try {
		const { unzipSync, zipSync } = await import('fflate');
		type Zippable = Record<string, Uint8Array | [Uint8Array, { level: number }]>;
		const entries = unzipSync(data);
		const dec = new TextDecoder();
		const enc = new TextEncoder();
		const out: Zippable = {};
		const mimetype = entries['mimetype'];
		if (mimetype) out['mimetype'] = [mimetype, { level: 0 }];
		let changed = false;
		for (const name of Object.keys(entries)) {
			if (name === 'mimetype') continue;
			const part = entries[name];
			if (!part) continue;
			const original = /\.x?html?$|\.(opf|ncx)$/i.test(name) ? dec.decode(part) : null;
			let converted: string | null = null;
			if (original !== null && /\.x?html?$/i.test(name)) {
				converted = await convertHtml(original, target, opts);
			} else if (original !== null && /\.(opf|ncx)$/i.test(name)) {
				converted = await convertXmlText(original, target, opts);
			}
			if (converted !== null && converted !== original) {
				out[name] = enc.encode(converted);
				changed = true;
			} else {
				out[name] = part;
			}
		}
		if (!changed) return data;
		return zipSync(out as Parameters<typeof zipSync>[0]);
	} catch {
		return data;
	}
}

/**
 * Convert a whole FILE to `target`, dispatching on the filename's extension
 * (see SUPPORTED_FILE_FORMATS). Text formats accept a string or UTF-8 bytes
 * and return the same kind they were given; docx/xlsx/pptx/epub take bytes
 * and return bytes. Unsupported formats and any failure return the input
 * unchanged — gate on `fileFormatOf` first if you need to tell the user
 * "not supported". Never throws.
 */
export async function convertFile(
	data: string | Uint8Array,
	filename: string,
	target: ZhScript,
	opts?: FileConvertOptions
): Promise<string | Uint8Array> {
	const format = fileFormatOf(filename);
	if (!format) return data;
	try {
		if (format === 'docx' || format === 'xlsx' || format === 'pptx') {
			if (typeof data === 'string') return data;
			if (format === 'docx') return await convertDocx(data, target, opts);
			if (format === 'xlsx') return await convertXlsx(data, target, opts);
			return await convertPptx(data, target, opts);
		}
		if (format === 'epub') {
			return typeof data === 'string' ? data : await convertEpub(data, target, opts);
		}
		const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
		let converted: string;
		if (PLAIN_FORMATS.has(format)) converted = await convertPlainText(text, target, opts);
		else if (SUBTITLE_FORMATS.has(format))
			converted = await convertSubtitleText(
				text,
				format as 'srt' | 'vtt' | 'ass' | 'ssa',
				target,
				opts
			);
		else if (format === 'html') converted = await convertHtml(text, target, opts);
		else converted = await convertJsonText(text, target, opts);
		return typeof data === 'string' ? converted : new TextEncoder().encode(converted);
	} catch {
		return data;
	}
}
