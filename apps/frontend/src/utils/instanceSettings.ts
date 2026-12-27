import { apiFileSortOptions } from '@/utils/folderSort';
import type { components, paths } from '@/utils/openapiSchema';
import type { SitePage } from '@/utils/sitePages';
import { quotaBytes } from '@/utils/storageQuota';

type SettingKey = Exclude<keyof components['schemas']['Settings'], 'publishedPages'>;
type SettingDetails = {
	label: string;
	description: string;
	min?: number;
	max?: number;
	/** Fork: choices of a text setting, and the heading above the first setting of a section. */
	options?: readonly { id: string; label: string }[];
	section?: string;
	maxLength?: number;
	/** Fork: edit a long text with a preview. */
	markdown?: boolean;
};
// Fork
function sitePageDetails(page: SitePage): Pick<SettingDetails, 'description' | 'maxLength' | 'markdown'> {
	return {
		description: `Public page at /${page}, written in Markdown. HTML is shown as plain text. Leave empty to turn off the page and its footer link.`,
		maxLength: 50_000,
		markdown: true
	};
}

export const instanceSettingDetails: Record<SettingKey | 'storeThumbnails', SettingDetails> = {
	siteName: {
		label: 'Site name',
		description: 'The name shown on your homepage, in link previews, and in connected apps.'
	},
	siteUrl: {
		label: 'Site URL',
		description: 'Public address used for passkey sign-in. The server PUBLIC_ORIGIN setting takes precedence.'
	},
	useMinimalHomepage: {
		label: 'Minimal homepage',
		description: 'Keep the header and footer, with a centered uploader for visitors who can upload.'
	},
	masonryColumnCount: {
		label: 'Masonry columns',
		description: 'Maximum columns in masonry views. Narrow screens use fewer columns.',
		min: 1,
		max: 12
	},
	registrationEnabled: {
		label: 'Open registration',
		description: 'Let people create accounts without an invitation. Invitations still work when this is off.'
	},
	anonymousUploadsEnabled: {
		label: 'Uploads without sign-in',
		description: 'Let guests upload files from the homepage or through the API.'
	},
	defaultUserStorageQuota: {
		label: 'Default user quota',
		description:
			'Storage limit assigned when the default user role is first created. Existing roles do not change. Zero allows no storage.'
	},
	thumbnailGenerationEnabled: {
		label: 'Thumbnail generation',
		description: 'Create thumbnails for uploaded images and videos. Also allows manual thumbnail regeneration.'
	},
	storeThumbnails: {
		label: 'Store thumbnails in S3',
		description:
			'Applies to new and regenerated thumbnails. Existing thumbnails stay where they are until regenerated.'
	},
	secret: {
		label: 'Signing secret',
		description:
			'Reserved for backend token signing. The current API does not use this setting for sign-in or account sessions.'
	},
	uploadMaxSize: { label: 'Maximum upload size', description: 'Largest allowed size for each uploaded file.' },
	uploadDisallowedFileExtensions: {
		label: 'Blocked file extensions',
		description:
			'Reject uploads with these extensions. Separate extensions with commas, without leading dots. For archive.tar.gz, use gz. Leave empty to allow all extensions.'
	},
	uploadDisallowNoFileExtension: {
		label: 'Block files without an extension',
		description: 'Reject uploads whose filenames have no extension, such as README.'
	},
	zippingEnabled: {
		label: 'ZIP downloads',
		description:
			'Allow downloading folders as ZIP archives. Turning this off also disables ZIP downloads from public shares.'
	},
	publicZipDownloadsEnabled: {
		label: 'Public ZIP downloads',
		description:
			'Allow ZIP downloads from shared folders without signing in. ZIP downloads and the share’s own ZIP option must also be enabled.'
	},
	fileIdentifierLength: {
		label: 'File identifier length',
		description:
			'Random characters in new file URLs (default 26). Shorter URLs are easier to guess. Existing URLs stay the same.',
		min: 6,
		max: 64
	},
	folderIdentifierLength: {
		label: 'Folder share identifier length',
		description:
			'Random characters in new folder share links (default 26). Shorter links are easier to guess. Existing links stay the same.',
		min: 6,
		max: 64
	},
	postProcessingConcurrency: {
		label: 'Post-processing concurrency',
		description: 'Number of files processed at once after a bulk upload. Higher values use more CPU and memory.',
		min: 1,
		max: 64
	},
	// Fork settings: start
	defaultFolderSort: {
		section: 'Fork',
		label: 'Default folder sort order',
		description: 'Order of the files in folders and share links that have no sort order of their own.',
		options: apiFileSortOptions
	},
	addDuplicatesToFolder: {
		label: 'Add duplicates to the folder',
		description:
			'When someone uploads a file they already have, add the existing file to the chosen folder and tag. When off, the folder stays unchanged.'
	},
	includeOriginalFilename: {
		label: 'Original name in file links',
		description:
			'Start new file URLs with the original name, such as holiday_photo-<identifier>.png. Everyone with a link sees that name; otherwise visitors never do. Existing files keep their URLs.'
	},
	rateLimitMax: {
		label: 'Rate limit: requests',
		description:
			'Requests each visitor may make per time window (default 1000), including images and thumbnails. Applies at once. Visitors are told apart by IP address: with a wrong FRONTEND_TRUST_PROXY_HOPS, everyone shares one limit.',
		min: 100,
		max: 1_000_000
	},
	rateLimitWindowSeconds: {
		label: 'Rate limit: time window',
		description:
			'Length of the time window in seconds (default 60). Sign-in and uploads from a URL keep their own stricter limits.',
		min: 1,
		max: 600
	},
	siteDescription: {
		label: 'Site description',
		description:
			'Shown in link previews and search results. Shared folders use their own description first. Leave empty for the standard text.',
		maxLength: 500
	},
	siteKeywords: {
		label: 'Site keywords',
		description: 'Comma-separated words for search engines. Leave empty for none.',
		maxLength: 500
	},
	privacyPolicyPageContent: { label: 'Privacy policy', ...sitePageDetails('privacy-policy') },
	termsOfServicePageContent: { label: 'Terms of service', ...sitePageDetails('terms-of-service') },
	rulesPageContent: { label: 'Rules', ...sitePageDetails('rules') },
	faqPageContent: { label: 'FAQ', ...sitePageDetails('faq') }
	// Fork settings: end
};

