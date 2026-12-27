import type { PreviewTokens } from '@/utils/textPreview/highlight';
import { canHighlightText } from '@/utils/textPreview/readText';
import { useEffect, useState } from 'react';

/** Highlight in a worker. Returns null while loading, for plain text, and when the text is too large. */
export function useHighlightedText(text: string, language: string): PreviewTokens | null {
	const [result, setResult] = useState<{ text: string; language: string; tokens: PreviewTokens | null }>();
	useEffect(() => {
		if (language === 'text' || !canHighlightText(text)) return;
		let worker: Worker;
		try {
			worker = new Worker(new URL('../utils/textPreview/highlight.worker.ts', import.meta.url), {
				type: 'module'
			});
		} catch {
			return;
		}
		const finish = (tokens: PreviewTokens | null) => {
			setResult({ text, language, tokens });
			clearTimeout(timer);
			worker.terminate();
		};
		const timer = setTimeout(() => finish(null), 5_000);
		worker.onmessage = (event: MessageEvent<PreviewTokens | null>) => finish(event.data);
		worker.onerror = () => finish(null);
		worker.postMessage({ text, language });
		return () => {
			clearTimeout(timer);
			worker.terminate();
		};
	}, [text, language]);
	return result?.text === text && result.language === language ? result.tokens : null;
}
