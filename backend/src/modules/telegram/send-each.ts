/** Sends one at a time and answers the items that went out. */
export async function sendEach<T>(items: T[], send: (item: T) => Promise<boolean>): Promise<T[]> {
  const sent: T[] = [];
  for (const item of items) {
    if (await send(item)) sent.push(item);
  }
  return sent;
}
