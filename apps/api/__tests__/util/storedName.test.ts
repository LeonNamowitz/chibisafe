import { expect, test } from 'vite-plus/test';
import { prefixIdentifier, slugifyFilename } from '@/util/storedName.ts';

test('turns original names into text that media URLs accept', () => {
	for (const [name, slug] of [
		['holiday_photo', 'holiday_photo'],
		['Holiday photo (1)', 'Holiday_photo_1'],
		['Grüße aus Köln', 'Gruesse_aus_Koeln'],
		['Übergröße'.normalize('NFD'), 'Uebergroesse'],
		['café Ångström Łódź', 'cafe_Angstroem_Lodz'],
		['archive.tar', 'archive_tar'],
		['../../etc/passwd', 'etc_passwd'],
		['--_a_--', 'a'],
		['🎉🎉', ''],
		['写真', ''],
		['', ''],
	] as const)
		expect(slugifyFilename(name), name).toBe(slug);
	expect(slugifyFilename('x'.repeat(300))).toHaveLength(80);
	// Neither letters that grow nor a cut at a separator may break the limit or leave a trailing separator.
	expect(slugifyFilename('ß'.repeat(300))).toHaveLength(80);
	expect(slugifyFilename(`${'x'.repeat(79)} rest`)).toBe('x'.repeat(79));
});

test('joins the name and the identifier, or keeps the identifier alone', () => {
	expect(prefixIdentifier('abc123', 'holiday_photo.png', '.png')).toBe('holiday_photo-abc123');
	expect(prefixIdentifier('abc123', 'README', '')).toBe('README-abc123');
	expect(prefixIdentifier('abc123', '🎉.png', '.png')).toBe('abc123');
});
