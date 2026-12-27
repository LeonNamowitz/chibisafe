import { FileAudioPreview } from '@/components/Masonries/files/FileAudioPreview';
import { DOCX_MIME_TYPE, FileDocxPreview } from '@/components/Masonries/files/FileDocxPreview';
import { FileImagePreview } from '@/components/Masonries/files/FileImagePreview';
import { FilePdfPreview } from '@/components/Masonries/files/FilePdfPreview';
import { FileTextPreview } from '@/components/Masonries/files/FileTextPreview';
import { FileVideoPreview } from '@/components/Masonries/files/FileVideoPreview';
import { PublicFileDetails, PublicPreviewContext } from '@/components/library/PublicFileDetails';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { modalContentStyles, modalOverlayStyles } from '@/components/ui/Modal';
import { Tooltip, TooltipContent } from '@/components/ui/Tooltip';
import type { usePublicViewer } from '@/hooks/usePublicViewer';
import { buttonStyles } from '@/styles/ui/button';
import { copyText } from '@/utils/clipboard';
import { type PublicFile, publicFileURL, publicPreviewFile } from '@/utils/publicFiles';
import { ChevronLeft, ChevronRight, Download, ExternalLink, LinkIcon, Loader2, X } from 'lucide-react';
import { type TouchEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Modal, ModalOverlay } from 'react-aria-components';
import { toast } from 'sonner';
import { useEventListener } from 'usehooks-ts';

const OVERLAY_ID = 'public-viewer-overlay';
const SWIPE_DISTANCE = 80;
const toolbarButton = 'size-11';

function PublicPreview({
	file,
	previousFile,
	nextFile,
	onStep
}: {
	readonly file: PublicFile;
	readonly previousFile: PublicFile | undefined;
	readonly nextFile: PublicFile | undefined;
	readonly onStep: (direction: -1 | 1) => void;
}) {
	const data = useMemo(() => publicPreviewFile(file), [file]);
	const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
	const touchStart = useRef<{ x: number; y: number } | null>(null);
	const mimeType = file.fileMetadata?.mimeType?.split(';', 1)[0].trim().toLowerCase() ?? '';
	const isDocx =
		mimeType === DOCX_MIME_TYPE ||
		((!mimeType || mimeType === 'application/octet-stream') && file.filename.toLowerCase().endsWith('.docx'));
	const imageSource = (neighbour: PublicFile | undefined) =>
		neighbour?.fileMetadata?.mimeType?.startsWith('image/') ? publicFileURL(neighbour) : undefined;

	const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
		const touch = event.touches[0];
		const image = event.currentTarget.querySelector('img');
		// One finger pans a zoomed image, and two fingers zoom it.
		const zoomed =
			image !== null &&
			image.getBoundingClientRect().width > event.currentTarget.getBoundingClientRect().width + 1;
		touchStart.current = event.touches.length === 1 && !zoomed ? { x: touch.clientX, y: touch.clientY } : null;
	};
	const onTouchMove = (event: TouchEvent<HTMLDivElement>) => {
		const start = touchStart.current;
		if (!start || event.touches.length !== 1) {
			touchStart.current = null;
			return;
		}
		const x = event.touches[0].clientX - start.x;
		const y = event.touches[0].clientY - start.y;
		if (Math.abs(x) < SWIPE_DISTANCE || Math.abs(x) < Math.abs(y)) return;
		touchStart.current = null;
		onStep(x < 0 ? 1 : -1);
	};

	if (status === 'failed') return <PublicFileDetails data={data} reason="This file could not be previewed." />;
	if (mimeType.startsWith('image/'))
		return (
			<FileImagePreview
				data={data}
				previousSrc={imageSource(previousFile)}
				nextSrc={imageSource(nextFile)}
				onTouchStart={onTouchStart}
				onTouchMove={onTouchMove}
			/>
		);
	if (mimeType.startsWith('video/'))
		return (
			<>
				{status === 'loading' && (
					<div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-neutral-900/30">
						<Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" size={36} />
					</div>
				)}
				<FileVideoPreview data={data} onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} />
			</>
		);
	if (mimeType.startsWith('audio/')) return <FileAudioPreview data={data} onError={() => setStatus('failed')} />;
	if (mimeType === 'application/pdf') return <FilePdfPreview data={data} isAdmin={false} />;
	if (isDocx) return <FileDocxPreview data={data} isAdmin={false} />;
	return <FileTextPreview data={data} isAdmin={false} />;
}

