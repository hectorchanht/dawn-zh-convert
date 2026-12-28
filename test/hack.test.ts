import { describe, expect, it } from 'vitest';
import { findConversionHacks } from '../src/index.js';

const kinds = async (src: string) => (await findConversionHacks(src)).map((h) => h.kind);

describe('findConversionHacks — app-level script patches fail (conv-688)', () => {
	it.each([
		["out.replace('佔', '占')", 'replace'],
		["out.replaceAll('佔卜', '占卜')", 'replace'],
		['out.replace(/佔(?=[卜卦])/g, "占")', 'replace'],
		['out.replace(/([起問])佔/g, `$1占`)', 'replace'],
		["out.replace(/[裏裡]/g, () => '里')", 'replace'],
		["lockScriptSync(s, 'zh-Hant')\n\t.replace('佔', '占')", 'replace'],
		["out.split('佔').join('占')", 'replace'],
		["re.sub(r'佔', '占', text)", 'replace'],
		["text.replace('著', '着')", 'replace'],
		["const FIX = { 佔: '占' };", 'table'],
		['{"显着": "显著"}', 'table'],
		["new Map([['佔', '占']])", 'table'],
		["const FIX = [\n\t['a', 'b'],\n\t['佔', '占']\n];", 'table'],
		["lockScriptSync(s, t, { protectedWords: ['占'] })", 'wordlist'],
		['lockScriptSync(s, t, { includeBuiltinProtected: false })', 'wordlist'],
		["import { lockScriptSync } from '@dawn-studio/zh-convert';\nconst PH = '\\uE000';", 'shield'],
		["import { lockScriptSync } from '@dawn-studio/zh-convert';\nconst PH = '\uE000';", 'shield']
	])('%s', async (src, kind) => {
		expect(await kinds(src)).toEqual([kind]);
	});

	it.each([
		"lockScriptSync(title, 'zh-Hant')",
		"s.replace('上', '下')",
		"s.replace('佔', '')",
		"s.replace(/，/g, '、')",
		"s.replace('你好', 'hello')",
		"const GENERATES = { 木: '火', 火: '土' };",
		"const NAMES = [['周易', '易經']];",
		"const yun = locale === 'zhs' ? '运' : '運';",
		"palaceStars(chart, ['官禄', '官祿'])",
		"{ words: ['原諒我這一生', '原谅我这一生'] }",
		"lockScriptSync(s, t, { protectedWords })",
		"// was: out.replace('佔', '占')",
		" * { 佔: '占' }",
		"const icon = '\\uE000'; // icon font, no converter here"
	])('clean: %s', async (src) => {
		expect(await kinds(src)).toEqual([]);
	});

	it('names the line', async () => {
		expect(await findConversionHacks("const a = 1;\n\nx.replace('佔', '占');")).toEqual([
			{ kind: 'replace', line: 3, text: ".replace('佔', '占'" }
		]);
	});
});
