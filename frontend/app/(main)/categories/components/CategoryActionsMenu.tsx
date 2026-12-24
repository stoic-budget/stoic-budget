import { Eye, EyeOff, GitMerge, MoreHorizontal, Pencil, Trash2 } from '@/app/components/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/app/components/ui/dropdown-menu';
import { useIntlayer, useLocale } from '@/app/i18n';
import {
  type Category,
  type CategoryLabels,
  type CategoryRowActions,
  subcategoryRefusal,
} from '../category-labels';

/** Off but readable: MUI fades a disabled item to 38 %, too faint for the reason it carries. */
const BLOCKED_ITEM = {
  opacity: 1,
  whiteSpace: 'normal',
  maxWidth: 300,
  alignItems: 'flex-start',
} as const;

/** A category row's menu: edit, enable or disable, and delete for the workspace's own. */
export function CategoryActionsMenu({
  category,
  labels,
  actions,
  tourAnchor,
}: {
  category: Category;
  labels: CategoryLabels;
  actions: CategoryRowActions;
  tourAnchor: boolean;
}) {
  const merge = useIntlayer('categoryMerge');
  const { locale } = useLocale();
  const enabled = category.isEnabled !== false;
  // MUI Menu walks its children for focus; a Fragment would hide them, so the items are an array.
  const items = [
    <DropdownMenuItem key="edit" onSelect={() => actions.onEdit(category)}>
      <Pencil size={14} aria-hidden />
      {labels.edit}
    </DropdownMenuItem>,
    <DropdownMenuItem key="toggle" onSelect={() => actions.onToggle(category)}>
      {enabled ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
      {enabled ? labels.disable : labels.enable}
    </DropdownMenuItem>,
  ];
  if (!category.isSystem) {
    // A category with subcategories is not merged away (no group merging): the item stays,
    // off, with the reason under it, so a phone reads it too (#1727).
    const blocked = subcategoryRefusal(category, locale);
    items.push(
      blocked ? (
        <DropdownMenuItem key="merge" disabled style={BLOCKED_ITEM}>
          <GitMerge size={14} aria-hidden />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ color: 'var(--text-muted)' }}>{merge.menu}</span>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{blocked}</span>
          </span>
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem key="merge" onSelect={() => actions.onMerge(category)}>
          <GitMerge size={14} aria-hidden />
          {merge.menu}
        </DropdownMenuItem>
      ),
    );
    items.push(
      <DropdownMenuSeparator key="separator" />,
      <DropdownMenuItem key="delete" onSelect={() => actions.onDelete(category)}>
        <Trash2 size={14} aria-hidden />
        {labels.delete}
      </DropdownMenuItem>,
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="seneca-categories__menu"
          data-tour-id={tourAnchor ? 'category-toggle' : undefined}
          aria-label={`${labels.menu}: ${category.name}`}
        >
          <MoreHorizontal size={16} aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{items}</DropdownMenuContent>
    </DropdownMenu>
  );
}
