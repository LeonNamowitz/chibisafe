import { getLibraryClient } from '@/lib/libraryClient';
import { LIBRARY_PAGE_SIZE } from '@/utils/libraryPagination';
import type { paths } from '@/utils/openapiSchema';
import { retryApiQuery } from '@/utils/sessionQueries';
import type { PreviewTokens } from '@/utils/textPreview/highlight';
import { queryOptions } from '@tanstack/react-query';

export type PublicSnippet =
	paths['/api/v1/snippets/public/{identifier}']['get']['responses'][200]['content']['application/json'];
export type Snippet = paths['/api/v1/snippets/{uuid}']['get']['responses'][200]['content']['application/json'];
export type SnippetSummary =
	paths['/api/v1/snippets']['get']['responses'][200]['content']['application/json']['results'][number];

// Must match the API limit.
export const MAX_SNIPPET_BYTES = 512 * 1024;

/** The grammars that the text preview highlighter can load. */
export const SNIPPET_LANGUAGES: Record<string, { readonly label: string; readonly extension: string }> = {
	text: { label: 'Plain text', extension: 'txt' },
	css: { label: 'CSS', extension: 'css' },
	go: { label: 'Go', extension: 'go' },
	html: { label: 'HTML', extension: 'html' },
	javascript: { label: 'JavaScript', extension: 'js' },
	json: { label: 'JSON', extension: 'json' },
	jsonc: { label: 'JSON with comments', extension: 'jsonc' },
	jsx: { label: 'JSX', extension: 'jsx' },
	markdown: { label: 'Markdown', extension: 'md' },
	python: { label: 'Python', extension: 'py' },
	rust: { label: 'Rust', extension: 'rs' },
	shellscript: { label: 'Shell', extension: 'sh' },
	sql: { label: 'SQL', extension: 'sql' },
	toml: { label: 'TOML', extension: 'toml' },
	tsx: { label: 'TSX', extension: 'tsx' },
	typescript: { label: 'TypeScript', extension: 'ts' },
	xml: { label: 'XML', extension: 'xml' },
	yaml: { label: 'YAML', extension: 'yaml' }
};
// Clients and v6 may use other names for the same grammar.
const aliases: Record<string, string> = {
	bash: 'shellscript',
	js: 'javascript',
	md: 'markdown',
	plaintext: 'text',
	py: 'python',
	rs: 'rust',
	sh: 'shellscript',
	shell: 'shellscript',
	ts: 'typescript',
	txt: 'text',
	yml: 'yaml',
	zsh: 'shellscript'
};

/** The grammar for a stored language name, or plain text. */
export function snippetGrammar(language: string): string {
	const name = Object.hasOwn(aliases, language) ? aliases[language] : language;
	return Object.hasOwn(SNIPPET_LANGUAGES, name) ? name : 'text';
}

/** Names without a grammar keep their own label. */
export function snippetLanguageLabel(language: string): string {
	const grammar = snippetGrammar(language);
	return grammar === 'text' && !['text', 'plaintext', 'txt'].includes(language)
		? language
		: SNIPPET_LANGUAGES[grammar].label;
}

export function snippetFilename({ name, language }: { readonly name: string; readonly language: string }): string {
	const safe =
		name
			// biome-ignore lint/suspicious/noControlCharactersInRegex: Control characters are invalid in filenames.
			.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
			.replace(/^\.+/, '')
			.trim() || 'snippet';
	return /\.[A-Za-z0-9]{1,10}$/.test(safe)
		? safe
		: `${safe}.${SNIPPET_LANGUAGES[snippetGrammar(language)].extension}`;
}

export const snippetPath = (identifier: string) => `/s/${encodeURIComponent(identifier)}`;
export const snippetRawPath = (identifier: string) => `/api/snippet/${encodeURIComponent(identifier)}/raw`;

export const snippetLines = (content: string) => content.split(/\r\n|\r|\n/);

export type LineRange = { readonly start: number; readonly end: number };

/** Read `L10` or `L10-L20`. The lines may be given in either order. */
export function parseLineRange(hash: string, count: number): LineRange | null {
	const match = /^#?L(\d{1,7})(?:-L?(\d{1,7}))?$/.exec(hash);
	if (!match) return null;
	const first = Number(match[1]);
	const last = Number(match[2] ?? match[1]);
	const start = Math.min(first, last);
	const end = Math.min(Math.max(first, last), count);
	return start >= 1 && start <= count ? { start, end } : null;
}

export function lineRangeHash({ start, end }: LineRange): string {
	return start === end ? `L${start}` : `L${start}-L${end}`;
}

/** Text for link previews. */
export function snippetExcerpt({ description, content }: Pick<PublicSnippet, 'description' | 'content'>): string {
	const text = (description || content.slice(0, 1000)).replace(/\s+/g, ' ').trim();
	return text.length > 200 ? `${Array.from(text).slice(0, 199).join('')}…` : text;
}

export function snippetsQueryOptions(owner: string, page: number, search = '') {
	return queryOptions({
		queryKey: ['library', 'snippets', owner, { page, search }],
		queryFn: async ({ signal }) => {
			const { data, error } = await getLibraryClient().GET('/api/v1/snippets', {
				params: {
					query: { limit: LIBRARY_PAGE_SIZE, offset: page * LIBRARY_PAGE_SIZE, query: search || undefined }
				},
				signal
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load snippets.');
			return data;
		},
		retry: (count, error) => retryApiQuery(count, error, 1)
	});
}

export function snippetQueryOptions(owner: string, uuid: string) {
	return queryOptions({
		queryKey: ['library', 'snippet', owner, uuid],
		queryFn: async ({ signal }) => {
			const { data, error } = await getLibraryClient().GET('/api/v1/snippets/{uuid}', {
				params: { path: { uuid } },
				signal
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load this snippet.');
			return data;
		},
		// The editor must always start from the stored text.
		gcTime: 0,
		retry: (count, error) => retryApiQuery(count, error, 1)
	});
}

/**
 * Highlighting runs behind the typing. Until it catches up, lines that did not change keep their colours, also when
 * lines were added or removed above them.
 */
export function reuseTokens(text: string, tokens: PreviewTokens): (string | PreviewTokens[number])[] {
	const lines = snippetLines(text);
	const previous = tokens.map(line => line.map(token => token.content).join(''));
	const shift = previous.length - lines.length;
	let top = 0;
	while (top < lines.length && lines[top] === previous[top]) top++;
	return lines.map((line, index) => {
		if (index < top || previous[index] === line) return tokens[index];
		return previous[index + shift] === line ? tokens[index + shift] : line;
	});
}
