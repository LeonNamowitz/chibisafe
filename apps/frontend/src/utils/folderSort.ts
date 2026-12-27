import { type FileSort, fileSortOptions } from '@/utils/filesBrowser';

/** Menus and links call the first name order `name`, the API calls it `name-asc`. */
export function apiFileSort(sort: FileSort) {
	return sort === 'name' ? ('name-asc' as const) : sort;
}

export function menuFileSort(sort: ReturnType<typeof apiFileSort>): FileSort {
	return sort === 'name-asc' ? 'name' : sort;
}

export function parseFileSort(value: unknown): FileSort | undefined {
	return fileSortOptions.find(option => option.id === value)?.id;
}

export const apiFileSortOptions = fileSortOptions.map(({ id, label }) => ({ id: apiFileSort(id), label }));
