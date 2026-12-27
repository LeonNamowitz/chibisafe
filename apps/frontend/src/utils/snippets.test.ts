import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	SNIPPET_LANGUAGES,
	lineRangeHash,
	parseLineRange,
	reuseTokens,
	snippetExcerpt,
	snippetFilename,
	snippetGrammar,
	snippetLanguageLabel
} from './snippets';
import { highlightText } from './textPreview/highlight';

test('every offered language highlights and unknown ones fall back to plain text', async () => {
	for (const language of Object.keys(SNIPPET_LANGUAGES))
		assert.equal((await highlightText({ text: 'a = 1', language })) !== null, language !== 'text', language);
	assert.equal(snippetGrammar('bash'), 'shellscript');
	assert.equal(snippetGrammar('typescript'), 'typescript');
	for (const language of ['cobol', 'constructor', '__proto__', 'text'])
		assert.equal(snippetGrammar(language), 'text');
	assert.equal(snippetLanguageLabel('js'), 'JavaScript');
	assert.equal(snippetLanguageLabel('plaintext'), 'Plain text');
	assert.equal(snippetLanguageLabel('cobol'), 'cobol');
});

test('line links accept one line or a range within the snippet', () => {
	assert.deepEqual(parseLineRange('#L10', 50), { start: 10, end: 10 });
	assert.deepEqual(parseLineRange('L10-L20', 50), { start: 10, end: 20 });
	assert.deepEqual(parseLineRange('L20-10', 50), { start: 10, end: 20 });
	assert.deepEqual(parseLineRange('L10-L99', 50), { start: 10, end: 50 });
	for (const hash of ['', 'L0', 'L51', 'L', 'L1-', 'L1x', 'top']) assert.equal(parseLineRange(hash, 50), null, hash);
	assert.equal(lineRangeHash({ start: 3, end: 3 }), 'L3');
	assert.equal(lineRangeHash({ start: 3, end: 5 }), 'L3-L5');
});

test('downloads get a safe filename with an extension', () => {
	assert.equal(snippetFilename({ name: 'Deploy script', language: 'bash' }), 'Deploy script.sh');
	assert.equal(snippetFilename({ name: 'app.config.ts', language: 'text' }), 'app.config.ts');
	assert.equal(snippetFilename({ name: '../../etc/passwd', language: 'cobol' }), '_.._etc_passwd.txt');
	assert.equal(snippetFilename({ name: '...', language: 'text' }), 'snippet.txt');
});

test('previews prefer the description and stay short', () => {
	assert.equal(snippetExcerpt({ description: 'About', content: 'text' }), 'About');
	assert.equal(snippetExcerpt({ description: null, content: 'a\n\tb' }), 'a b');
	assert.equal(Array.from(snippetExcerpt({ description: null, content: 'x'.repeat(5000) })).length, 200);
});

test('unchanged lines keep their colours while the highlighter catches up', () => {
	const line = (content: string) => [{ content, offset: 0, color: '#fff' }];
	const tokens = ['a', 'b', 'c'].map(line);
	assert.deepEqual(reuseTokens('a\nbx\nc', tokens), [tokens[0], 'bx', tokens[2]]);
	assert.deepEqual(reuseTokens('a\nnew\nb\nc', tokens), [tokens[0], 'new', tokens[1], tokens[2]]);
	assert.deepEqual(reuseTokens('b\nc', tokens), [tokens[1], tokens[2]]);
	assert.deepEqual(reuseTokens('', tokens), ['']);
});
