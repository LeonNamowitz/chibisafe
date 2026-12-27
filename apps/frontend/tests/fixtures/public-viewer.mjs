import { readFileSync } from 'node:fs';
import { pdfFixture } from './pdf.mjs';

const image = readFileSync(new URL('./gallery-thumbnail.webp', import.meta.url));
const text = 'const shared = "public text preview";\n';
// Newest first: 120 files over three pages, with one of each document type at the start of page three.
const documents = {
	100: ['notes.js', 'application/javascript'],
	101: ['manual.pdf', 'application/pdf'],
	102: ['broken.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
	103: ['archive.zip', 'application/zip'],
	104: ['song.mp3', 'audio/mpeg']
};
const files = Array.from({ length: 120 }, (_, index) => {
	const [name, mimeType] = documents[index] ?? [`viewer-${index + 1}.webp`, 'image/webp'];
	const visual = mimeType.startsWith('image/');
	return {
		uuid: `viewer-uuid-${index + 1}`,
		identifier: name.split('.')[0],
		filename: name,
		createdAt: '2026-10-02T00:00:00Z',
		thumbnailVersion: visual ? 'v1' : null,
		fileMetadata: {
			uuid: `viewer-metadata-${index + 1}`,
			mimeType,
			size: 1000,
			originalWidth: visual ? 400 : null,
			originalHeight: visual ? 300 : null,
			thumbnailWidth: visual ? 400 : null,
			thumbnailHeight: visual ? 300 : null,
			processingStatus: visual ? 'completed' : 'skipped',
			hash: null
		}
	};
});

/** Serves the shares /share/viewer and /share/viewer-nsfw. Returns false for every other request. */
export function servePublicViewer(url, response) {
	const share = /^\/api\/v1\/folders\/public\/(viewer(?:-nsfw)?)(\/files)?$/.exec(url.pathname);
	if (share && !share[2]) {
		response.end(
			JSON.stringify({
				uuid: share[1],
				name: 'Viewer album',
				description: null,
				isNSFW: share[1] === 'viewer-nsfw',
				createdAt: '2026-10-02T00:00:00Z',
				updatedAt: '2026-10-02T00:00:00Z',
				filesCount: files.length,
				canDownloadZip: false,
				coverImage: null
			})
		);
		return true;
	}
	if (share) {
		const limit = Number(url.searchParams.get('limit') ?? 50);
		const around = url.searchParams.get('around');
		let offset = Number(url.searchParams.get('offset') ?? 0);
		if (around) {
			const index = files.findIndex(file => file.identifier === around);
			if (index < 0) {
				response.statusCode = 404;
				response.end(JSON.stringify({ message: 'File not found' }));
				return true;
			}
			offset = Math.floor(index / limit) * limit;
		}
		response.end(
			JSON.stringify({
				count: files.length,
				results: files.slice(offset, offset + limit),
				...(around ? { offset } : {})
			})
		);
		return true;
	}
	const file = files.find(({ filename }) => url.pathname === `/api/media/${filename}`);
	if (!file) return false;
	const mimeType = file.fileMetadata.mimeType;
	const body = mimeType.startsWith('image/') ? image : mimeType === 'application/pdf' ? pdfFixture : text;
	response.setHeader('Content-Type', mimeType);
	response.end(body);
	return true;
}
