import { publicMediaTarget } from '@/utils/publicMedia';

export const COMPARE_MODES = ['slider', 'side', 'overlay', 'difference', 'blink'] as const;
export type CompareMode = (typeof COMPARE_MODES)[number];
export type CompareSearch = { mode?: CompareMode; orientation?: 'horizontal' | 'vertical'; size?: 'actual' };

export type Size = { readonly width: number; readonly height: number };
/** Pixels per image pixel, and the offset of the image centre from the pane centre. `fit` follows the pane size. */
export type CompareView = 'fit' | { readonly scale: number; readonly x: number; readonly y: number };
type Placement = Exclude<CompareView, 'fit'>;

const MAX_SCALE = 32;
export const PANE_GAP = 2;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Only stored filenames, never a path or URL. */
export function isCompareFilename(name: string): boolean {
	return !name.includes('/') && publicMediaTarget(`/${name}`) !== undefined;
}

export function compareHref(a: string, b: string): string {
	return `/compare/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;
}

export function parseCompareSearch(search: Record<string, unknown>): CompareSearch {
	const mode = COMPARE_MODES.find(value => value === search.mode);
	return {
		mode: mode === 'slider' ? undefined : mode,
		orientation:
			search.orientation === 'vertical' || search.orientation === 'horizontal' ? search.orientation : undefined,
		size: search.size === 'actual' ? 'actual' : undefined
	};
}

export function comparePane(stage: Size, mode: CompareMode, vertical: boolean): Size {
	if (mode !== 'side') return stage;
	return vertical
		? { width: stage.width, height: Math.max(1, (stage.height - PANE_GAP) / 2) }
		: { width: Math.max(1, (stage.width - PANE_GAP) / 2), height: stage.height };
}

/** Without a chosen layout, side by side uses the one that shows the images larger. */
export function isVerticalLayout({ mode, orientation }: CompareSearch, stage: Size | null, box: Size): boolean {
	if (orientation) return orientation === 'vertical';
	if (mode !== 'side' || !stage) return false;
	return fitScale(comparePane(stage, mode, true), box) > fitScale(comparePane(stage, mode, false), box);
}

/** The box holds both images at their native size, so neither is shrunk before zooming. */
export function compareBox(images: readonly Size[]): Size {
	return {
		width: Math.max(1, ...images.map(image => image.width)),
		height: Math.max(1, ...images.map(image => image.height))
	};
}

/** Scale an image into the box without stretching it. */
export function sizeInBox(image: Size, box: Size, actual: boolean): Size {
	const scale = actual ? 1 : Math.min(box.width / image.width, box.height / image.height);
	return { width: image.width * scale, height: image.height * scale };
}

export function hasDifferentAspect(a: Size, b: Size): boolean {
	// Resized copies round to whole pixels, so allow one pixel of drift on the smaller image.
	const [small, large] = a.width * a.height <= b.width * b.height ? [a, b] : [b, a];
	const expected = (small.width * large.height) / large.width;
	return Math.abs(expected - small.height) > 1 && Math.abs(expected / small.height - 1) > 0.002;
}

export function fitScale(pane: Size, box: Size): number {
	return Math.min(pane.width / box.width, pane.height / box.height, MAX_SCALE);
}

/** Resolve the view for a pane. The images can be dragged freely until their edge reaches the centre of the pane. */
export function placeView(view: CompareView, pane: Size, box: Size): Placement {
	if (view === 'fit') return { scale: fitScale(pane, box), x: 0, y: 0 };
	const limitX = (box.width * view.scale) / 2;
	const limitY = (box.height * view.scale) / 2;
	return { scale: view.scale, x: clamp(view.x, -limitX, limitX), y: clamp(view.y, -limitY, limitY) };
}

/** Zoom while keeping the image point under `point` in place. The point is relative to the pane centre. */
export function zoomView(
	view: CompareView,
	factor: number,
	point: { readonly x: number; readonly y: number },
	pane: Size,
	box: Size
): CompareView {
	const current = placeView(view, pane, box);
	const fit = fitScale(pane, box);
	const scale = clamp(current.scale * factor, Math.min(fit, 1), MAX_SCALE);
	if (factor < 1 && fit <= 1 && scale <= fit) return 'fit';
	const ratio = scale / current.scale;
	return placeView(
		{ scale, x: point.x - (point.x - current.x) * ratio, y: point.y - (point.y - current.y) * ratio },
		pane,
		box
	);
}

export function panView(view: CompareView, x: number, y: number, pane: Size, box: Size): CompareView {
	const current = placeView(view, pane, box);
	const next = placeView({ scale: current.scale, x: current.x + x, y: current.y + y }, pane, box);
	return view === 'fit' && next.x === 0 && next.y === 0 ? 'fit' : next;
}
