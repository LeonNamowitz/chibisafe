import { type PointerEvent, useEffect, useRef, useState } from 'react';

const IDLE_MS = 2_500;
const CLICK_DISTANCE = 5;

/**
 * Whether the controls over the images are visible. `idle` ends when the mouse moves. `hidden` was chosen with a
 * button, a key or a tap, and stays until the visitor asks for the controls again.
 */
export function useCompareControls() {
	const [state, setState] = useState<'shown' | 'idle' | 'hidden'>('shown');
	const ref = useRef<HTMLDivElement>(null);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const press = useRef<{ x: number; y: number; hidden: boolean } | null>(null);

	const rest = () => {
		clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			// Touch screens have no pointer to bring the controls back, so a tap hides them instead.
			if (!window.matchMedia('(hover: hover)').matches || ref.current?.querySelector(':hover')) return;
			setState(current => (current === 'shown' ? 'idle' : current));
		}, IDLE_MS);
	};
	const start = useRef(rest);
	useEffect(() => {
		start.current();
		return () => clearTimeout(timer.current);
	}, []);

	const toggle = () => {
		setState(current => (current === 'hidden' ? 'shown' : 'hidden'));
		rest();
	};
	const onImage = (event: PointerEvent) => !ref.current?.contains(event.target as Node);

	return {
		ref,
		state,
		toggle,
		surface: {
			onPointerDownCapture: (event: PointerEvent) => {
				press.current =
					event.isPrimary && onImage(event)
						? { x: event.clientX, y: event.clientY, hidden: state === 'hidden' }
						: null;
			},
			onPointerMoveCapture: (event: PointerEvent) => {
				const from = press.current;
				if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > CLICK_DISTANCE)
					press.current = null;
				if (event.pointerType !== 'mouse') return;
				const dragging = event.buttons !== 0 && onImage(event);
				setState(current => (current === 'hidden' ? current : dragging ? 'idle' : 'shown'));
				rest();
			},
			onPointerUpCapture: (event: PointerEvent) => {
				const from = press.current;
				press.current = null;
				if (from && (event.pointerType !== 'mouse' || from.hidden)) toggle();
			}
		}
	};
}
