import { FieldError, FieldGroup, Label } from '@/components/ui/Field';
import { useHighlightedText } from '@/hooks/useHighlightedText';
import { reuseTokens, snippetGrammar } from '@/utils/snippets';
import type { PreviewTokens } from '@/utils/textPreview/highlight';
import { memo, useMemo, useRef } from 'react';
import { TextArea, TextField } from 'react-aria-components';
import { useDebounceValue } from 'usehooks-ts';

// The coloured copy lies exactly behind the text, so both need the same metrics.
const metrics = 'm-0 px-3 py-2.5 font-mono text-base leading-6 [tab-size:4] sm:text-sm sm:leading-6';

type Line = string | PreviewTokens[number];

// Typing changes one line, so the others must not render again.
const CodeLine = memo(function CodeLine({ line }: { readonly line: Line }) {
	return (
		<>
			{typeof line === 'string'
				? line
				: line.map(token => (
						<span key={token.offset} style={{ color: token.color }}>
							{token.content}
						</span>
					))}
			{'\n'}
		</>
	);
});

/** A plain text area with a coloured copy behind it. The browser keeps handling input, undo and selection. */
export function CodeField({
	label,
	language,
	value,
	onChange,
	errorMessage
}: {
	readonly label: string;
	readonly language: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly errorMessage?: string;
}) {
	const grammar = snippetGrammar(language);
	const [settled] = useDebounceValue(value, 150);
	const highlighted = useHighlightedText(settled, grammar);
	const last = useRef<{ grammar: string; tokens: PreviewTokens } | null>(null);
	if (highlighted) last.current = { grammar, tokens: highlighted };
	const previous = last.current?.grammar === grammar ? last.current.tokens : null;
	const lines = useMemo(() => previous && reuseTokens(value, previous), [value, previous]);
	const copy = useRef<HTMLPreElement>(null);
	return (
		<TextField
			value={value}
			onChange={onChange}
			isInvalid={Boolean(errorMessage)}
			className="group flex w-full flex-col gap-2"
		>
			<Label>{label}</Label>
			<FieldGroup isInvalid={Boolean(errorMessage)}>
				<div className="relative w-full min-w-0 overflow-hidden rounded-[inherit]">
					<pre
						ref={copy}
						aria-hidden
						className={`${metrics} pointer-events-none absolute top-0 left-0 w-max whitespace-pre text-highlight [&_*]:[font-family:inherit]`}
					>
						{lines?.map((line, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: Lines have no other identity.
							<CodeLine key={index} line={line} />
						))}
					</pre>
					<TextArea
						wrap={grammar === 'text' ? 'soft' : 'off'}
						spellCheck={false}
						autoCapitalize="none"
						autoCorrect="off"
						onScroll={event => {
							const { scrollLeft, scrollTop } = event.currentTarget;
							if (copy.current)
								copy.current.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
						}}
						className={`${metrics} relative block min-h-[min(24rem,40dvh)] w-full resize-y overflow-auto border-0 bg-transparent caret-white outline-hidden focus:ring-0 ${grammar === 'text' ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'} ${lines ? 'text-transparent selection:bg-accent/40 selection:text-transparent' : 'text-highlight'}`}
					/>
				</div>
			</FieldGroup>
			<FieldError>{errorMessage}</FieldError>
		</TextField>
	);
}
