import type { CompareImage } from '@/hooks/useCompareImage';
import {
	type CompareMode,
	type CompareView,
	type Size,
	panView,
	placeView,
	sizeInBox,
	zoomView
} from '@/utils/compare';
import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	useEffect,
	useRef
} from 'react';

const PANE_GAP = 8;
type Point = { x: number; y: number };

export function comparePane(stage: Size, mode: CompareMode, vertical: boolean): Size {
	if (mode !== 'side') return stage;
	return vertical
		? { width: stage.width, height: Math.max(1, (stage.height - PANE_GAP) / 2) }
		: { width: Math.max(1, (stage.width - PANE_GAP) / 2), height: stage.height };
}

function Layer({
	image,
	side,
	view,
	pane,
	box,
	actual,
	style
}: {
	readonly image: CompareImage;
	readonly side: 'A' | 'B';
	readonly view: CompareView;
	readonly pane: Size;
	readonly box: Size;
	readonly actual: boolean;
	readonly style?: CSSProperties;
}) {
	if (!image.size) return null;
	const { scale, x, y } = placeView(view, pane, box);
	const size = sizeInBox(image.size, box, actual);
	const width = size.width * scale;
	const height = size.height * scale;
	return (
		<img
			alt={`${side}: ${image.filename}`}
			src={image.url}
			draggable={false}
			className="pointer-events-none absolute max-w-none select-none"
			style={{
				width,
				height,
				left: (pane.width - width) / 2 + x,
				top: (pane.height - height) / 2 + y,
				// Show real pixels rather than a blur once they are large enough to see.
				imageRendering: width / image.size.width >= 4 ? 'pixelated' : undefined,
				...style
			}}
		/>
	);
}

function Divider({
	position,
	vertical,
	stage,
	onChange
}: {
	readonly position: number;
	readonly vertical: boolean;
	readonly stage: RefObject<HTMLDivElement | null>;
	readonly onChange: (position: number) => void;
}) {
	const move = (event: PointerEvent) => {
		if (stage.current) onChange(dividerPosition(event, stage.current, vertical));
	};
	const onKeyDown = (event: KeyboardEvent) => {
		const step = event.shiftKey ? 10 : 1;
		const next = {
			ArrowLeft: position - step,
			ArrowUp: position - step,
			ArrowRight: position + step,
			ArrowDown: position + step,
			PageUp: position - 10,
			PageDown: position + 10,
			Home: 0,
			End: 100
		}[event.key];
		if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
		event.preventDefault();
		event.stopPropagation();
		onChange(Math.min(100, Math.max(0, next)));
	};
	return (
		<div
			role="slider"
			tabIndex={0}
			aria-label="Comparison divider"
			aria-orientation={vertical ? 'vertical' : 'horizontal'}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(position)}
			aria-valuetext={`${Math.round(position)}% A, ${100 - Math.round(position)}% B`}
			onKeyDown={onKeyDown}
			onPointerDown={event => {
				if (event.button !== 0) return;
				event.stopPropagation();
				event.currentTarget.setPointerCapture(event.pointerId);
			}}
			onPointerMove={event => {
				if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
				event.stopPropagation();
				move(event);
			}}
			className={`group absolute z-10 flex touch-none items-center justify-center outline-none ${vertical ? 'inset-x-0 h-11 -translate-y-1/2 cursor-ns-resize' : 'inset-y-0 w-11 -translate-x-1/2 cursor-ew-resize'}`}
			style={vertical ? { top: `${position}%` } : { left: `${position}%` }}
		>
			<span
				aria-hidden
				className={`absolute bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.5)] ${vertical ? 'inset-x-0 h-0.5' : 'inset-y-0 w-0.5'}`}
			/>
			<span
				aria-hidden
				className={`relative flex size-9 items-center justify-center rounded-full bg-card text-highlight shadow-floating ring-2 ring-white group-focus-visible:ring-4 group-focus-visible:ring-accent ${vertical ? 'rotate-90' : ''}`}
			>
				‹ ›
			</span>
		</div>
	);
}

function dividerPosition(event: { clientX: number; clientY: number }, stage: HTMLElement, vertical: boolean) {
	const bounds = stage.getBoundingClientRect();
	const position = vertical
		? (event.clientY - bounds.top) / bounds.height
		: (event.clientX - bounds.left) / bounds.width;
	return Math.min(100, Math.max(0, position * 100));
}

