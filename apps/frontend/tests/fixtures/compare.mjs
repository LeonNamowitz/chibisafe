import { deflateSync } from 'node:zlib';

function crc(buffer) {
	let value = ~0;
	for (const byte of buffer) {
		value ^= byte;
		for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
	}
	return ~value >>> 0;
}

function chunk(type, data) {
	const body = Buffer.concat([Buffer.from(type), data]);
	const result = Buffer.alloc(body.length + 8);
	result.writeUInt32BE(data.length);
	body.copy(result, 4);
	result.writeUInt32BE(crc(body), body.length + 4);
	return result;
}

/** A solid-colour PNG, so tests can read which image is on top from a screenshot. */
function png(width, height, colour) {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width);
	header.writeUInt32BE(height, 4);
	header.set([8, 2], 8);
	const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from(colour))]);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
		chunk('IEND', Buffer.alloc(0))
	]);
}

const images = {
	'compare-red.png': png(1600, 1200, [200, 0, 0]),
	'compare-green.png': png(400, 300, [0, 200, 0]),
	'compare-dark.png': png(1600, 1200, [190, 0, 0]),
	'compare-tall.png': png(300, 600, [0, 0, 200]),
	'compare-broken.png': Buffer.from('not an image')
};

/** Serves the images used by the compare tests. Returns false for every other request. */
export function serveCompareImages(url, response) {
	const image = images[url.pathname.replace('/api/media/', '')];
	if (!url.pathname.startsWith('/api/media/') || !image) return false;
	response.setHeader('Content-Type', 'image/png');
	response.setHeader('Content-Length', image.length);
	response.end(image);
	return true;
}
