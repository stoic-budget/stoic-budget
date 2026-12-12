/**
 * Gives a mocked wallet repository the transaction `writeAwaiting` runs in: the locked wallet is
 * read as having nothing waiting, and its writes land on the same `update` mock.
 */
export function withLockedWallet<T extends { update: (...args: never[]) => unknown }>(
  wallets: T,
  transactions: unknown,
) {
  const manager = {
    findOne: async (_entity: unknown, { where }: { where: { id: string } }) => ({
      id: where.id,
      workspaceId: 'ws-1',
      awaitingRate: null,
    }),
    getRepository: () => transactions,
    update: async (_entity: unknown, ...args: never[]) => wallets.update(...args),
  };
  return Object.assign(wallets, {
    manager: { transaction: (work: (given: typeof manager) => unknown) => work(manager) },
  });
}
