'use client';

import { Button, type ButtonProps } from './button';

export function DetailActionButton({ variant = 'outline', style, ...props }: ButtonProps) {
  return <Button variant={variant} size="sm" style={{ gap: 6, ...style }} {...props} />;
}
