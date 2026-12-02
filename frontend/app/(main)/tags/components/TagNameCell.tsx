import Link from 'next/link';
import { Lock, Tag } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';

/**
 * A tag's name on the Tags list, with its icon, linking to the tag's page; a
 * lock after the name of a tag only the viewer sees.
 */
export function TagNameCell({
  id,
  name,
  isPrivate = false,
}: {
  id: string;
  name: string;
  isPrivate?: boolean;
}): React.JSX.Element {
  const t = useIntlayer('tagsPage');
  return (
    <span className="seneca-tags__name">
      <Tag size={16} color="var(--text-muted)" aria-hidden style={{ flexShrink: 0 }} />
      <Link href={`/tags/${id}`} className="seneca-tags__name-text">
        {name}
      </Link>
      {isPrivate ? (
        <Lock
          size={14}
          color="var(--text-muted)"
          aria-label={t.privateBadge.value}
          style={{ flexShrink: 0 }}
        />
      ) : null}
    </span>
  );
}
