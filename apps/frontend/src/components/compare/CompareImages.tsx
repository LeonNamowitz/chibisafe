import { CompareStage, comparePane } from '@/components/compare/CompareStage';
import { Button } from '@/components/ui/Button';
import { ButtonGroup } from '@/components/ui/ButtonGroup';
import { type CompareImage, useCompareImage } from '@/hooks/useCompareImage';
import {
	COMPARE_MODES,
	type CompareMode,
	type CompareSearch,
	type CompareView,
	type Size,
	compareBox,
	hasDifferentAspect,
	placeView,
	zoomView
} from '@/utils/compare';
import { formatBytes } from '@/utils/file';
import {
	ArrowLeftRight,
	Columns2,
	Diff,
	Eye,
	Layers,
	Loader2,
	Minus,
	Plus,
	SeparatorHorizontal,
	SeparatorVertical
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useEventListener } from 'usehooks-ts';

const modes = {
	slider: { label: 'Slider', icon: SeparatorVertical },
	side: { label: 'Side by side', icon: Columns2 },
	overlay: { label: 'Overlay', icon: Layers },
	difference: { label: 'Difference', icon: Diff },
	blink: { label: 'Blink', icon: Eye }
} satisfies Record<CompareMode, { label: string; icon: typeof Eye }>;

function ImageLabel({ side, image }: { readonly side: 'A' | 'B'; readonly image: CompareImage }) {
	const details = [
		image.size && `${image.size.width} × ${image.size.height}`,
		image.bytes !== null && formatBytes(image.bytes)
	].filter(Boolean);
	return (
		<section aria-label={`Image ${side}`} className="flex min-w-0 flex-1 items-center gap-2 text-sm">
			<span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-card font-medium text-highlight">
				{side}
			</span>
			<div className="min-w-0">
				<a
					href={image.url}
					target="_blank"
					rel="noopener noreferrer"
					title={image.filename}
					className="block truncate text-highlight underline-offset-2 hover:underline focus-visible:underline"
				>
					{image.filename}
				</a>
				<p className="truncate text-xs text-default tabular-nums">
					{image.failed ? 'Failed to load' : details.join(' · ') || 'Loading…'}
				</p>
			</div>
		</section>
	);
}

function Range({
	label,
	value,
	min,
	max,
	unit,
	onChange
}: {
	readonly label: string;
	readonly value: number;
	readonly min: number;
	readonly max: number;
	readonly unit: string;
	readonly onChange: (value: number) => void;
}) {
	const id = useId();
	return (
		<div className="flex min-h-11 items-center gap-2 text-sm text-default">
			<label htmlFor={id}>{label}</label>
			<input
				id={id}
				type="range"
				className="w-32 accent-accent"
				min={min}
				max={max}
				value={value}
				aria-valuetext={`${value}${unit}`}
				onChange={event => onChange(Number(event.target.value))}
			/>
			<span className="w-10 tabular-nums">
				{value}
				{unit}
			</span>
		</div>
	);
}

