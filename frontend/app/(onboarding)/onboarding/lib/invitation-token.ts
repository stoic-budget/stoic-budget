const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** The token in a pasted invitation link, or the token alone; null when there is none. */
export function invitationTokenFrom(pasted: string): string | null {
  return UUID.exec(pasted)?.[0].toLowerCase() ?? null;
}
