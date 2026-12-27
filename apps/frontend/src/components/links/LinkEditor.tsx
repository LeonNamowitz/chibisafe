import { DialogContainer } from '@/components/DialogContainer';
import { LibraryError } from '@/components/library/LibraryError';
import { TextField } from '@/components/ui/TextField';
import { openAPIClient } from '@/lib/openAPIClient';
import { copyText } from '@/utils/clipboard';
import { SHORT_LINK_NAME, type ShortLink, completeDestination, shortLinkPath } from '@/utils/shortLinks';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { toast } from 'sonner';

export const shortLinkURL = (identifier: string) => new URL(shortLinkPath(identifier), window.location.origin).href;

export function copyShortLink(identifier: string) {
	void copyText(shortLinkURL(identifier)).then(
		() => toast.success('Link copied.'),
		() => toast.error('Could not copy the link.')
	);
}

/** Creates a link, or edits where the given one leads. */
export function LinkEditor({ link, onClose }: { readonly link?: ShortLink; readonly onClose: () => void }) {
	const form = useId();
	const client = useQueryClient();
	const [destination, setDestination] = useState(link?.destination ?? '');
	const [name, setName] = useState('');
	const identifier = name.trim();
	const invalidName = identifier !== '' && !SHORT_LINK_NAME.test(identifier);
	const save = useMutation({
		mutationFn: async () => {
			const body = { destination: completeDestination(destination) };
			const { data, error } = link
				? await openAPIClient.PATCH('/api/v1/links/{uuid}', { params: { path: { uuid: link.uuid } }, body })
				: await openAPIClient.POST('/api/v1/links', {
						body: { ...body, identifier: identifier || undefined }
					});
			if (error || !data) throw new Error(error?.message ?? 'Unable to save the link.');
			return data;
		},
		onSuccess: data => {
			void client.invalidateQueries({ queryKey: ['library', 'links'] });
			toast.success(link ? 'Link saved.' : 'Link created.', {
				action: { label: 'Copy link', onClick: () => copyShortLink(data.identifier) }
			});
			onClose();
		}
	});
	const disabled = !destination.trim() || destination === link?.destination || invalidName;
	return (
		<DialogContainer
			title={link ? 'Edit link' : 'New link'}
			description={link ? `${shortLinkPath(link.identifier)} keeps its name and views.` : undefined}
			isOpen
			onOpenChange={open => {
				if (!open && !save.isPending) onClose();
			}}
			isSubmitting={save.isPending}
			isConfirmDisabled={disabled}
			confirmText={link ? 'Save changes' : 'Create link'}
			confirmForm={form}
		>
			<form
				id={form}
				className="flex flex-col gap-4"
				onSubmit={event => {
					event.preventDefault();
					if (!save.isPending && !disabled) save.mutate();
				}}
			>
				<LibraryError error={save.error} />
				<TextField
					autoFocus
					label="Destination"
					placeholder="https://example.com/page"
					maxLength={4096}
					value={destination}
					onChange={setDestination}
					inputProps={{ autoComplete: 'off', inputMode: 'url' }}
				/>
				{!link && (
					<TextField
						label="Custom name (optional)"
						description="Leave empty for a random name."
						maxLength={64}
						value={name}
						onChange={setName}
						isInvalid={invalidName}
						errorMessage="Use letters, digits, hyphens and underscores."
						inputProps={{ autoComplete: 'off', autoCapitalize: 'none', spellCheck: false }}
					/>
				)}
			</form>
		</DialogContainer>
	);
}
