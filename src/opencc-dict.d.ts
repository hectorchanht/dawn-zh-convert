// opencc-js ships its OpenCC dictionaries as ESM string modules under
// dist/esm-lib/dict (package export "./*"), without type declarations.
declare module 'opencc-js/dict/*' {
	const dict: string;
	export default dict;
}
