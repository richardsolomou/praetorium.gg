import { deploymentHost } from '../adapters/posthog'
import { reportServerFailure } from './serverTelemetry'
import { privateR2Client } from './r2Client.ts'

// Backups run every six hours, so one failed run stays quiet and the second alerts.
const staleAfterHours = 13
const hour = 60 * 60 * 1000

/** When Dokploy took a dump, from the key it names it by: `<service>/backups/praetorium-2026-12-03T12-00-00-000Z.sql.gz`. */
export function databaseBackupTime(key: string) {
  const match = /\/backups\/praetorium-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.sql\.gz$/.exec(key)
  return match ? Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`) : null
}

/** Every key under `prefix` in the private bucket, through as many listing pages as it takes. */
async function privateKeys(environment: NodeJS.ProcessEnv, prefix: string) {
  const r2 = privateR2Client(environment)
  if (!r2) throw new Error('R2 backup credentials are required')
  const keys: string[] = []
  let continuation: string | undefined
  do {
    const url = new URL(r2.base)
    url.searchParams.set('list-type', '2')
    url.searchParams.set('prefix', prefix)
    if (continuation) url.searchParams.set('continuation-token', continuation)
    const response = await r2.client.fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`R2 list failed with HTTP ${response.status}`)
    const listing = await response.text()
    keys.push(...[...listing.matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1]!))
    continuation = /<IsTruncated>true<\/IsTruncated>/.test(listing)
      ? /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(listing)?.[1]
      : undefined
  } while (continuation)
  return keys
}

/** Watches the dumps in the bucket rather than the backup job, so a job that never starts is caught too. */
export async function checkDatabaseBackup(
  environment: NodeJS.ProcessEnv = process.env,
  listKeys = (prefix: string) => privateKeys(environment, prefix),
  now = Date.now(),
) {
  if (deploymentHost(environment.APP_URL) !== 'praetorium.gg') return
  try {
    // Dokploy files a service's dumps under its app name, which is the database's host on the service network.
    const service = new URL(environment.DATABASE_URL ?? '').hostname
    const times = (await listKeys(`${service}/backups/`)).flatMap((key) => databaseBackupTime(key) ?? [])
    if (!times.length) throw new Error('No published database backup')
    const newest = Math.max(...times)
    const ageHours = (now - newest) / hour
    if (ageHours > staleAfterHours)
      reportServerFailure({ event: 'database_backup_stale', createdAt: new Date(newest).toISOString(), ageHours: Math.round(ageHours) })
  } catch (error) {
    reportServerFailure({ event: 'database_backup_check_failed', error })
  }
}
