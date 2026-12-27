import { availableParallelism } from 'node:os';
import { fileSortSchema, type FileSort } from '@/schemas/query.ts';
import { strictObject, z } from '@/schemas/zod.ts';
import { MIN_IDENTIFIER_LENGTH } from '@/util/generateIdentifier.ts';
import { publishedSitePages, SITE_PAGES, type SitePage } from '@/util/sitePages.ts';

const stringSettingSchema = strictObject({
	type: z.literal('string'),
	value: z.string(),
	public: z.boolean(),
});

const arraySettingSchema = strictObject({
	type: z.literal('array'),
	value: z.array(z.string()),
	public: z.boolean(),
});

const booleanSettingSchema = strictObject({
	type: z.literal('boolean'),
	value: z.boolean(),
	public: z.boolean(),
});

const numberSettingSchema = strictObject({
	type: z.literal('number'),
	value: z.number(),
	public: z.boolean(),
});

const stringSettingPatchSchema = strictObject({
	value: z.string(),
});

const arraySettingPatchSchema = strictObject({
	value: z.array(z.string()),
});

const booleanSettingPatchSchema = strictObject({
	value: z.boolean(),
});

const numberSettingPatchSchema = (value: z.ZodNumber) => strictObject({ value });
const positiveIntegerSettingPatchSchema = numberSettingPatchSchema(z.number().int().positive());
const identifierLengthSettingPatchSchema = numberSettingPatchSchema(
	z.number().int().min(MIN_IDENTIFIER_LENGTH).max(64),
);

// Fork settings: start
const FORK_DEFAULT_SETTINGS = {
	defaultFolderSort: { type: 'string', value: 'newest' as FileSort, public: false },
	addDuplicatesToFolder: { type: 'boolean', value: true as boolean, public: false },
	includeOriginalFilename: { type: 'boolean', value: false as boolean, public: false },
	// The defaults of @fastify/rate-limit, which upstream uses.
	rateLimitMax: { type: 'number', value: 1_000 as number, public: false },
	rateLimitWindowSeconds: { type: 'number', value: 60 as number, public: false },
	siteDescription: { type: 'string', value: '' as string, public: true },
	siteKeywords: { type: 'string', value: '' as string, public: true },
	privacyPolicyPageContent: { type: 'string', value: '' as string, public: false },
	termsOfServicePageContent: { type: 'string', value: '' as string, public: false },
	rulesPageContent: { type: 'string', value: '' as string, public: false },
	faqPageContent: { type: 'string', value: '' as string, public: false },
	// Derived from the four texts. Never stored, and not accepted by PATCH.
	publishedPages: { type: 'array', value: [] as SitePage[], public: true },
} as const;

// Even the strictest combination leaves enough requests to open this page and undo it.
const rateLimitMaxSchema = z.number().int().min(100).max(1_000_000);
const rateLimitWindowSchema = z.number().int().min(1).max(600);
const metadataTextSchema = z.string().trim().max(500);
const pageContentSchema = z.string().max(50_000);

const forkSettingsShape = {
	defaultFolderSort: stringSettingSchema.extend({ value: fileSortSchema }),
	addDuplicatesToFolder: booleanSettingSchema,
	includeOriginalFilename: booleanSettingSchema,
	rateLimitMax: numberSettingSchema.extend({ value: rateLimitMaxSchema }),
	rateLimitWindowSeconds: numberSettingSchema.extend({ value: rateLimitWindowSchema }),
	siteDescription: stringSettingSchema,
	siteKeywords: stringSettingSchema,
	privacyPolicyPageContent: stringSettingSchema,
	termsOfServicePageContent: stringSettingSchema,
	rulesPageContent: stringSettingSchema,
	faqPageContent: stringSettingSchema,
	publishedPages: arraySettingSchema.extend({ value: z.array(z.enum(SITE_PAGES)) }),
};

const forkSettingsPatchShape = {
	defaultFolderSort: strictObject({ value: fileSortSchema }).optional(),
	addDuplicatesToFolder: booleanSettingPatchSchema.optional(),
	includeOriginalFilename: booleanSettingPatchSchema.optional(),
	rateLimitMax: numberSettingPatchSchema(rateLimitMaxSchema).optional(),
	rateLimitWindowSeconds: numberSettingPatchSchema(rateLimitWindowSchema).optional(),
	siteDescription: strictObject({ value: metadataTextSchema }).optional(),
	siteKeywords: strictObject({ value: metadataTextSchema }).optional(),
	privacyPolicyPageContent: strictObject({ value: pageContentSchema }).optional(),
	termsOfServicePageContent: strictObject({ value: pageContentSchema }).optional(),
	rulesPageContent: strictObject({ value: pageContentSchema }).optional(),
	faqPageContent: strictObject({ value: pageContentSchema }).optional(),
};

const forkPublicSettings = { siteDescription: true, siteKeywords: true, publishedPages: true } as const;
// Fork settings: end

const masonryColumnCountSchema = z.number().int().min(1).max(12);

