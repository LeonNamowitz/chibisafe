import type { Size } from '@/utils/compare';
import { publicFileURL } from '@/utils/publicFiles';
import { useQuery } from '@tanstack/react-query';

async function loadImage(url: string): Promise<Size> {
	const image = new Image();
	image.src = url;
	await image.decode();
	// SVG files can omit their size.
	return { width: image.naturalWidth || 1000, height: image.naturalHeight || 1000 };
}

/** Uses only the public file URL, so the page reveals nothing that the file itself does not. */
export function useCompareImage(filename: string) {
	const url = publicFileURL({ filename });
	const image = useQuery({
		queryKey: ['compare', 'image', filename],
		queryFn: () => loadImage(url),
		staleTime: Number.POSITIVE_INFINITY,
		retry: false
	});
	const bytes = useQuery({
		queryKey: ['compare', 'bytes', filename],
		queryFn: async ({ signal }) => {
			const response = await fetch(url, { method: 'HEAD', signal });
			return (response.ok && Number(response.headers.get('content-length'))) || null;
		},
		staleTime: Number.POSITIVE_INFINITY,
		retry: false
	});
	return {
		filename,
		url,
		size: image.data,
		bytes: bytes.data ?? null,
		failed: image.isError && !image.isFetching,
		retry: () => {
			void image.refetch();
			void bytes.refetch();
		}
	};
}
export type CompareImage = ReturnType<typeof useCompareImage>;
