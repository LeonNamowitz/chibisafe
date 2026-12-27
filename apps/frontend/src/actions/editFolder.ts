import { protectedAPIServer } from '@/lib/openAPIServer';
import { invalidateRoutes } from '@/router';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import { apiFileSortOptions } from '@/utils/folderSort';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { ValiError, flatten, literal, nonEmpty, nullable, object, parse, picklist, pipe, string } from 'valibot';

const EditFolderSchema = object({
	name: pipe(string(), nonEmpty('Please enter a folder name.')),
	description: nullable(string()),
	isNSFW: nullable(literal('on')),
	// Missing when the current order could not be loaded, so that saving keeps it.
	sortOrder: nullable(picklist(['default', ...apiFileSortOptions.map(({ id }) => id)]))
});

const runEditFolder = createServerFn({ method: 'POST' })
	.validator((data: FormData) => data)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const formData = data;
		const uuid = formData.get('_uuid')?.toString() ?? '';

		try {
			const { name, description, isNSFW, sortOrder } = parse(EditFolderSchema, {
				name: formData.get('name'),
				description: formData.get('description'),
				isNSFW: formData.get('isNSFW'),
				sortOrder: formData.get('sortOrder')
			});

			const { error: fetchError } = await protectedAPIServer.PATCH('/api/v1/folders/{uuid}', {
				params: {
					path: {
						uuid
					}
				},
				body: {
					name,
					description,
					isNSFW: isNSFW === 'on',
					sortOrder: sortOrder === null ? undefined : sortOrder === 'default' ? null : sortOrder
				}
			});

			if (fetchError) {
				return error(fetchError.message);
			}
			return ok(null);
		} catch (error_) {
			if (isFetchError(error_)) {
				return error({ root: 'Failed to connect to the server. Please try again later.' });
			}

			if (error_ instanceof ValiError) {
				return error(flatten<typeof EditFolderSchema>(error_.issues).nested);
			}

			return error(error_);
		}
	});

export async function editFolder(uuid: string, _: ActionResult<null>, formData: FormData): Promise<ActionResult<null>> {
	formData.set('_uuid', uuid);
	try {
		const result = handleSessionResult(
			await runEditFolder({ data: formData, signal: AbortSignal.timeout(35_000) })
		);
		if (result.ok) void invalidateRoutes().catch(() => undefined);
		return result;
	} catch {
		return error('Unable to confirm the request. Your input has been kept. Check the latest data before retrying.');
	}
}
