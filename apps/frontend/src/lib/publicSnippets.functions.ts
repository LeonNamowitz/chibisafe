import { loadPublicSnippet } from '@/lib/publicSnippets.server';
import { createServerFn } from '@tanstack/react-start';
import * as v from 'valibot';

export const getPublicSnippet = createServerFn()
	.validator(v.pipe(v.string(), v.maxLength(128), v.regex(/^[A-Za-z0-9_-]+$/)))
	.handler(({ data: identifier }) => loadPublicSnippet(identifier));
