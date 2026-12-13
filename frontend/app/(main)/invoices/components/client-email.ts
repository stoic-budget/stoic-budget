/** The same shape `Email` in the request contracts takes; no address at all is fine. */
export const isBadClientEmail = (email: string | null | undefined): boolean =>
  Boolean(email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email as string);
