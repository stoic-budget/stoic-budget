export const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

/**
 * Parses the same duration strings the JWT options use ("30m", "30d") into
 * milliseconds, so a cookie's Max-Age never outlives its token.
 * Hand-rolled rather than pulling in `ms`: that package is CommonJS and its
 * interop shape differs between the app's transform and the test runner's, which made the
 * call site throw under test while working at runtime.
 */
export const parseDurationMs = (value: string, fallbackMs: number): number => {
  const match = /^(\d+)\s*(s|m|h|d|w)?$/.exec(value.trim());
  if (!match) {
    return fallbackMs;
  }

  const amount = Number(match[1]);
  const unit = match[2];
  return unit ? amount * UNIT_MS[unit] : amount;
};
