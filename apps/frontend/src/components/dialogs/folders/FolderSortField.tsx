import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { useViewer } from '@/hooks/useViewer';
import { apiFileSortOptions } from '@/utils/folderSort';
import { folderQueryOptions } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';

/** Loads the current order itself, because folder lists do not include it. */
export function FolderSortField({ uuid }: { readonly uuid: string }) {
	const viewer = useViewer();
	const folder = useQuery({ ...folderQueryOptions(viewer?.uuid ?? '', uuid), enabled: Boolean(viewer) });
	return (
		<Select
			// The field has no name until the order is known, so saving early cannot reset it.
			key={folder.data ? 'loaded' : 'loading'}
			name={folder.data ? 'sortOrder' : undefined}
			label="Sort order"
			description={
				folder.isError
					? 'Unable to load the sort order. Saving keeps it as it is.'
					: 'Used in the folder and in its share links. Visitors can choose another order for themselves.'
			}
			defaultSelectedKey={folder.data ? (folder.data.sortOrder ?? 'default') : null}
			placeholder="Loading…"
			isDisabled={!folder.data}
		>
			<SelectTrigger />
			<SelectList>
				{[{ id: 'default', label: 'Use default' }, ...apiFileSortOptions].map(option => (
					<SelectOption key={option.id} id={option.id}>
						{option.label}
					</SelectOption>
				))}
			</SelectList>
		</Select>
	);
}
