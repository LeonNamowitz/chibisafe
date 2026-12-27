import { Switch } from '@/components/ui/Switch';
import type { components } from '@/utils/openapiSchema';

type Share = components['schemas']['FolderShare'];

/** An off link keeps its expiry, so both can apply at once. */
export function shareLinkStatus({ enabled, expiresAt }: Pick<Share, 'enabled' | 'expiresAt'>, now = Date.now()) {
	const expiry = expiresAt
		? `${Date.parse(expiresAt) <= now ? 'Expired' : 'Expires'} ${new Date(expiresAt).toLocaleString()}`
		: 'Never expires';
	return enabled ? expiry : `Off · ${expiry}`;
}

export function ShareLinkStatus({
	share,
	isDisabled,
	onToggle
}: {
	readonly share: Share;
	readonly isDisabled: boolean;
	readonly onToggle: (enabled: boolean) => void;
}) {
	return (
		<div className="flex w-full items-center justify-between gap-3">
			<span className="text-xs text-default tabular-nums">
				{shareLinkStatus(share)} · {share.views} {share.views === 1 ? 'view' : 'views'}
			</span>
			<Switch
				size="sm"
				className="shrink-0"
				aria-label={`Link ${share.identifier}`}
				isSelected={share.enabled}
				isDisabled={isDisabled}
				onChange={onToggle}
			>
				{share.enabled ? 'On' : 'Off'}
			</Switch>
		</div>
	);
}