export const DEFAULT_SETTINGS = {
	siteName: { type: 'string', value: 'change me', public: true },
	siteUrl: { type: 'string', value: 'http://localhost:3001', public: true },
	useMinimalHomepage: { type: 'boolean', value: false, public: true },
	masonryColumnCount: { type: 'number', value: 4, public: true },
	registrationEnabled: { type: 'boolean', value: false, public: true },
	anonymousUploadsEnabled: { type: 'boolean', value: false, public: true },
	defaultUserStorageQuota: { type: 'number', value: 1 * 1_024 * 1_024 * 1_024, public: false },
	thumbnailGenerationEnabled: { type: 'boolean', value: true, public: false },
	secret: { type: 'string', value: '', public: false },
	uploadMaxSize: { type: 'number', value: 1 * 1_024 * 1_024 * 1_024, public: true },
	uploadDisallowedFileExtensions: { type: 'array', value: [], public: true },
	uploadDisallowNoFileExtension: { type: 'boolean', value: true, public: true },
	zippingEnabled: { type: 'boolean', value: true, public: true },
	publicZipDownloadsEnabled: { type: 'boolean', value: false, public: true },
	fileIdentifierLength: { type: 'number', value: 26, public: false },
	folderIdentifierLength: { type: 'number', value: 26, public: false },
	postProcessingConcurrency: {
		type: 'number',
		value: Math.max(1, Math.floor(availableParallelism() / 2)),
		public: false,
	},
	...FORK_DEFAULT_SETTINGS,
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS;
export type SettingsRecord = typeof DEFAULT_SETTINGS;
export type MutableSettingsRecord = {
	[Key in SettingKey]: {
		type: SettingsRecord[Key]['type'];
		value: SettingsRecord[Key]['value'];
		public: SettingsRecord[Key]['public'];
	};
};

export const allSettingsSchema = strictObject({
	siteName: stringSettingSchema,
	siteUrl: stringSettingSchema,
	useMinimalHomepage: booleanSettingSchema,
	masonryColumnCount: numberSettingSchema.extend({ value: masonryColumnCountSchema }),
	registrationEnabled: booleanSettingSchema,
	anonymousUploadsEnabled: booleanSettingSchema,
	defaultUserStorageQuota: numberSettingSchema,
	thumbnailGenerationEnabled: booleanSettingSchema,
	secret: stringSettingSchema,
	uploadMaxSize: numberSettingSchema,
	uploadDisallowedFileExtensions: arraySettingSchema,
	uploadDisallowNoFileExtension: booleanSettingSchema,
	zippingEnabled: booleanSettingSchema,
	publicZipDownloadsEnabled: booleanSettingSchema,
	fileIdentifierLength: numberSettingSchema,
	folderIdentifierLength: numberSettingSchema,
	postProcessingConcurrency: numberSettingSchema,
	...forkSettingsShape,
}).meta({
	id: 'Settings',
	description: 'Settings object',
});

export const settingsPatchBodySchema = strictObject({
	siteName: stringSettingPatchSchema.optional(),
	siteUrl: stringSettingPatchSchema.optional(),
	useMinimalHomepage: booleanSettingPatchSchema.optional(),
	masonryColumnCount: numberSettingPatchSchema(masonryColumnCountSchema).optional(),
	registrationEnabled: booleanSettingPatchSchema.optional(),
	anonymousUploadsEnabled: booleanSettingPatchSchema.optional(),
	defaultUserStorageQuota: numberSettingPatchSchema(z.number().int().min(-1)).optional(),
	thumbnailGenerationEnabled: booleanSettingPatchSchema.optional(),
	secret: stringSettingPatchSchema.optional(),
	uploadMaxSize: positiveIntegerSettingPatchSchema.optional(),
	uploadDisallowedFileExtensions: arraySettingPatchSchema.optional(),
	uploadDisallowNoFileExtension: booleanSettingPatchSchema.optional(),
	zippingEnabled: booleanSettingPatchSchema.optional(),
	publicZipDownloadsEnabled: booleanSettingPatchSchema.optional(),
	fileIdentifierLength: identifierLengthSettingPatchSchema.optional(),
	folderIdentifierLength: identifierLengthSettingPatchSchema.optional(),
	postProcessingConcurrency: numberSettingPatchSchema(z.number().int().min(1).max(64)).optional(),
	...forkSettingsPatchShape,
}).meta({
	description: 'Body for patching settings',
});

export const publicSettingsSchema = allSettingsSchema
	.pick({
		siteName: true,
		siteUrl: true,
		useMinimalHomepage: true,
		masonryColumnCount: true,
		registrationEnabled: true,
		anonymousUploadsEnabled: true,
		uploadMaxSize: true,
		uploadDisallowedFileExtensions: true,
		uploadDisallowNoFileExtension: true,
		zippingEnabled: true,
		publicZipDownloadsEnabled: true,
		...forkPublicSettings,
	})
	.meta({
		id: 'PublicSettings',
		description: 'Public settings object',
	});

export const settingsGetResponseSchema = z.union([allSettingsSchema, publicSettingsSchema]).meta({
	description: 'Response for getting settings',
});

export const cloneDefaultSettings = (): MutableSettingsRecord =>
	structuredClone(DEFAULT_SETTINGS) as MutableSettingsRecord;

export const applySettingsDefaults = (
	values: Partial<Record<SettingKey, unknown>>,
): z.infer<typeof allSettingsSchema> => {
	const mergedSettings = cloneDefaultSettings() as Record<
		SettingKey,
		{ type: string; value: unknown; public: boolean }
	>;

	for (const [key, value] of Object.entries(values)) {
		if (!(key in mergedSettings) || !value || typeof value !== 'object') {
			continue;
		}

		const settingKey = key as SettingKey;
		mergedSettings[settingKey] = {
			...mergedSettings[settingKey],
			...(value as Partial<{ type: string; value: unknown; public: boolean }>),
		};
	}

	for (const key of ['folderIdentifierLength', 'fileIdentifierLength'] as const) {
		if (typeof mergedSettings[key].value === 'number')
			mergedSettings[key].value = Math.max(MIN_IDENTIFIER_LENGTH, mergedSettings[key].value);
	}
	mergedSettings.publishedPages.value = publishedSitePages(mergedSettings);
	return allSettingsSchema.parse(mergedSettings);
};
