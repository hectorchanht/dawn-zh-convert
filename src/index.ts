// @dawn-studio/zh-convert — Chinese script conversion for Dawn Studio apps.
export {
	s2tConvertLines,
	t2sConvertLines,
	s2tConvertLineSync,
	t2sConvertLineSync,
	isChineseLine,
	lockScriptSync,
	warmS2T,
	warmT2S,
	warmScript,
	PROTECTED_WORDS,
	DEFAULT_CONVERT_OPTIONS
} from './convert.js';
export type { ZhScript, ConvertOptions, NormalizerOptions } from './convert.js';
export { T2S_PHRASE_CORRECTIONS } from './protect.js';
export { detectLang, shouldTranslate, DEFAULT_DETECT_OPTIONS } from './detect.js';
export type { LangTag, DetectOptions } from './detect.js';
// OpenCC engine path (0.5.0+): config-based conversion modelled on OpenCC's
// preset configs (s2t, s2twp, hk2s, …). The tongwen path above stays the
// default; these are opt-in.
export {
	OPENCC_CONFIGS,
	openccConfig,
	convertWithConfig,
	convertWithConfigSync,
	warmConfig,
	isConfigWarm
} from './opencc.js';
export type { OpenCCConfig, OpenCCConfigName, OpenCCLocale } from './opencc.js';
// File-level conversion (0.6.0+): whole files in, converted files out, format
// preserved (txt/md/subtitles/html/json/docx/epub). The engine is the line
// API above — this layer is format plumbing only. See ./file.ts.
export {
	SUPPORTED_FILE_FORMATS,
	DEFAULT_FILE_CONVERT_OPTIONS,
	fileFormatOf,
	convertFile,
	convertPlainText,
	convertSubtitleText,
	convertHtml,
	convertJsonText,
	convertDocx,
	convertXlsx,
	convertPptx,
	convertEpub
} from './file.js';
export type { FileConvertOptions, ZhFileFormat } from './file.js';
// Script-leak lint (0.8.0+): the automated check on the display-layer rule —
// Simplified-only characters in a zh-Hant UI (and the mirror). See ./leak.ts.
export {
	findScriptLeaks,
	findScriptLeaksSync,
	warmLeakLint,
	formatScriptLeaks,
	SHARED_HANZI
} from './leak.js';
export type { ScriptLeak } from './leak.js';
// Conversion-hack lint (0.10.0+): app source that patches Chinese script by
// itself instead of using the block list. See ./hack.ts.
export { findConversionHacks } from './hack.js';
export type { ConversionHack, ConversionHackKind } from './hack.js';
