import { expect, it } from 'vitest'
import { prunableBackups } from './databaseBackupRetention'

const now = Date.parse('2026-12-03T12:00:00.000Z')
const dump = (iso: string) => `praetoriumgg-postgres-prod-abc123/backups/praetorium-${iso.replace(/[:.]/g, '-')}.sql.gz`

it('keeps every dump from the last two days', () => {
  const keys = ['2026-12-03T06:00:00.000Z', '2026-12-03T00:00:00.000Z', '2026-12-02T18:00:00.000Z', '2026-12-01T18:00:00.000Z'].map(dump)
  expect(prunableBackups(keys, now)).toEqual([])
})

it('keeps the newest dump of each day until two weeks old', () => {
  const keys = ['2026-11-25T18:00:00.000Z', '2026-11-25T12:00:00.000Z', '2026-11-25T00:00:00.000Z'].map(dump)
  expect(prunableBackups(keys, now)).toEqual(keys.slice(1))
})

it('keeps the newest dump of each Monday-starting week until six weeks old', () => {
  // Sunday 15 November closes the week of Monday 9 November; Monday 16 November starts the next.
  const keys = ['2026-11-16T00:00:00.000Z', '2026-11-15T18:00:00.000Z', '2026-11-10T00:00:00.000Z'].map(dump)
  expect(prunableBackups(keys, now)).toEqual([dump('2026-11-10T00:00:00.000Z')])
})

it('drops dumps six weeks old', () => {
  expect(prunableBackups([dump('2026-10-22T00:00:00.000Z')], now)).toEqual([dump('2026-10-22T00:00:00.000Z')])
})

it('never drops a key it cannot date', () => {
  expect(prunableBackups(['praetoriumgg-postgres-prod-abc123/backups/manual.sql.gz'], now)).toEqual([])
})
