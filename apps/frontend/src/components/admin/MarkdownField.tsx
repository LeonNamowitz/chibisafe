import { Button } from '@/components/ui/Button';
import { TextArea } from '@/components/ui/TextArea';
import { Suspense, lazy, useState } from 'react';

// Only managers who open a preview need the renderer here.
const Markdown = lazy(() => import('@/components/site/Markdown').then(module => ({ default: module.Markdown })));

export function MarkdownField({
	name,
	label,
	labelId,
	descriptionId,
	defaultValue,
	maxLength,
	isDisabled
}: {
	readonly name: string;
	readonly label: string;
	readonly labelId: string;
	readonly descriptionId: string;
	readonly defaultValue: string;
	readonly maxLength?: number;
	readonly isDisabled: boolean;
}) {
	const [value, setValue] = useState(defaultValue);
	const [preview, setPreview] = useState(false);
	return (
		<div className="space-y-3">
			{/* Hidden, not removed: the form must still submit the text. */}
			<div className={preview ? 'hidden' : undefined}>
				<TextArea
					aria-labelledby={labelId}
					aria-describedby={descriptionId}
					name={name}
					value={value}
					onChange={setValue}
					maxLength={maxLength}
					isDisabled={isDisabled}
				/>
			</div>
			{preview && (
				<section
					aria-label={`${label} preview`}
					className="max-h-96 overflow-y-auto rounded-lg border border-white/10 p-4"
				>
					{value.trim() ? (
						<Suspense fallback={null}>
							<Markdown content={value} />
						</Suspense>
					) : (
						<p className="text-sm text-muted-foreground">Empty. The page and its footer link are off.</p>
					)}
				</section>
			)}
			<Button aria-label={`${preview ? 'Edit' : 'Preview'} ${label}`} onPress={() => setPreview(open => !open)}>
				{preview ? 'Edit' : 'Preview'}
			</Button>
		</div>
	);
}
