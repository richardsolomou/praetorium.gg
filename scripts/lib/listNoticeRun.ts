import type { StoredRoster } from '../../src/server/frozenPickNotices'

/**
 * What a one-off notice run over saved lists reads and sends through (`scripts/frozenPickNotices.ts`,
 * `scripts/notLegalListNotices.ts`): the database, each list as its owner is served it, priced from a catalogue directory
 * as the app prices it, and with `send` the app's own senders where the environment configures them.
 *
 * Telemetry reads its project from the environment, so with none it exports nothing; it is cleared before anything that
 * reports is imported, which is why everything here loads on call.
 */
export async function listNoticeRun(directory: string, { send }: { send: boolean }) {
  for (const name of ['VITE_POSTHOG_PROJECT_TOKEN', 'VITE_POSTHOG_HOST']) delete process.env[name]
  const [
    { connect, databaseUrl },
    { AccountRepository },
    { catalogueEditionLoaders, EVERY_VERSION },
    { ProductOperator },
    { ProductRepository },
    { pushSenderFromEnvironment },
    { pushNotifier, storeThenPush },
    { loadedSavedPicks, savedPicksPin, servedRoster },
    { webPushSenderFromEnvironment },
    { translatesSavedAt },
    { calculateRosterPrice, savedRosterPriceInput },
    { loadSnapshot },
  ] = await Promise.all([
    import('../../src/db/database'),
    import('../../src/server/accountRepository'),
    import('../../src/server/catalogueEditions'),
    import('../../src/server/productOperator'),
    import('../../src/server/productRepository'),
    import('../../src/server/push'),
    import('../../src/server/pushNotifier'),
    import('../../src/server/savedPicks'),
    import('../../src/server/webPush'),
    import('../../src/core/savedPicks'),
    import('../../src/shared/pricing'),
    import('./catalogueSnapshotLoad'),
  ])

  // The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
  const { catalogue, rules } = loadSnapshot(directory)
  const editions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
    null,
    EVERY_VERSION,
  )
  const database = connect(databaseUrl())
  const repository = new ProductRepository(new AccountRepository(database), new ProductOperator(database))
  const app = send ? pushSenderFromEnvironment((tokens) => repository.deletePushTokens(tokens)) : null
  const web = send ? webPushSenderFromEnvironment((endpoints) => repository.deleteWebPushSubscriptions(endpoints)) : null
  return {
    database,
    // A list saved before the copy the published translations read is served them first, as its owner is, so it needs
    // those translations from `DATA_DIR` or the private bucket (`R2_*`), and stops where they don't load.
    serve: async (roster: StoredRoster) => {
      if (translatesSavedAt(savedPicksPin.copiedAt, roster.updatedAt)) await loadedSavedPicks()
      return servedRoster(roster)
    },
    price: (roster: StoredRoster) => {
      const loaded = editions.catalogueFor(roster.catalogueId)
      return loaded ? calculateRosterPrice(savedRosterPriceInput(roster), loaded, editions.rulesFor(roster.catalogueId)) : null
    },
    send: send ? storeThenPush(repository, pushNotifier(repository, { app, web })) : undefined,
    pushes: `push: ${app ? 'app on' : 'app off'}, ${web ? 'browsers on' : 'browsers off'}`,
    close: () => database.$client.end({ timeout: 5 }),
  }
}
