import { MoreHorizontal, Pencil, Trash2 } from '@/app/components/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/app/components/ui/dropdown-menu';
import type { TagListItem } from '@/app/lib/contracts';

export interface TagLabels {
  name: string;
  description: string;
  date: string;
  usage: string;
  notUsed: string;
  usesOne: string;
  usesMany: string;
  menu: string;
  edit: string;
  delete: string;
  search: string;
}

export interface TagRowActions {
  onEdit: (tag: TagListItem) => void;
  onDelete: (tag: TagListItem) => void;
}

export function TagActionsMenu({
  tag,
  labels,
  actions,
}: {
  tag: TagListItem;
  labels: TagLabels;
  actions: TagRowActions;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="seneca-tags__menu"
          aria-label={`${labels.menu}: ${tag.name}`}
        >
          <MoreHorizontal size={16} aria-hidden />
        </button>
      </DropdownMenuTrigger>
      {/* MUI Menu walks its children for focus; a Fragment would hide them, so the items are an array. */}
      <DropdownMenuContent align="end">
        {[
          <DropdownMenuItem key="edit" onSelect={() => actions.onEdit(tag)}>
            <Pencil size={14} aria-hidden />
            {labels.edit}
          </DropdownMenuItem>,
          <DropdownMenuSeparator key="separator" />,
          <DropdownMenuItem key="delete" onSelect={() => actions.onDelete(tag)}>
            <Trash2 size={14} aria-hidden />
            {labels.delete}
          </DropdownMenuItem>,
        ]}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
