import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Masonry, MasonryMeasurementContext } from '@/components/ui/Masonry';
import { useMaxColumns } from '@/hooks/useMaxColumns';
import { type PublicFile, publicFileURL } from '@/utils/publicFiles';
import { thumbnailURL } from '@/utils/publicMedia';
import { File } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

type PublicGallery = {
	readonly onOpen: (identifier: string) => void;
	readonly focusRequest: string | null;
	readonly onFocused: () => void;
};
// Masonic uses its render prop as a component type, so changing values reach the cards through context.
const PublicGalleryContext = createContext<PublicGallery | null>(null);

function PublicFileItem({ data: file }: { data: PublicFile }) {
	const [failedSource, setFailedSource] = useState<string>();
	const metadata = file.fileMetadata;
	const source = thumbnailURL(file);
	const thumbnail = source !== failedSource && metadata?.thumbnailWidth && metadata.thumbnailHeight;
	const gallery = useContext(PublicGalleryContext);
	const measuring = useContext(MasonryMeasurementContext);
	const link = useRef<HTMLAnchorElement>(null);
	const shouldFocus = gallery?.focusRequest === file.uuid && !measuring;
	const onFocused = gallery?.onFocused;
	useEffect(() => {
		if (!shouldFocus) return;
		link.current?.focus({ preventScroll: true });
		onFocused?.();
	}, [shouldFocus, onFocused]);
	return (
		<a
			ref={link}
			data-public-file={file.uuid}
			href={publicFileURL(file)}
			target="_blank"
			rel="noopener noreferrer"
			aria-label={`Preview ${file.filename}`}
			onClick={event => {
				if (!gallery || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				gallery.onOpen(file.identifier);
			}}
			className="block overflow-hidden outline-1 outline-white/10 focus-visible:outline-2 focus-visible:outline-accent"
		>
			{thumbnail ? (
				<img
					src={source}
					width={metadata.thumbnailWidth ?? undefined}
					height={metadata.thumbnailHeight ?? undefined}
					alt={file.filename}
					loading="lazy"
					className="h-auto w-full"
					onError={() => setFailedSource(source)}
				/>
			) : (
				<span className="flex min-h-32 flex-col items-center justify-center gap-3 bg-card/40 p-4 text-center text-sm text-default">
					<File aria-hidden size={32} />
					<span className="w-full break-words">{file.filename}</span>
				</span>
			)}
		</a>
	);
}

function isInView(uuid: string) {
	const bounds = document.querySelector(`[data-public-file="${CSS.escape(uuid)}"]`)?.getBoundingClientRect();
	return bounds !== undefined && bounds.top >= 0 && bounds.bottom <= window.innerHeight;
}

export function PublicFilesMasonry({ files, ...gallery }: { readonly files: PublicFile[] } & PublicGallery) {
	const maxColumns = useMaxColumns();
	const { focusRequest } = gallery;
	const focusIndex = focusRequest === null ? -1 : files.findIndex(file => file.uuid === focusRequest);
	return (
		<PublicGalleryContext value={gallery}>
			<Masonry
				fallback={<LibrarySkeleton kind="files" />}
				key={files.map(file => file.uuid).join(',')}
				items={files}
				itemKey={file => file.uuid}
				columnWidth={150}
				columnGutter={8}
				maxColumnCount={maxColumns}
				render={PublicFileItem}
				role="list"
				centerIndex={
					focusRequest !== null && focusIndex >= 0 && !isInView(focusRequest) ? focusIndex : undefined
				}
			/>
		</PublicGalleryContext>
	);
}