function PublicViewerToolbar({
	file,
	position,
	count,
	loading,
	onClose
}: {
	readonly file: PublicFile;
	readonly position: number;
	readonly count: number;
	readonly loading: boolean;
	readonly onClose: () => void;
}) {
	const url = publicFileURL(file);
	const copyLink = () => {
		const link = new URL(window.location.pathname, window.location.origin);
		// The page is left out because it changes when files are added.
		link.searchParams.set('file', file.identifier);
		void copyText(link.href).then(
			() => toast.success('Link copied.'),
			error => toast.error(error instanceof Error ? error.message : 'Could not copy link.')
		);
	};
	return (
		<div className="fixed inset-x-0 top-0 z-10 flex min-h-24 w-fit max-w-full items-center justify-center gap-2 justify-self-center p-4">
			<output
				aria-label={`File ${position} of ${count}`}
				className="flex min-w-20 items-center justify-center gap-2 whitespace-nowrap text-sm text-highlight tabular-nums"
			>
				{loading ? (
					<Loader2 aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
				) : (
					`${position} / ${count}`
				)}
			</output>
			<Tooltip delay={250}>
				<Link
					aria-label="Open original"
					className={buttonStyles({ variant: 'unset', size: 'icon', className: toolbarButton })}
					href={url}
					target="_blank"
					rel="noopener noreferrer"
				>
					<ExternalLink aria-hidden size={22} />
				</Link>
				<TooltipContent>Open original</TooltipContent>
			</Tooltip>
			<Tooltip delay={250}>
				<Button aria-label="Copy link" className={toolbarButton} size="icon" variant="unset" onPress={copyLink}>
					<LinkIcon aria-hidden size={22} />
				</Button>
				<TooltipContent>Copy link</TooltipContent>
			</Tooltip>
			<Tooltip delay={250}>
				<Link
					aria-label="Download"
					className={buttonStyles({ variant: 'unset', size: 'icon', className: toolbarButton })}
					href={url}
					download
				>
					<Download aria-hidden size={22} />
				</Link>
				<TooltipContent>Download</TooltipContent>
			</Tooltip>
			<Button aria-label="Close preview" className={toolbarButton} size="icon" variant="unset" onPress={onClose}>
				<X aria-hidden size={22} />
			</Button>
		</div>
	);
}

/** Reports when the dialog has left the page, after its exit animation releases focus and scrolling. */
function ClosedSignal({ onClosed }: { readonly onClosed: () => void }) {
	const callback = useRef(onClosed);
	callback.current = onClosed;
	useEffect(() => () => callback.current(), []);
	return null;
}

export function PublicViewer({ viewer }: { readonly viewer: ReturnType<typeof usePublicViewer> }) {
	const { current, count, loading, canPrevious, canNext, previousFile, nextFile, close, step } = viewer;
	// The exit animation still needs the file after the URL has dropped it.
	const [last, setLast] = useState(current);
	if (current && (current.file !== last?.file || current.position !== last.position)) setLast(current);
	const shown = current ?? last;

	useEventListener('keydown', event => {
		if (
			!current ||
			event.defaultPrevented ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			event.shiftKey ||
			(event.target instanceof HTMLElement &&
				event.target.closest(
					'input, textarea, select, [contenteditable], media-controller, [data-text-preview]'
				))
		)
			return;
		if (event.key === 'ArrowLeft') void step(-1);
		else if (event.key === 'ArrowRight') void step(1);
	});

	return (
		<ModalOverlay
			// @ts-expect-error - id is not a valid prop for ModalOverlay
			id={OVERLAY_ID}
			className={renderProps =>
				modalOverlayStyles({ ...renderProps, className: 'px-4 py-24 md:px-20', isBlurred: true })
			}
			isDismissable
			isOpen={current !== null}
			onOpenChange={isOpen => {
				if (!isOpen) close();
			}}
			shouldCloseOnInteractOutside={element => element.id === OVERLAY_ID}
		>
			<Modal className="w-auto max-h-full max-w-full">
				{renderProps =>
					shown && (
						<Dialog aria-label={shown.file.filename} className="overflow-visible p-0">
							<ClosedSignal onClosed={viewer.onClosed} />
							<PublicViewerToolbar
								file={shown.file}
								position={shown.position}
								count={count}
								loading={loading}
								onClose={close}
							/>
							<div
								className={modalContentStyles({
									...renderProps,
									className: 'w-auto overflow-hidden max-w-none!',
									size: '5xl'
								})}
							>
								<div
									key={shown.file.uuid}
									className="relative flex max-h-[inherit] flex-col overflow-hidden p-0"
								>
									<PublicPreviewContext value={true}>
										<PublicPreview
											file={shown.file}
											previousFile={previousFile}
											nextFile={nextFile}
											onStep={direction => void step(direction)}
										/>
									</PublicPreviewContext>
								</div>
							</div>
							<Button
								aria-label="Previous file"
								className="absolute top-full right-1/2 mt-3 mr-1.5 size-11 rounded-full p-0 shadow-floating md:top-1/2 md:right-full md:mt-0 md:mr-3 md:-translate-y-1/2"
								isDisabled={!canPrevious}
								onPress={() => void step(-1)}
								size="icon"
								variant="outline"
							>
								<ChevronLeft aria-hidden size={20} />
							</Button>
							<Button
								aria-label="Next file"
								className="absolute top-full left-1/2 mt-3 ml-1.5 size-11 rounded-full p-0 shadow-floating md:top-1/2 md:left-full md:mt-0 md:ml-3 md:-translate-y-1/2"
								isDisabled={!canNext}
								onPress={() => void step(1)}
								size="icon"
								variant="outline"
							>
								<ChevronRight aria-hidden size={20} />
							</Button>
						</Dialog>
					)
				}
			</Modal>
		</ModalOverlay>
	);
}
