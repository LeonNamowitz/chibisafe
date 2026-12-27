import { DialogContainer } from '@/components/DialogContainer';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { LibraryError } from '@/components/library/LibraryError';
import { Pagination, PaginationSummary } from '@/components/library/Pagination';
import { LinkEditor, copyShortLink, shortLinkURL } from '@/components/links/LinkEditor';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useGallerySearch, useGallerySearchInput } from '@/hooks/useGallerySearch';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { type ShortLink, shortLinkPath, shortLinksQueryOptions } from '@/utils/shortLinks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LinkIcon, Pencil, Plus, QrCode, Search, Trash2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { toast } from 'sonner';

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
const number = new Intl.NumberFormat('en');

type OpenDialog = { action: 'create' } | { action: 'edit' | 'delete' | 'qr'; link: ShortLink };

export function LinkBrowser() {
	const viewer = useViewer()!;
	const { search, page, updateSearch, setPage } = useGallerySearch();
	const { input, isSearchPending, onInputChange } = useGallerySearchInput(search.search, value =>
		updateSearch({ search: value || undefined }, true)
	);
	const query = useQuery(shortLinksQueryOptions(viewer.uuid, page, search.search));
	const [dialog, setDialog] = useState<OpenDialog | null>(null);
	const close = () => setDialog(null);
	const count = query.data?.count ?? 0;
	return (
		<>
			<PageHeader
				label="Links"
				title="Short links"
				summary={
					query.isPending || isSearchPending ? (
						'Loading links…'
					) : query.isError ? (
						'Links unavailable'
					) : (
						<PaginationSummary page={page} count={count} />
					)
				}
				actions={
					viewer.permissions.canUploadFiles && (
						<Button variant="filled" onPress={() => setDialog({ action: 'create' })}>
							<Plus aria-hidden data-slot="icon" />
							New link
						</Button>
					)
				}
			/>
			<Panel>
				<TextField
					aria-label="Search links"
					placeholder="Search names and destinations…"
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
					<ul aria-label="Links" className="card divide-y divide-white/10">
						{query.data.results.map(link => (
							<li key={link.uuid} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
								<div className="min-w-0 flex-1 basis-56">
									<a
										href={shortLinkPath(link.identifier)}
										target="_blank"
										rel="noopener noreferrer"
										className="block truncate text-highlight underline-offset-2 hover:underline focus-visible:underline"
									>
										{shortLinkPath(link.identifier)}
									</a>
									<p className="truncate text-sm text-default" title={link.destination}>
										{link.destination}
									</p>
									<p className="mt-1 text-xs text-default tabular-nums">
										{number.format(link.views)} {link.views === 1 ? 'view' : 'views'} ·{' '}
										<time dateTime={link.createdAt}>{date.format(new Date(link.createdAt))}</time>
									</p>
								</div>
								<div className="flex gap-2">
									<Button
										aria-label={`Copy link ${link.identifier}`}
										className="size-11 p-0"
										onPress={() => copyShortLink(link.identifier)}
									>
										<LinkIcon aria-hidden size={18} />
									</Button>
									<Button
										aria-label={`Show QR code for ${link.identifier}`}
										className="size-11 p-0"
										onPress={() => setDialog({ action: 'qr', link })}
									>
										<QrCode aria-hidden size={18} />
									</Button>
									<Button
										aria-label={`Edit ${link.identifier}`}
										className="size-11 p-0"
										onPress={() => setDialog({ action: 'edit', link })}
									>
										<Pencil aria-hidden size={18} />
									</Button>
									<Button
										aria-label={`Delete ${link.identifier}`}
										className="size-11 p-0"
										onPress={() => setDialog({ action: 'delete', link })}
									>
										<Trash2 aria-hidden size={18} />
									</Button>
								</div>
							</li>
						))}
					</ul>
				) : (
					<p className="p-4 text-sm text-default">
						{search.search ? 'No links match your search.' : 'You have no links yet.'}
					</p>
				))}
			<Pagination
				showSummary={false}
				page={page}
				count={count}
				onChange={setPage}
				disabled={query.isFetching || query.isError || isSearchPending}
			/>
			{dialog?.action === 'create' && <LinkEditor onClose={close} />}
			{dialog?.action === 'edit' && <LinkEditor link={dialog.link} onClose={close} />}
			{dialog?.action === 'delete' && <DeleteLink link={dialog.link} onClose={close} />}
			{dialog?.action === 'qr' && <LinkQRCode link={dialog.link} onClose={close} />}
		</>
	);
}

function LinkQRCode({ link, onClose }: { readonly link: ShortLink; readonly onClose: () => void }) {
	const url = shortLinkURL(link.identifier);
	return (
		<DialogContainer
			title="QR code"
			description="Scan to open this link."
			isOpen
			onOpenChange={open => {
				if (!open) onClose();
			}}
			cancelText="Close"
			hasConfirmButton={false}
		>
			<div className="flex flex-col items-center gap-3">
				<QRCodeSVG
					role="img"
					aria-label={`QR code for ${url}`}
					className="h-auto max-w-full shrink-0 forced-color-adjust-none"
					marginSize={4}
					size={220}
					value={url}
				/>
				<p className="text-center text-sm text-default [overflow-wrap:anywhere]">{url}</p>
			</div>
		</DialogContainer>
	);
}

function DeleteLink({ link, onClose }: { readonly link: ShortLink; readonly onClose: () => void }) {
	const client = useQueryClient();
	const remove = useMutation({
		mutationFn: async () => {
			const { error, response } = await openAPIClient.DELETE('/api/v1/links/{uuid}', {
				params: { path: { uuid: link.uuid } }
			});
			// Already gone is the wanted result.
			if (!response.ok && response.status !== 404)
				throw new Error(error?.message ?? 'Unable to delete the link.');
		},
		onSuccess: () => {
			void client.invalidateQueries({ queryKey: ['library', 'links'] });
			toast.success('Link deleted.');
			onClose();
		}
	});
	return (
		<DialogContainer
			title={`Delete ${shortLinkPath(link.identifier)}?`}
			description="It stops working, and anyone who can create links can take its name."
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
