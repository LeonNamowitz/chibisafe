import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useAdminMutation } from '@/hooks/useAdminMutation';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import { formatBytes } from '@/utils/file';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

export function PurgeAnonymousFiles() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button onPress={() => setOpen(true)}>Purge anonymous files</Button>
			{open && <PurgeDialog onClose={() => setOpen(false)} />}
		</>
	);
}

const files = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

function PurgeDialog({ onClose }: { readonly onClose: () => void }) {
	const mutation = useAdminMutation();
	const [typed, setTyped] = useState('');
	const summary = useQuery({
		queryKey: ['admin', 'anonymous-files'],
		retry: false,
		staleTime: 0,
		gcTime: 0,
		queryFn: async ({ signal }) =>
			requireSuccess(await openAPIClient.GET('/api/v1/admin/files/anonymous', { signal }))
	});
	const count = summary.data?.count ?? 0;

	async function purge() {
		const ok = await mutation.run(
			async () =>
				requireSuccess(await openAPIClient.POST('/api/v1/admin/files/purge-anonymous', { body: { count } })),
			`${files(count)} deleted.`
		);
		if (ok) return onClose();
		// The count may have changed. Never keep a confirmation of the old one.
		setTyped('');
		await summary.refetch();
	}

	return (
		<ManagementDialog
			title="Purge anonymous files"
			description="Permanently delete every file without an owner, including quarantined files. This cannot be undone."
			pending={mutation.pending}
			error={mutation.error}
			onClose={onClose}
			onConfirm={() => void purge()}
			confirmText="Delete files"
			destructive
			disabled={!count || summary.isFetching || typed.trim() !== String(count)}
		>
			<AccountFeedback
				pending={summary.isPending}
				error={summary.error}
				loadingLabel="Counting files"
				onRetry={() => void summary.refetch()}
			>
				<div className="space-y-4 text-sm text-default">
					<p className="text-pretty">
						A file also loses its owner when that person’s account is deleted. Those files are deleted too,
						not only uploads made without signing in.
					</p>
					{count ? (
						<>
							<p className="font-medium text-highlight tabular-nums">
								{files(count)}, {formatBytes(summary.data?.totalSize ?? 0)}
							</p>
							<TextField
								label={`Type ${count} to confirm`}
								autoComplete="off"
								inputProps={{ inputMode: 'numeric', 'data-1p-ignore': true }}
								value={typed}
								onChange={setTyped}
								isDisabled={mutation.pending}
							/>
						</>
					) : (
						<p className="font-medium text-highlight">There are no files without an owner.</p>
					)}
				</div>
			</AccountFeedback>
		</ManagementDialog>
	);
}
