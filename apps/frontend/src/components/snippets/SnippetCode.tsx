import { useHighlightedText } from '@/hooks/useHighlightedText';
import { lineRangeHash, parseLineRange, snippetGrammar, snippetLines } from '@/utils/snippets';
import { MAX_PREVIEW_LINES } from '@/utils/textPreview/readText';
import { useHydrated, useLocation, useNavigate } from '@tanstack/react-router';
import { type MouseEvent, useEffect, useMemo, useRef } from 'react';

export function SnippetCode({
	content,
	language,
	wrap
}: {
	readonly content: string;
	readonly language: string;
	readonly wrap: boolean;
}) {
	const lines = useMemo(() => snippetLines(content), [content]);
	const highlighted = useHighlightedText(content, snippetGrammar(language));
	const tokens = highlighted?.length === lines.length ? highlighted : null;
	const code = useRef<HTMLElement>(null);
	const clicked = useRef(false);
	const navigate = useNavigate();
	// The server never sees the hash, so apply it after hydration.
	const hydrated = useHydrated();
	const hash = useLocation({ select: location => location.hash });
	const range = hydrated ? parseLineRange(hash, lines.length) : null;
	const start = range?.start;

	useEffect(() => {
		// Clicking a line number must not move the page under the pointer.
		if (start !== undefined && !clicked.current)
			code.current?.querySelector(`[data-line="${start}"]`)?.scrollIntoView({ block: 'center' });
		clicked.current = false;
	}, [start]);

	const wrapping = wrap ? 'w-full whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre';
	const frame = `m-0 w-fit min-w-full py-3 font-mono text-sm leading-6 text-highlight [&_*]:[font-family:inherit] ${wrapping}`;
	// One element per line would freeze the page.
	if (lines.length > MAX_PREVIEW_LINES)
		return (
			<>
				<p className="border-b border-border px-4 py-3 text-xs text-default">
					This snippet has too many lines for line numbers.
				</p>
				<pre className={`${frame} px-4`}>{content}</pre>
			</>
		);

	const select = (event: MouseEvent, line: number) => {
		event.preventDefault();
		const next =
			event.shiftKey && range
				? { start: Math.min(range.start, line), end: Math.max(range.start, line) }
				: { start: line, end: line };
		clicked.current = next.start !== start;
		void navigate({
			to: '.',
			search: previous => previous,
			hash: lineRangeHash(next),
			replace: true,
			resetScroll: false,
			hashScrollIntoView: false
		});
	};
	return (
		<pre className={frame}>
			<code ref={code}>
				{lines.map((line, index) => {
					const number = index + 1;
					const active = range !== null && number >= range.start && number <= range.end;
					return (
						<span
							key={number}
							data-line={number}
							data-highlighted={active || undefined}
							className="flex pr-4 data-highlighted:bg-accent/15 data-highlighted:shadow-[inset_3px_0_0_var(--color-accent)]"
						>
							{/* biome-ignore lint/a11y/useAnchorContent: The label names the link. Real text would be copied with the code. */}
							<a
								tabIndex={-1}
								href={`#L${number}`}
								aria-label={`Line ${number}`}
								data-line-number={number}
								onClick={event => select(event, number)}
								className="mr-4 w-14 shrink-0 select-none pl-2 text-right text-default tabular-nums before:content-[attr(data-line-number)] hover:text-highlight"
							/>
							<span className="min-w-0 flex-1">
								{tokens?.[index].map(token => (
									<span key={token.offset} style={{ color: token.color }}>
										{token.content}
									</span>
								)) ?? line}
								{'\n'}
							</span>
						</span>
					);
				})}
			</code>
		</pre>
	);
}
