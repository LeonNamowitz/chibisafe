import { LibraryError } from '@/components/library/LibraryError';
import { Button } from '@/components/ui/Button';
import { ModalBody, ModalContent, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/Modal';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { TextArea } from '@/components/ui/TextArea';
import { TextField } from '@/components/ui/TextField';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { copyText } from '@/utils/clipboard';
import {
	MAX_SNIPPET_BYTES,
	SNIPPET_LANGUAGES,
	type Snippet,
	snippetLanguageLabel,
	snippetPath,
	snippetQueryOptions
} from '@/utils/snippets';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

export function copySnippetLink(identifier: string) {
	void copyText(new URL(snippetPath(identifier), window.location.origin).href).then(
		() => toast.success('Link copied.'),
		() => toast.error('Could not copy the link.')
	);
}

/** Creates a snippet, or edits the one with the given UUID. */
export function SnippetEditor({ uuid, onClose }: { readonly uuid?: string; readonly onClose: () => void }) {
	const viewer = useViewer()!;
	const snippet = useQuery({ ...snippetQueryOptions(viewer.uuid, uuid ?? ''), enabled: uuid !== undefined });
	const [edited, setEdited] = useState(false);
	const title = uuid ? 'Edit snippet' : 'New snippet';
	return (
		<ModalContent
			isOpen
			size="4xl"
			aria-label={title}
			closeButton={false}
			// A stray click or Escape must not discard typed text.
			isDismissable={!edited}
			isKeyboardDismissDisabled={edited}
			onOpenChange={open => {
				if (!open) onClose();
			}}
		>
			<ModalHeader>
				<ModalTitle>{title}</ModalTitle>
			</ModalHeader>
			{uuid && !snippet.data ? (
				<>
					<ModalBody>
						{snippet.error ? (
							<LibraryError error={snippet.error} retry={() => void snippet.refetch()} />
						) : (
							<output className="text-sm">Loading snippet…</output>
						)}
					</ModalBody>
					<ModalFooter>
						<Button onPress={onClose}>Cancel</Button>
					</ModalFooter>
				</>
			) : (
				<SnippetForm snippet={snippet.data} onEditedChange={setEdited} onClose={onClose} />
			)}
		</ModalContent>
	);
}

function SnippetForm({
	snippet,
	onEditedChange,
	onClose
}: {
	readonly snippet?: Snippet;
	readonly onEditedChange: (edited: boolean) => void;
	readonly onClose: () => void;
}) {
	const client = useQueryClient();
	// Keep the text the form started with, even if the list refreshes the query behind it.
	const [initial] = useState({
		name: snippet?.name ?? '',
		description: snippet?.description ?? '',
		language: snippet?.language ?? 'text',
		content: snippet?.content ?? ''
	});
	const [values, setValues] = useState(initial);
	const set = (patch: Partial<typeof values>) => {
		const next = { ...values, ...patch };
		setValues(next);
		onEditedChange(JSON.stringify(next) !== JSON.stringify(initial));
	};
	const tooLarge = new TextEncoder().encode(values.content).length > MAX_SNIPPET_BYTES;
	const save = useMutation({
		mutationFn: async () => {
			const { data, error } = snippet
				? await openAPIClient.PATCH('/api/v1/snippets/{uuid}', {
						params: { path: { uuid: snippet.uuid } },
						// Browsers normalize line endings while editing. Send only the fields that changed.
						body: Object.fromEntries(
							Object.entries(values).filter(
								([key, value]) => value !== initial[key as keyof typeof initial]
							)
						)
					})
				: await openAPIClient.POST('/api/v1/snippets', { body: values });
			if (error || !data) throw new Error(error?.message ?? 'Unable to save the snippet.');
			return data;
		},
		onSuccess: data => {
			void client.invalidateQueries({ queryKey: ['library', 'snippets'] });
			toast.success(snippet ? 'Snippet saved.' : 'Snippet created.', {
				action: { label: 'Copy link', onClick: () => copySnippetLink(data.identifier) }
			});
			onClose();
		}
	});
	const unchanged = snippet !== undefined && JSON.stringify(values) === JSON.stringify(initial);
	const languages = Object.hasOwn(SNIPPET_LANGUAGES, initial.language)
		? Object.keys(SNIPPET_LANGUAGES)
		: [initial.language, ...Object.keys(SNIPPET_LANGUAGES)];
	return (
		<form
			className="flex min-h-0 flex-col"
			onSubmit={event => {
				event.preventDefault();
				if (!save.isPending) save.mutate();
			}}
		>
			<ModalBody>
				<LibraryError error={save.error} />
				<div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
					<TextField
						autoFocus
						label="Name"
						maxLength={200}
						value={values.name}
						onChange={name => set({ name })}
						inputProps={{ autoComplete: 'off' }}
					/>
					<Select
						label="Language"
						selectedKey={values.language}
						onSelectionChange={key => {
							if (typeof key === 'string') set({ language: key });
						}}
					>
						<SelectTrigger />
						<SelectList>
							{languages.map(language => (
								<SelectOption key={language} id={language} textValue={snippetLanguageLabel(language)}>
									{snippetLanguageLabel(language)}
								</SelectOption>
							))}
						</SelectList>
					</Select>
				</div>
				<TextField
					label="Description (optional)"
					maxLength={1000}
					value={values.description}
					onChange={description => set({ description })}
					inputProps={{ autoComplete: 'off' }}
				/>
				<TextArea
					label="Content"
					spellCheck="false"
					value={values.content}
					onChange={content => set({ content })}
					errorMessage={tooLarge ? 'Snippets are limited to 512 KiB. Upload a file instead.' : undefined}
					className="[&_textarea]:min-h-[min(24rem,40dvh)] [&_textarea]:font-mono"
				/>
			</ModalBody>
			<ModalFooter>
				<Button isDisabled={save.isPending} onPress={onClose}>
					Cancel
				</Button>
				<Button
					type="submit"
					variant="filled"
					isDisabled={save.isPending || unchanged || tooLarge || !values.name.trim() || !values.content}
				>
					{save.isPending ? 'Saving…' : snippet ? 'Save changes' : 'Create snippet'}
				</Button>
			</ModalFooter>
		</form>
	);
}
