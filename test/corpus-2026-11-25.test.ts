import { describe, it, expect } from 'vitest';
import { s2tConvertLines, t2sConvertLines } from '../src/convert.js';

// W3 regression corpus expansion (2026-11-25) — cases drawn from the ticket's
// three families: (a) Taiwan-register vocabulary, (b) one-to-many traps,
// (c) Cantonese-written input from the Dawn blogs. Every case here was probed
// against the live lib before being pinned; the two real misses found
// (計畫→计画, 透過計劃→透过计划) are fixed in T2S_PHRASE_CORRECTIONS and
// pinned below. Accepted renderings are pinned as-is with reasons, never
// silently "corrected" to a wrong expectation: 資訊→信息 and 滑鼠→鼠标 are
// the standard mainland Simplified forms on the default t2s path.

describe('corpus 2026-11-25 — (a) Taiwan-register vocabulary, t2s', () => {
	it('軟體→软件, 網路→网络, 品質→品质, 影片→影片', async () => {
		expect(await t2sConvertLines(['軟體工程師'])).toEqual(['软件工程师']);
		expect(await t2sConvertLines(['用網路查東西'])).toEqual(['用网络查东西']);
		expect(await t2sConvertLines(['這部影片的品質很好'])).toEqual(['这部影片的品质很好']);
	});
	it('資訊→信息 (standard mainland rendering, pinned deliberately)', async () => {
		expect(await t2sConvertLines(['查資訊'])).toEqual(['查信息']);
	});
	it('滑鼠→鼠标 on the default t2s path (Taiwan term, mainland output)', async () => {
		expect(await t2sConvertLines(['滑鼠和鍵盤'])).toEqual(['鼠标和键盘']);
	});
	it('MISS FIXED: 計畫→计划 (was 计画, a non-word)', async () => {
		expect(await t2sConvertLines(['計畫來管理'])).toEqual(['计划来管理']);
	});
	it('MISS FIXED: 透過計畫 (by-means-of) → 通过计划; bare 透過 keeps 透过', async () => {
		expect(await t2sConvertLines(['透過計畫來管理'])).toEqual(['通过计划来管理']);
		expect(await t2sConvertLines(['透過窗戶看出去'])).toEqual(['透过窗户看出去']);
	});
});

describe('corpus 2026-11-25 — (b) one-to-many traps, t2s', () => {
	it('乾: 乾淨→干净 / 樹幹→树干 / 能幹→能干', async () => {
		expect(await t2sConvertLines(['乾淨的衣服', '樹幹很粗', '他很能幹'])).toEqual([
			'干净的衣服',
			'树干很粗',
			'他很能干'
		]);
	});
	it('髮/發: 頭髮→头发 / 出發→出发 / 發展→发展', async () => {
		expect(await t2sConvertLines(['頭髮很長', '出發之前', '發展經濟'])).toEqual([
			'头发很长',
			'出发之前',
			'发展经济'
		]);
	});
	it('餘/余: 多餘→多余, 餘額→余额 / 姓余 stays 余', async () => {
		expect(await t2sConvertLines(['多餘的餘額', '我姓余'])).toEqual(['多余的余额', '我姓余']);
	});
	it('徵/征: 徵求→征求 / 遠征→远征', async () => {
		expect(await t2sConvertLines(['徵求意見', '遠征軍'])).toEqual(['征求意见', '远征军']);
	});
	it('著: keep-compounds 著名/著作/顯著 keep 著→着 split (著名/著作 stay, 顯著→显著, durative →着)', async () => {
		expect(await t2sConvertLines(['著名的著作顯著', '穿著衣服', '看著他'])).toEqual([
			'著名的著作显著',
			'穿着衣服',
			'看着他'
		]);
	});
});

describe('corpus 2026-11-25 — (c) Cantonese-written input (script-only, dialect words untouched)', () => {
	it(' Cantonese particles survive; only script converts', async () => {
		expect(await t2sConvertLines(['我哋去飲茶', '畀錢', '瞓覺'])).toEqual(['我哋去饮茶', '畀钱', '瞓觉']);
	});
	it('s2t round-trip keeps Taiwan register: 软件→軟體', async () => {
		expect(await s2tConvertLines(['软件工程师'])).toEqual(['軟體工程師']);
	});
});
