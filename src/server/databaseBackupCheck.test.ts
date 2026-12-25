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

test.each([
  ['stays quiet through one missed run', [dump('2026-11-09T01-30-00-000Z')], []],
  ['reports a backup older than two runs', [dump('2026-11-09T00-30-00-000Z')], ['database_backup_stale']],
  ['judges by the newest of several dumps', [dump('2026-11-01T00-00-00-000Z'), dump('2026-11-09T12-00-00-000Z')], []],
  ['reports a missing backup', [], ['database_backup_check_failed']],
])('%s', async (_case, dumps, events) => {
  await checkDatabaseBackup(production, published(...dumps), now)
  expect(reported()).toEqual(events)
})

test('lists the dumps Dokploy files under the database service', async () => {
  const keys = published(dump('2026-11-09T12-00-00-000Z'))
  await checkDatabaseBackup(production, keys, now)
  expect(keys).toHaveBeenCalledWith('praetoriumgg-postgres-prod-abc123/backups/')
})

test('leaves previews alone', async () => {
  await checkDatabaseBackup({ APP_URL: 'https://pr-1.praetorium.gg' }, published(), now)
  expect(reported()).toEqual([])
})
