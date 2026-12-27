import { Button } from '@/components/ui/Button';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { buttonStyles } from '@/styles/ui/button';
import { formatBytes } from '@/utils/file';
import { publicFileURL } from '@/utils/publicFiles';
import { createContext, useContext } from 'react';

/** Set by the public viewer so shared previews avoid account-only endpoints and information. */
export const PublicPreviewContext = createContext(false);
export const usePublicPreview = () => useContext(PublicPreviewContext);

export function PublicFileDetails({
	data,
	reason = 'No preview is available for this file.',
	retry
}: {
	readonly data: FileWithFileMetadata;
	readonly reason?: string;
	readonly retry?: () => void;
}) {
	const metadata = data.fileMetadata;
	const url = publicFileURL(data);
	return (
		<div className="w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-12rem)] overflow-y-auto p-5 md:p-6">
			<h2 className="break-words text-lg font-medium text-highlight">{data.filename}</h2>
			{metadata && (
				<p className="mt-1 text-sm text-default">
					{[metadata.mimeType, formatBytes(metadata.size)].filter(Boolean).join(' · ')}
				</p>
			)}
			<output className="mt-3 block text-sm text-pretty">{reason}</output>
			<div className="mt-4 flex flex-wrap gap-2">
				<a className={buttonStyles({ variant: 'outline' })} href={url} download>
					Download
				</a>
				<a
					className={buttonStyles({ variant: 'outline' })}
					href={url}
					target="_blank"
					rel="noopener noreferrer"
				>
					Open original
				</a>
				{retry && <Button onPress={retry}>Try again</Button>}
			</div>
		</div>
	);
}
