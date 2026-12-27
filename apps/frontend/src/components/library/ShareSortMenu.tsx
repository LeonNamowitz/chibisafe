import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { type FileSort, fileSortOptions } from '@/utils/filesBrowser';
import { parseFileSort } from '@/utils/folderSort';
import { ArrowDownUp, ChevronDown } from 'lucide-react';

/** Lets a visitor reorder the shared folder for themselves. The choice lives only in the URL. */
export function ShareSortMenu({
	sort,
	defaultSort,
	onChange
}: {
	readonly sort: FileSort | undefined;
	readonly defaultSort: FileSort;
	readonly onChange: (sort: FileSort | undefined) => void;
}) {
	const selected = sort ?? defaultSort;
	const label = fileSortOptions.find(option => option.id === selected)?.label;
	return (
		<Menu respectScreen={false}>
			<MenuTrigger aria-label={`Sort files: ${label}`} className="mt-3 whitespace-nowrap" static>
				<ArrowDownUp aria-hidden data-slot="icon" />
				{label}
				<ChevronDown aria-hidden data-slot="icon" />
			</MenuTrigger>
			<MenuContent
				aria-label="Sort files"
				classNames={{ popover: 'rounded-xl border-white/10 bg-card dark:bg-card shadow-floating' }}
				selectionMode="single"
				selectedKeys={[selected]}
				disallowEmptySelection
				onAction={key => {
					const next = parseFileSort(key);
					if (next) onChange(next === defaultSort ? undefined : next);
				}}
			>
				{fileSortOptions.map(option => (
					<MenuItem
						key={option.id}
						id={option.id}
						shouldCloseOnSelect
						className="rounded-lg bg-transparent dark:bg-transparent text-highlight dark:text-highlight hover:bg-white/5 dark:hover:bg-white/5 focus-visible:bg-white/5 dark:focus-visible:bg-white/5 [&>[data-slot=checked-icon]]:bg-accent [&_[data-slot=checked-icon]>svg]:text-base-neutral-900"
					>
						{option.label}
					</MenuItem>
				))}
			</MenuContent>
		</Menu>
	);
}
