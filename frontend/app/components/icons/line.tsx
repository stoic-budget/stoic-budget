/** One line icon: a Lucide drawing (ISC licence, public/icons/lucide/) in MUI's SvgIcon. */
import SvgIcon, { type SvgIconProps } from '@mui/material/SvgIcon';
import { createElement, type FC, type ReactNode } from 'react';
import drawings from './drawings.json';

export interface LucideProps extends Omit<SvgIconProps, 'color' | 'fontSize'> {
  /** Lucide size → MUI sx.fontSize */
  size?: number | string;
  /** Supports hex colors in addition to MUI theme tokens */
  color?: string;
  /** Ignored: every icon has the same stroke. */
  strokeWidth?: number;
}

export type LucideIcon = FC<LucideProps>;

type Drawing = ReadonlyArray<readonly [string, Record<string, string>]>;

const STROKE_WIDTH = 1.5;

/**
 * `filled` is for the "on" half of a pair (a starred workspace, a liked quote) and for dots.
 * The paint sits on the group: SvgIcon's own CSS gives the svg `fill: currentColor`.
 */
export function line(name: keyof typeof drawings, { filled = false } = {}): LucideIcon {
  const drawing: ReactNode = (
    <g
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(drawings[name] as unknown as Drawing).map(([tag, attrs], index) =>
        createElement(tag, { key: index, ...attrs }),
      )}
    </g>
  );

  // biome-ignore lint/correctness/noComponentHookFactories: called once per icon at module level, never while rendering.
  function LineIcon({ size, color, strokeWidth: _strokeWidth, sx, ...rest }: LucideProps) {
    const combinedSx = {
      ...(size != null ? { fontSize: size } : {}),
      ...(color != null ? { color } : {}),
      ...(sx as object | undefined),
    };
    return (
      <SvgIcon
        data-icon={name}
        {...rest}
        sx={Object.keys(combinedSx).length > 0 ? combinedSx : undefined}
      >
        {drawing}
      </SvgIcon>
    );
  }
  LineIcon.displayName = `LineIcon(${name})`;
  return LineIcon;
}