export function CompareImages({
	a: filenameA,
	b: filenameB,
	search,
	onSearchChange,
	onSwap
}: {
	readonly a: string;
	readonly b: string;
	readonly search: CompareSearch;
	readonly onSearchChange: (patch: CompareSearch) => void;
	readonly onSwap: () => void;
}) {
	const a = useCompareImage(filenameA);
	const b = useCompareImage(filenameB);
	const mode = search.mode ?? 'slider';
	const vertical = search.orientation === 'vertical';
	const actual = search.size === 'actual';
	const stageRef = useRef<HTMLDivElement>(null);
	const [stage, setStage] = useState<Size | null>(null);
	const [view, setView] = useState<CompareView>('fit');
	const [position, setPosition] = useState(50);
	const [opacity, setOpacity] = useState(50);
	const [boost, setBoost] = useState(1);
	const [showB, setShowB] = useState(false);
	const sizes = [a.size, b.size].filter(size => size !== undefined);
	const box = compareBox(sizes);
	const pane = comparePane(stage ?? { width: 1, height: 1 }, mode, vertical);
	const { scale } = placeView(view, pane, box);
	const loading = [a, b].some(image => !image.size && !image.failed);
	const failed = [
		['A', a],
		['B', b]
	].filter((entry): entry is ['A' | 'B', CompareImage] => (entry[1] as CompareImage).failed);
	const zoom = (factor: number) => setView(current => zoomView(current, factor, { x: 0, y: 0 }, pane, box));

	const setMode = (next: CompareMode) => {
		setShowB(false);
		onSearchChange({ mode: next === 'slider' ? undefined : next });
	};

	// Space belongs to a focused button, so move focus to the images when blinking starts.
	useEffect(() => {
		if (mode === 'blink') stageRef.current?.focus({ preventScroll: true });
	}, [mode]);

	useEventListener('keydown', event => {
		if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (event.key === ' ') {
			if (mode !== 'blink' || target?.closest('button, a, input')) return;
			event.preventDefault();
			setShowB(true);
			return;
		}
		if (event.repeat) return;
		const next = COMPARE_MODES[Number(event.key) - 1];
		if (next) setMode(next);
		else if (event.key.toLowerCase() === 'x') onSwap();
		else if (event.key === '+' || event.key === '=') zoom(1.25);
		else if (event.key === '-') zoom(0.8);
	});
	useEventListener('keyup', event => {
		if (event.key === ' ') setShowB(false);
	});
	// The key release is lost when the window loses focus.
	useEventListener('blur', () => setShowB(false));

	return (
		<main className="flex h-dvh min-h-96 flex-col gap-2 p-2 sm:gap-3 sm:p-4">
			<h1 className="sr-only">Compare images</h1>
			<div className="flex gap-3">
				<ImageLabel side="A" image={a} />
				<Button aria-label="Swap A and B" className="size-11 p-0" onPress={onSwap}>
					<ArrowLeftRight aria-hidden size={18} />
				</Button>
				<ImageLabel side="B" image={b} />
			</div>
			<CompareStage
				a={a}
				b={b}
				mode={mode}
				vertical={vertical}
				actual={actual}
				box={box}
				view={view}
				onViewChange={setView}
				size={sizes.length ? stage : null}
				onResize={setStage}
				stageRef={stageRef}
				position={position}
				onPositionChange={setPosition}
				opacity={opacity}
				boost={boost}
				showB={showB}
			>
				{loading && (
					<output className="pointer-events-none absolute right-2 bottom-2 z-20 flex items-center gap-2 rounded-md bg-card px-3 py-2 text-xs text-highlight">
						<Loader2 aria-hidden size={14} className="animate-spin motion-reduce:animate-none" />
						Loading images…
					</output>
				)}
			</CompareStage>
			{failed.map(([side, image]) => (
				<div key={side} role="alert" className="flex flex-wrap items-center gap-3 text-sm text-highlight">
					Image {side} could not be loaded. It may have been removed, or it is not an image.
					<Button onPress={image.retry}>Try again</Button>
				</div>
			))}
			{a.size && b.size && hasDifferentAspect(a.size, b.size) && (
				<p className="text-xs text-default">
					The images have different aspect ratios. Their centres are aligned and neither is stretched.
				</p>
			)}
			<div className="flex flex-wrap items-center gap-2">
				<ButtonGroup aria-label="Comparison mode">
					{COMPARE_MODES.map((value, index) => {
						const { label, icon: Icon } = modes[value];
						return (
							<Button
								key={value}
								aria-label={label}
								aria-pressed={mode === value}
								aria-keyshortcuts={String(index + 1)}
								className="min-h-11 px-3"
								variant={mode === value ? 'filled' : 'outline'}
								onPress={() => setMode(value)}
							>
								<Icon aria-hidden size={18} />
								<span className="hidden lg:inline">{label}</span>
							</Button>
						);
					})}
				</ButtonGroup>
				<div className="flex items-center gap-1">
					<Button aria-label="Zoom out" className="size-11 p-0" onPress={() => zoom(0.8)}>
						<Minus aria-hidden size={18} />
					</Button>
					<output aria-label="Zoom" className="w-14 text-center text-sm text-highlight tabular-nums">
						{Math.round(scale * 100)}%
					</output>
					<Button aria-label="Zoom in" className="size-11 p-0" onPress={() => zoom(1.25)}>
						<Plus aria-hidden size={18} />
					</Button>
				</div>
				<Button className="min-h-11" aria-pressed={view === 'fit'} onPress={() => setView('fit')}>
					Fit
				</Button>
				<Button
					className="min-h-11"
					onPress={() => setView(current => zoomView(current, 1 / scale, { x: 0, y: 0 }, pane, box))}
				>
					100%
				</Button>
				<Button
					className="min-h-11"
					aria-pressed={actual}
					variant={actual ? 'filled' : 'outline'}
					onPress={() => onSearchChange({ size: actual ? undefined : 'actual' })}
				>
					Actual pixels
				</Button>
				{(mode === 'slider' || mode === 'side') && (
					<Button
						aria-label="Vertical layout"
						aria-pressed={vertical}
						className="size-11 p-0"
						variant={vertical ? 'filled' : 'outline'}
						onPress={() => onSearchChange({ orientation: vertical ? undefined : 'vertical' })}
					>
						<SeparatorHorizontal aria-hidden size={18} />
					</Button>
				)}
				{mode === 'overlay' && (
					<Range label="B opacity" value={opacity} min={0} max={100} unit="%" onChange={setOpacity} />
				)}
				{mode === 'difference' && (
					<Range label="Brightness" value={boost} min={1} max={20} unit="×" onChange={setBoost} />
				)}
				{mode === 'blink' && (
					<>
						<Button
							className="min-h-11"
							onPressStart={() => setShowB(true)}
							onPressEnd={() => setShowB(false)}
						>
							Hold to show B
						</Button>
						<output className="text-sm text-default">Showing {showB ? 'B' : 'A'}. Hold Space for B.</output>
					</>
				)}
			</div>
		</main>
	);
}
