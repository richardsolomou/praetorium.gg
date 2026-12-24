/**
 * Seeds the browser tests' preview players once and dumps the database, so each CI runner restores them instead of seeding.
 *
 * `tsx scripts/browserTestSeed.ts <directory>` writes `database.dump`, and the time it was seeded as `seeded-at` in Unix
 * seconds. `scripts/localDev.ts` restores the dump `LOCAL_SEED_DUMP` names. The seed dates everything from the moment it
 * runs, so a caller must not restore an old one.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { openDatabase } from '../src/db/database.ts'
import { catalogueDataDirectory } from './lib/catalogueFiles.ts'
import { dumpDatabase, servicesEnvironment, startServices, stopServices, type LocalServices } from './lib/localServices.ts'
import { reserveLocalPort } from './lib/localStack.ts'

const [directory] = process.argv.slice(2)
if (!directory) throw new Error('usage: browserTestSeed.ts <directory>')

const ports = await Promise.all([reserveLocalPort(), reserveLocalPort(), reserveLocalPort()])
await Promise.all(ports.map((reservation) => reservation.release()))
const origin = 'http://127.0.0.1:3000'
const services: LocalServices = {
  name: `praetorium-e2e-${randomUUID()}`,
  owner: process.cwd(),
  postgresPort: ports[0].port,
  centrifugoPort: ports[1].port,
  valkeyPort: ports[2].port,
  databasePassword: randomUUID(),
  realtimeSecret: randomUUID(),
  origins: [origin],
}
const seededAt = Math.floor(Date.now() / 1_000)
try {
  await startServices(services, AbortSignal.timeout(180_000))
  const { DATABASE_URL } = servicesEnvironment(services)
  const database = await openDatabase(DATABASE_URL)
  await database.$client.end({ timeout: 5 })
  // The seed reads these as it loads, so it is imported only once they are set. They match what localDev.ts gives a test stack.
  Object.assign(process.env, {
    DATABASE_URL,
    AUTH_SECRET: randomUUID(),
    APP_URL: origin,
    AUTH_RATE_LIMIT: 'off',
    CATALOGUE_DIR: path.resolve(catalogueDataDirectory()),
    CATALOGUE_UPDATE_MODE: 'off',
    LOCAL_TEST_MODE: 'true',
    NODE_ENV: 'production',
    PRAETORIUM_LOCAL_DEV: 'true',
    PRAETORIUM_SEED_PREVIEW: 'true',
  })
  const { seedPreview } = await import('./seedPreview.ts')
  await seedPreview()
  await mkdir(directory, { recursive: true })
  await dumpDatabase(services, path.join(directory, 'database.dump'))
  await writeFile(path.join(directory, 'seeded-at'), `${seededAt}\n`)
} finally {
  await stopServices(services)
}