export function CompareStage({
	a,
	b,
	mode,
	vertical,
	actual,
	box,
	view,
	onViewChange,
	size,
	onResize,
	stageRef,
	position,
	onPositionChange,
	opacity,
	boost,
	showB,
	children
}: {
	readonly a: CompareImage;
	readonly b: CompareImage;
	readonly mode: CompareMode;
	readonly vertical: boolean;
	readonly actual: boolean;
	readonly box: Size;
	readonly view: CompareView;
	readonly onViewChange: (update: (view: CompareView) => CompareView) => void;
	readonly size: Size | null;
	readonly onResize: (size: Size) => void;
	readonly stageRef: RefObject<HTMLDivElement | null>;
	readonly position: number;
	readonly onPositionChange: (position: number) => void;
	readonly opacity: number;
	readonly boost: number;
	readonly showB: boolean;
	readonly children?: ReactNode;
}) {
	const pointers = useRef(new Map<number, Point>());
	const pane = comparePane(size ?? { width: 1, height: 1 }, mode, vertical);

	useEffect(() => {
		const stage = stageRef.current;
		if (!stage) return;
		const observer = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			if (width > 0 && height > 0) onResize({ width, height });
		});
		observer.observe(stage);
		return () => observer.disconnect();
	}, [stageRef, onResize]);

	/** Position relative to the centre of the pane under the pointer. */
	const fromPaneCentre = (point: Point): Point => {
		const bounds = stageRef.current?.getBoundingClientRect();
		if (!bounds) return { x: 0, y: 0 };
		let x = point.x - bounds.left;
		let y = point.y - bounds.top;
		if (mode === 'side') {
			if (vertical && y > pane.height + PANE_GAP / 2) y -= pane.height + PANE_GAP;
			if (!vertical && x > pane.width + PANE_GAP / 2) x -= pane.width + PANE_GAP;
		}
		return { x: x - pane.width / 2, y: y - pane.height / 2 };
	};

	const onWheel = (event: WheelEvent) => {
		event.preventDefault();
		const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pane.height : 1);
		// Trackpad pinches arrive as small ctrl+wheel steps.
		const factor = Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002));
		const point = fromPaneCentre({ x: event.clientX, y: event.clientY });
		onViewChange(current => zoomView(current, factor, point, pane, box));
	};
	const wheel = useRef(onWheel);
	wheel.current = onWheel;
	useEffect(() => {
		const stage = stageRef.current;
		// React registers wheel listeners as passive, which cannot stop the page from zooming.
		const listener = (event: WheelEvent) => wheel.current(event);
		stage?.addEventListener('wheel', listener, { passive: false });
		return () => stage?.removeEventListener('wheel', listener);
	}, [stageRef]);

	const placed = placeView(view, pane, box);
	const pannable = box.width * placed.scale > pane.width + 1 || box.height * placed.scale > pane.height + 1;

	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const previous = pointers.current.get(event.pointerId);
		if (!previous) return;
		const next = { x: event.clientX, y: event.clientY };
		const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
		pointers.current.set(event.pointerId, next);
		if (other) {
			const before = Math.hypot(previous.x - other.x, previous.y - other.y);
			const after = Math.hypot(next.x - other.x, next.y - other.y);
			const point = fromPaneCentre({ x: (next.x + other.x) / 2, y: (next.y + other.y) / 2 });
			onViewChange(current =>
				panView(
					before > 0 ? zoomView(current, after / before, point, pane, box) : current,
					(next.x - previous.x) / 2,
					(next.y - previous.y) / 2,
					pane,
					box
				)
			);
		} else if (mode === 'slider' && !pannable) {
			onPositionChange(dividerPosition(event, event.currentTarget, vertical));
		} else {
			onViewChange(current => panView(current, next.x - previous.x, next.y - previous.y, pane, box));
		}
	};
	const release = (event: PointerEvent) => pointers.current.delete(event.pointerId);

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
		const [x, y] =
			{ ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key] ?? [];
		if (x === undefined || y === undefined) return;
		event.preventDefault();
		onViewChange(current => panView(current, x, y, pane, box));
	};

	const layer = { view, pane, box, actual };
	return (
		<div
			ref={stageRef}
			// biome-ignore lint/a11y/useSemanticElements: A fieldset does not describe a pannable image area.
			role="group"
			aria-label="Image comparison"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: Arrow keys pan the images from here.
			tabIndex={0}
			data-mode={mode}
			onKeyDown={onKeyDown}
			onPointerDown={event => {
				if (event.button !== 0 || pointers.current.size > 1) return;
				event.currentTarget.setPointerCapture(event.pointerId);
				pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
			}}
			onPointerMove={onPointerMove}
			onPointerUp={release}
			onPointerCancel={release}
			onLostPointerCapture={release}
			className={`relative min-h-40 flex-1 touch-none overflow-hidden rounded-lg bg-black outline-none focus-visible:ring-2 focus-visible:ring-accent ${pannable ? 'cursor-grab active:cursor-grabbing' : ''}`}
		>
			{size &&
				(mode === 'side' ? (
					<>
						<div className="absolute top-0 left-0 overflow-hidden" style={pane}>
							<Layer {...layer} image={a} side="A" />
						</div>
						<div className="absolute right-0 bottom-0 overflow-hidden" style={pane}>
							<Layer {...layer} image={b} side="B" />
						</div>
						<div
							aria-hidden
							className="absolute bg-background"
							style={
								vertical
									? { left: 0, right: 0, top: pane.height, height: PANE_GAP }
									: { top: 0, bottom: 0, left: pane.width, width: PANE_GAP }
							}
						/>
					</>
				) : mode === 'slider' ? (
					<>
						<div
							className="absolute inset-0"
							style={{
								clipPath: vertical
									? `inset(0 0 ${100 - position}% 0)`
									: `inset(0 ${100 - position}% 0 0)`
							}}
						>
							<Layer {...layer} image={a} side="A" />
						</div>
						<div
							className="absolute inset-0"
							style={{ clipPath: vertical ? `inset(${position}% 0 0 0)` : `inset(0 0 0 ${position}%)` }}
						>
							<Layer {...layer} image={b} side="B" />
						</div>
						<Divider position={position} vertical={vertical} stage={stageRef} onChange={onPositionChange} />
					</>
				) : (
					<div
						className="absolute inset-0 isolate bg-black"
						style={mode === 'difference' ? { filter: `brightness(${boost})` } : undefined}
					>
						<Layer
							{...layer}
							image={a}
							side="A"
							style={mode === 'blink' && showB ? { visibility: 'hidden' } : undefined}
						/>
						<Layer
							{...layer}
							image={b}
							side="B"
							style={
								mode === 'overlay'
									? { opacity: opacity / 100 }
									: mode === 'difference'
										? { mixBlendMode: 'difference' }
										: { visibility: showB ? 'visible' : 'hidden' }
							}
						/>
					</div>
				))}
			{children}
		</div>
	);
}
