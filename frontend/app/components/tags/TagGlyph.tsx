import { Tag } from '@/app/components/icons';
import type { StorageTag } from '@/app/lib/contracts';
import { iconComponentFor } from '@/app/lib/icons/icon-component';
import { iconName } from '@/app/lib/icons/icon-value';

/** A habit's own icon; any other tag the tag icon. */
export function TagGlyph({
  tag,
  size,
  className,
}: {
  tag: Pick<StorageTag, 'kind' | 'icon'>;
  size: number;
  className?: string;
}) {
  const Icon = tag.kind === 'habit' ? iconComponentFor(iconName(tag.icon) ?? 'tag') : Tag;
  return <Icon size={size} color="var(--text-muted)" aria-hidden className={className} />;
}