type SettingsPatch = paths['/api/v1/settings']['patch']['requestBody']['content']['application/json'];
function forkSettingsPayload(form: FormData): SettingsPatch {
	const sort = apiFileSortOptions.find(({ id }) => id === form.get('defaultFolderSort'));
	const text = (name: string) =>
		form.has(name) ? { value: String(form.get(name)).replaceAll('\r\n', '\n') } : undefined;
	const number = (name: string) => {
		const field = text(name);
		if (!field) return undefined;
		const value = Number(field.value);
		if (!field.value.trim() || !Number.isSafeInteger(value)) throw new Error(`${name} must be a whole number.`);
		return { value };
	};
	return {
		...(sort ? { defaultFolderSort: { value: sort.id } } : {}),
		addDuplicatesToFolder: { value: form.has('addDuplicatesToFolder') },
		includeOriginalFilename: { value: form.has('includeOriginalFilename') },
		rateLimitMax: number('rateLimitMax'),
		rateLimitWindowSeconds: number('rateLimitWindowSeconds'),
		siteDescription: text('siteDescription'),
		siteKeywords: text('siteKeywords'),
		privacyPolicyPageContent: text('privacyPolicyPageContent'),
		termsOfServicePageContent: text('termsOfServicePageContent'),
		rulesPageContent: text('rulesPageContent'),
		faqPageContent: text('faqPageContent')
	};
}

export function settingsPayload(form: FormData): SettingsPatch {
	const text = (name: string) => String(form.get(name) ?? '');
	const number = (name: string) => {
		const raw = text(name);
		const value = Number(raw);
		if (!raw.trim() || !Number.isSafeInteger(value)) throw new Error(`${name} must be a whole number.`);
		return { value };
	};
	const boolean = (name: string) => ({ value: form.has(name) });
	const size = (name: string, allowUnlimited: boolean) => {
		if (allowUnlimited && form.has(`${name}Unlimited`)) return { value: -1 };
		const unit = text(`${name}Unit`);
		if (unit !== 'MB' && unit !== 'GB' && unit !== 'TB') throw new Error('Choose a valid storage unit.');
		const value = quotaBytes(text(`${name}Amount`), unit, false);
		if (!allowUnlimited && value <= 0) throw new Error('Maximum upload size must be greater than zero.');
		return { value };
	};
	return {
		siteName: { value: text('siteName') },
		siteUrl: { value: text('siteUrl') },
		useMinimalHomepage: boolean('useMinimalHomepage'),
		...(form.has('masonryColumnCount') ? { masonryColumnCount: number('masonryColumnCount') } : {}),
		secret: { value: text('secret') },
		registrationEnabled: boolean('registrationEnabled'),
		anonymousUploadsEnabled: boolean('anonymousUploadsEnabled'),
		thumbnailGenerationEnabled: boolean('thumbnailGenerationEnabled'),
		uploadDisallowNoFileExtension: boolean('uploadDisallowNoFileExtension'),
		zippingEnabled: boolean('zippingEnabled'),
		publicZipDownloadsEnabled: boolean('publicZipDownloadsEnabled'),
		defaultUserStorageQuota: size('defaultUserStorageQuota', true),
		uploadMaxSize: size('uploadMaxSize', false),
		fileIdentifierLength: number('fileIdentifierLength'),
		folderIdentifierLength: number('folderIdentifierLength'),
		postProcessingConcurrency: number('postProcessingConcurrency'),
		...forkSettingsPayload(form),
		uploadDisallowedFileExtensions: {
			value: text('uploadDisallowedFileExtensions')
				.split(',')
				.map(value => value.trim())
				.filter(Boolean)
		}
	};
}
