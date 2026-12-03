import { beforeEach, expect, test, vi } from 'vitest'
import { reportServerFailure } from './serverTelemetry'
import { checkDatabaseBackup } from './databaseBackupCheck'

vi.mock('./serverTelemetry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./serverTelemetry')>()),
  reportServerFailure: vi.fn(),
}))

const production = {
  APP_URL: 'https://praetorium.gg',
  DATABASE_URL: 'postgres://praetorium:secret@praetoriumgg-postgres-prod-abc123:5432/praetorium',
}
const now = Date.parse('2026-11-09T14:00:00.000Z')
const dump = (stamp: string) => `praetoriumgg-postgres-prod-abc123/backups/praetorium-${stamp}.sql.gz`
const published = (...keys: string[]) => vi.fn(async () => keys)
const reported = () => vi.mocked(reportServerFailure).mock.calls.map(([record]) => record.event)

beforeEach(() => vi.mocked(reportServerFailure).mockClear())

test('stays quiet through one missed run', async () => {
  await checkDatabaseBackup(production, published(dump('2026-11-09T01-30-00-000Z')), now)
  expect(reported()).toEqual([])
})

test('reports a backup older than two runs', async () => {
  await checkDatabaseBackup(production, published(dump('2026-11-09T00-30-00-000Z')), now)
  expect(reported()).toEqual(['database_backup_stale'])
})

test('judges by the newest of several dumps', async () => {
  await checkDatabaseBackup(production, published(dump('2026-11-01T00-00-00-000Z'), dump('2026-11-09T12-00-00-000Z')), now)
  expect(reported()).toEqual([])
})

test('reports a missing backup', async () => {
  await checkDatabaseBackup(production, published(), now)
  expect(reported()).toEqual(['database_backup_check_failed'])
})

test('lists the dumps Dokploy files under the database service', async () => {
  const keys = published(dump('2026-11-09T12-00-00-000Z'))
  await checkDatabaseBackup(production, keys, now)
  expect(keys).toHaveBeenCalledWith('praetoriumgg-postgres-prod-abc123/backups/')
})

test('leaves previews alone', async () => {
  const keys = published()
  await checkDatabaseBackup({ APP_URL: 'https://pr-1.praetorium.gg' }, keys, now)
  expect(reported()).toEqual([])
})
