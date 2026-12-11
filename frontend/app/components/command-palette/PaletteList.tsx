'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useIntlayer } from '@/app/i18n';
import { PaletteRowView } from './PaletteRowView';
import type { PaletteRow, PaletteSection, SectionGroup } from './use-palette-sections';

function SectionHeading({
  group,
  title,
}: {
  group: SectionGroup;
  title?: string;
}): React.JSX.Element {
  const t = useIntlayer('commandPalette');
  const titles: Record<Exclude<SectionGroup, 'page' | 'picker'>, React.ReactNode> = {
    actions: t.groupActions,
    navigation: t.groupNavigation,
    settings: t.groupSettings,
    help: t.groupHelp,
    results: t.groupResults,
    recent: t.groupRecent,
  };
  return (
    <Typography
      component="div"
      sx={{
        position: 'sticky',
        top: 0,
        zIndex: 1,
        bgcolor: 'background.paper',
        px: 2.5,
        py: 0.75,
        fontSize: 12,
        fontWeight: 500,
        color: 'text.secondary',
      }}
    >
      {group === 'page' || group === 'picker' ? title : titles[group]}
    </Typography>
  );
}

export function PaletteList({
  sections,
  rows,
  activeIndex,
  onHover,
  onSelect,
}: {
  sections: PaletteSection[];
  rows: PaletteRow[];
  activeIndex: number;
  onHover: (index: number) => void;
  onSelect: (row: PaletteRow) => void;
}): React.JSX.Element {
  return (
    <Box
      id="command-palette-list"
      role="listbox"
      // Focus stays in the field: a press on a row or heading would otherwise move
      // it to the dialog, and every key after that would miss the palette.
      onMouseDown={event => event.preventDefault()}
      sx={{ maxHeight: '55vh', overflowY: 'auto', pb: 1 }}
    >
      {sections.map(section => (
        <Box key={section.group}>
          {section.group !== 'picker' && (
            <SectionHeading group={section.group} title={section.title} />
          )}
          {section.rows.map(row => {
            const index = rows.indexOf(row);
            return (
              <PaletteRowView
                key={row.id}
                row={row}
                active={index === activeIndex}
                onHover={() => onHover(index)}
                onSelect={() => onSelect(row)}
              />
            );
          })}
        </Box>
      ))}
    </Box>
  );
}
