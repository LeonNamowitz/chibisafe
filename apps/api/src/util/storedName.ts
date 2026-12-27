const MAX_SLUG_LENGTH = 80;

// Letters that Unicode normalisation cannot split into a base letter and an accent.
const TRANSLITERATIONS = new Map([
	['ä', 'ae'],
	['ö', 'oe'],
	['ü', 'ue'],
	['Ä', 'Ae'],
	['Ö', 'Oe'],
	['Ü', 'Ue'],
	['ß', 'ss'],
	['ẞ', 'SS'],
	['æ', 'ae'],
	['Æ', 'Ae'],
	['œ', 'oe'],
	['Œ', 'Oe'],
	['ø', 'o'],
	['Ø', 'O'],
	['å', 'a'],
	['Å', 'A'],
	['ł', 'l'],
	['Ł', 'L'],
	['đ', 'd'],
	['Đ', 'D'],
	['ð', 'd'],
	['Ð', 'D'],
	['þ', 'th'],
	['Þ', 'Th'],
	['ı', 'i'],
]);

/** The part of an original filename that may appear in a media URL. Empty when nothing usable is left. */
export function slugifyFilename(stem: string): string {
	return stem
		.normalize('NFC')
		.replaceAll(/\P{ASCII}/gu, (character) => TRANSLITERATIONS.get(character) ?? character)
		.normalize('NFKD')
		.replaceAll(/\p{Mark}/gu, '')
		.replaceAll(/[^A-Za-z0-9_-]+/g, '_')
		.replace(/^[_-]+/, '')
		.slice(0, MAX_SLUG_LENGTH)
		.replace(/[_-]+$/, '');
}

/** The media routes derive the identifier from the filename, so both must start with this whole stem. */
export function prefixIdentifier(identifier: string, originalFilename: string, originalExtension: string): string {
	const stem = originalExtension ? originalFilename.slice(0, -originalExtension.length) : originalFilename;
	const slug = slugifyFilename(stem);
	return slug ? `${slug}-${identifier}` : identifier;
}
