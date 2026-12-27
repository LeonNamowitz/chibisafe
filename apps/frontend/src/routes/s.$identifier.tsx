import { SnippetCode } from '@/components/snippets/SnippetCode';
import { Button } from '@/components/ui/Button';
import { getPublicSnippet } from '@/lib/publicSnippets.functions';
import { buttonStyles } from '@/styles/ui/button';
import { copyText } from '@/utils/clipboard';
import { NO_INDEX } from '@/utils/crawling';
import { formatBytes } from '@/utils/file';
import { sharingMetadata, siteSharingImage } from '@/utils/sharingMetadata';
import {
	snippetExcerpt,
	snippetFilename,
	snippetLanguageLabel,
	snippetLines,
	snippetPath,
	snippetRawPath
} from '@/utils/snippets';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { Copy, Download, FileText, WrapText } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-aria-components';
import { toast } from 'sonner';

// Same path as v6. Outside the default layout, so it works without an account.
export const Route = createFileRoute('/s/$identifier')({
	// Selecting lines changes only the hash.
	shouldReload: ({ cause }) => (cause === 'stay' ? false : undefined),
	loader: async ({ params }) => {
		if (!/^[A-Za-z0-9_-]{1,128}$/.test(params.identifier)) throw notFound();
		const snippet = await getPublicSnippet({ data: params.identifier });
		if (!snippet) throw notFound();
		return snippet;
	},
	head: ({ loaderData: snippet, match }) => {
		const robots = { name: 'robots', content: NO_INDEX };
		if (!snippet) return { meta: [robots] };
		const {
			siteOrigin,
			siteSettings: { siteName, sharingImageVersion }
		} = match.context;
		const metadata = sharingMetadata({
			siteName,
			title: `${snippet.name} | ${siteName}`,
			description: snippetExcerpt(snippet),
			url: new URL(snippetPath(snippet.identifier), siteOrigin).href,
			image: siteSharingImage(siteOrigin, siteName, sharingImageVersion)
		});
		return { ...metadata, meta: [...metadata.meta, robots] };
	},
	notFoundComponent: () => (
		<main className="p-8">
			<h1 className="text-lg">Snippet unavailable</h1>
			<p className="mt-2 text-sm text-default">This link is wrong or the snippet was deleted.</p>
		</main>
	),
	component: Page
});

// A fixed locale and time zone keep the server and browser output identical.
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

function Page() {
	const snippet = Route.useLoaderData();
	const [wrap, setWrap] = useState(true);
	const raw = snippetRawPath(snippet.identifier);
	const lines = snippetLines(snippet.content).length;
	return (
		<main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-4 p-3 sm:p-6">
			<header className="flex flex-wrap items-end justify-between gap-4">
				<div className="min-w-0 flex-1 basis-64">
					<h1 className="text-xl font-semibold text-highlight [overflow-wrap:anywhere]">{snippet.name}</h1>
					{snippet.description && (
						<p className="mt-1 whitespace-pre-line text-sm text-default [overflow-wrap:anywhere]">
							{snippet.description}
						</p>
					)}
					<p className="mt-2 text-xs text-default tabular-nums">
						{snippetLanguageLabel(snippet.language)} · {lines} {lines === 1 ? 'line' : 'lines'} ·{' '}
						{formatBytes(new TextEncoder().encode(snippet.content).length)} ·{' '}
						<time dateTime={snippet.createdAt}>{date.format(new Date(snippet.createdAt))}</time>
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button
						aria-pressed={wrap}
						variant={wrap ? 'filled' : 'outline'}
						onPress={() => setWrap(value => !value)}
					>
						<WrapText aria-hidden data-slot="icon" />
						Wrap
					</Button>
					<Button
						onPress={() =>
							void copyText(snippet.content).then(
								() => toast.success('Snippet copied.'),
								() => toast.error('Could not copy the snippet.')
							)
						}
					>
						<Copy aria-hidden data-slot="icon" />
						Copy
					</Button>
					<Link href={raw} data-variant="outline" className={buttonStyles({ variant: 'outline' })}>
						<FileText aria-hidden data-slot="icon" />
						Raw
					</Link>
					<Link
						href={raw}
						download={snippetFilename(snippet)}
						data-variant="outline"
						className={buttonStyles({ variant: 'outline' })}
					>
						<Download aria-hidden data-slot="icon" />
						Download
					</Link>
				</div>
			</header>
			<section
				aria-label="Snippet contents"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to focus and scroll long lines.
				tabIndex={0}
				className="min-w-0 overflow-x-auto rounded-lg bg-card outline-none focus-visible:ring-2 focus-visible:ring-accent"
			>
				<SnippetCode content={snippet.content} language={snippet.language} wrap={wrap} />
			</section>
		</main>
	);
}
