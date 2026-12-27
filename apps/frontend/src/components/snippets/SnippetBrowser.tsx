import { DialogContainer } from '@/components/DialogContainer';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { LibraryError } from '@/components/library/LibraryError';
import { Pagination, PaginationSummary } from '@/components/library/Pagination';
import { SnippetEditor, copySnippetLink } from '@/components/snippets/SnippetEditor';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useGallerySearch, useGallerySearchInput } from '@/hooks/useGallerySearch';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { formatBytes } from '@/utils/file';
import { type SnippetSummary, snippetLanguageLabel, snippetPath, snippetsQueryOptions } from '@/utils/snippets';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LinkIcon, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

export function SnippetBrowser() {
	const viewer = useViewer()!;
	const { search, page, updateSearch, setPage } = useGallerySearch();
	const { input, isSearchPending, onInputChange } = useGallerySearchInput(search.search, value =>
		updateSearch({ search: value || undefined }, true)
	);
	const query = useQuery(snippetsQueryOptions(viewer.uuid, page, search.search));
	const [editing, setEditing] = useState<{ uuid?: string } | null>(null);
	const [deleting, setDeleting] = useState<SnippetSummary | null>(null);
	const count = query.data?.count ?? 0;
	return (
		<>
			<PageHeader
				label="Snippets"
				title="Text worth sharing"
				summary={
					query.isPending || isSearchPending ? (
						'Loading snippets…'
					) : query.isError ? (
						'Snippets unavailable'
					) : (
						<PaginationSummary page={page} count={count} />
					)
				}
				actions={
					viewer.permissions.canUploadFiles && (
						<Button variant="filled" onPress={() => setEditing({})}>
							<Plus aria-hidden data-slot="icon" />
							New snippet
						</Button>
					)
				}
			/>
			<Panel>
				<TextField
					aria-label="Search snippets"
					placeholder="Search names and descriptions…"
					type="search"
					prefix={<Search aria-hidden data-slot="icon" />}
					isClearable
					value={input}
					onChange={onInputChange}
				/>
			</Panel>
			<LibraryError error={query.error} retry={() => void query.refetch()} />
			{query.data &&
				(query.data.results.length ? (
					<ul aria-label="Snippets" className="card divide-y divide-white/10">
						{query.data.results.map(snippet => (
							<li key={snippet.uuid} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
								<div className="min-w-0 flex-1 basis-56">
									<a
										href={snippetPath(snippet.identifier)}
										target="_blank"
										rel="noopener noreferrer"
										className="block truncate text-highlight underline-offset-2 hover:underline focus-visible:underline"
									>
										{snippet.name}
									</a>
									{snippet.description && (
										<p className="truncate text-sm text-default">{snippet.description}</p>
									)}
									<p className="mt-1 text-xs text-default tabular-nums">
										{snippetLanguageLabel(snippet.language)} · {formatBytes(snippet.size)} ·{' '}
										<time dateTime={snippet.createdAt}>
											{date.format(new Date(snippet.createdAt))}
										</time>
									</p>
								</div>
								<div className="flex gap-2">
									<Button
										aria-label={`Copy link to ${snippet.name}`}
										className="size-11 p-0"
										onPress={() => copySnippetLink(snippet.identifier)}
									>
										<LinkIcon aria-hidden size={18} />
									</Button>
									<Button
										aria-label={`Edit ${snippet.name}`}
										className="size-11 p-0"
										onPress={() => setEditing({ uuid: snippet.uuid })}
									>
										<Pencil aria-hidden size={18} />
									</Button>
									<Button
										aria-label={`Delete ${snippet.name}`}
										className="size-11 p-0"
										onPress={() => setDeleting(snippet)}
									>
										<Trash2 aria-hidden size={18} />
									</Button>
								</div>
							</li>
						))}
					</ul>
				) : (
					<p className="p-4 text-sm text-default">
						{search.search ? 'No snippets match your search.' : 'You have no snippets yet.'}
					</p>
				))}
			<Pagination
				showSummary={false}
				page={page}
				count={count}
				onChange={setPage}
				disabled={query.isFetching || query.isError || isSearchPending}
			/>
			{editing && <SnippetEditor uuid={editing.uuid} onClose={() => setEditing(null)} />}
			{deleting && <DeleteSnippet snippet={deleting} onClose={() => setDeleting(null)} />}
		</>
	);
}

function DeleteSnippet({ snippet, onClose }: { readonly snippet: SnippetSummary; readonly onClose: () => void }) {
	const client = useQueryClient();
	const remove = useMutation({
		mutationFn: async () => {
			const { error, response } = await openAPIClient.DELETE('/api/v1/snippets/{uuid}', {
				params: { path: { uuid: snippet.uuid } }
			});
			// Already gone is the wanted result.
			if (!response.ok && response.status !== 404)
				throw new Error(error?.message ?? 'Unable to delete the snippet.');
		},
		onSuccess: () => {
			void client.invalidateQueries({ queryKey: ['library', 'snippets'] });
			toast.success('Snippet deleted.');
			onClose();
		}
	});
	return (
		<DialogContainer
			title={`Delete ${snippet.name}?`}
			description="Its public link stops working. This cannot be undone."
			isOpen
			onOpenChange={open => {
				if (!open && !remove.isPending) onClose();
			}}
			isSubmitting={remove.isPending}
			confirmText="Delete"
			onConfirm={() => remove.mutate()}
		>
			<LibraryError error={remove.error} />
		</DialogContainer>
	);
}
