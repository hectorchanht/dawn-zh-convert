#!/usr/bin/env node
// zh-leak-lint — run the script-leak lint (./leak.ts) over files or live URLs.
//
//   npx zh-leak-lint [--script zh-Hant|zh-Hans|auto] <file|url>…
//
// --script auto (default) reads the page's <html lang>: zh-Hant / zh-HK /
// zh-TW / zh-MO → zh-Hant; zh-Hans / zh-CN / zh-SG → zh-Hans. A page whose
// lang names no script is reported as "skip" (the lint cannot know which UI
// script it promises), never as a pass. Plain-text files need an explicit
// --script.
//
// HTML is reduced to what a reader sees: <script>/<style>/<noscript>/<svg>
// bodies and tags are dropped, entities decoded, plus the title, meta
// description and alt/title/aria-label/placeholder attributes.
//
// Exit code: 0 = every input clean, 1 = any leak or any fetch/read failure,
// 2 = usage error. A failure to load or fetch is never a silent pass.

import { readFile } from 'node:fs/promises';
import { findScriptLeaks, formatScriptLeaks } from './leak.js';
import type { ZhScript } from './convert.js';

type ScriptArg = ZhScript | 'auto';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
		if (e[0] === '#') {
			const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
			return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
		}
		return ENTITIES[e.toLowerCase()] ?? m;
	});
}

const OTHER_LANG: Record<ZhScript, RegExp> = {
	'zh-Hant': /^zh-(hans|cn|sg|my)\b/i,
	'zh-Hans': /^zh-(hant|hk|tw|mo)\b/i
};

/**
 * Endonym rule: an element whose `lang` names the OTHER script is exempt —
 * a language picker writes 简 in a 繁 page on purpose, and marks it
 * `lang="zh-Hans"`. Drops those elements (innermost, non-nested match).
 */
export function dropOtherScriptElements(html: string, script: ZhScript): string {
	return html.replace(/<([a-z][\w-]*)\b([^>]*\slang="([^"]+)"[^>]*)>([\s\S]*?)<\/\1>/gi, (m, _t, _a, lang: string) =>
		OTHER_LANG[script].test(lang) ? ' ' : m
	);
}

/** Visible text of an HTML document, one block per line. */
export function htmlToText(html: string): string {
	const attrs: string[] = [];
	const attrRe = /\s(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi;
	const metaDesc = html.match(/<meta[^>]+name="description"[^>]*>/i)?.[0] ?? '';
	for (const m of metaDesc.matchAll(attrRe)) attrs.push(m[1] ?? '');
	const body = html
		.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, '\n')
		.replace(/<!--[\s\S]*?-->/g, '');
	for (const m of body.matchAll(/<(?:img|input|button|a|textarea|[a-z]+)\b[^>]*>/gi)) {
		for (const a of m[0].matchAll(/\s(?:alt|title|aria-label|placeholder)="([^"]*)"/gi)) attrs.push(a[1] ?? '');
	}
	const text = body
		.replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|nav|title|br)\s*>/gi, '\n')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, ' ');
	return decodeEntities([text, ...attrs].join('\n'))
		.split('\n')
		.map((l) => l.replace(/\s+/g, ' ').trim())
		.filter(Boolean)
		.join('\n');
}

/** UI script promised by an HTML document's <html lang>, or null. */
export function scriptOfHtml(html: string): ZhScript | null {
	const lang = html.match(/<html[^>]*\slang="([^"]+)"/i)?.[1]?.toLowerCase() ?? '';
	if (/^zh-(hant|hk|tw|mo)\b/.test(lang)) return 'zh-Hant';
	if (/^zh-(hans|cn|sg|my)\b/.test(lang)) return 'zh-Hans';
	return null;
}

async function readInput(src: string): Promise<{ body: string; html: boolean }> {
	if (/^https?:\/\//.test(src)) {
		const res = await fetch(src, { headers: { 'user-agent': 'zh-leak-lint' }, redirect: 'follow' });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const body = await res.text();
		return { body, html: /html/i.test(res.headers.get('content-type') ?? '') || /<html/i.test(body) };
	}
	const body = await readFile(src, 'utf8');
	return { body, html: /\.html?$/i.test(src) || /^\s*<!doctype html/i.test(body) };
}

export async function main(argv: string[]): Promise<number> {
	let script: ScriptArg = 'auto';
	const inputs: string[] = [];
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i]!;
		if (a === '--script') script = argv[++i] as ScriptArg;
		else if (a.startsWith('--script=')) script = a.slice(9) as ScriptArg;
		else inputs.push(a);
	}
	if (!inputs.length || !['zh-Hant', 'zh-Hans', 'auto'].includes(script)) {
		console.error('usage: zh-leak-lint [--script zh-Hant|zh-Hans|auto] <file|url>…');
		return 2;
	}
	let bad = 0;
	for (const src of inputs) {
		try {
			const { body, html } = await readInput(src);
			const target = script === 'auto' ? (html ? scriptOfHtml(body) : null) : script;
			if (!target) {
				console.log(`skip  ${src}  (no zh-Hant/zh-Hans in <html lang>; pass --script)`);
				continue;
			}
			const text = html ? htmlToText(dropOtherScriptElements(body.replace(/^[\s\S]*?<html\b[^>]*>/i, ''), target)) : body;
			const leaks = await findScriptLeaks(text, target);
			if (leaks.length) {
				bad++;
				console.log(`LEAK  ${src}  [${target}] ${leaks.length} char(s)\n${formatScriptLeaks(leaks).replace(/^/gm, '  ')}`);
			} else console.log(`ok    ${src}  [${target}]`);
		} catch (e) {
			bad++;
			console.log(`FAIL  ${src}  ${(e as Error).message}`);
		}
	}
	return bad ? 1 : 0;
}

const isMain = typeof process !== 'undefined' && process.argv[1] && /zh-leak-lint|cli\.js$/.test(process.argv[1]);
if (isMain) main(process.argv.slice(2)).then((code) => process.exit(code));
