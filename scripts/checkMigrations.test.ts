import { expect, test } from 'vitest'
import { migrationProblem } from './checkMigrations'

test.each([
  'DROP TABLE "old" CASCADE;',
  'ALTER TABLE public . rosters DROP old;',
  'ALTER TABLE "rosters"DROP COLUMN "old";',
  'ALTER TABLE rosters RENAME old TO newer;',
  'ALTER SCHEMA public RENAME TO old_public;',
])('refuses %s until a release has stopped reading it', (sql) => {
  expect(migrationProblem(sql, '1.7.1')).toContain('Unread since')
  expect(migrationProblem(`-- Unread since v1.8.0\n${sql}`, '1.7.1')).toContain('release that first')
  expect(migrationProblem(`-- Unread since v1.7.1\n${sql}`, '1.7.1')).toBeUndefined()
  expect(migrationProblem(`-- Unread since v1.7.1\n${sql}`, '1.10.0')).toBeUndefined()
})

test('allows a migration that only adds, and a drop its author says no reader can notice', () => {
  expect(migrationProblem('ALTER TABLE "rosters" ADD COLUMN "dropped_at" bigint;', '1.7.1')).toBeUndefined()
  const sql = 'ALTER TABLE "rosters" DROP CONSTRAINT "rosters_owner";'
  expect(migrationProblem(sql, '1.7.1')).toContain('Keeps readers')
  const kept = `-- Keeps readers: the check moved to the server.\n${sql}`
  expect(migrationProblem(kept, '1.7.1')).toBeUndefined()
  // It speaks for that drop alone, not for one that waits on a release.
  expect(migrationProblem(`${kept}\n-- Unread since v1.8.0\nDROP TABLE "old";`, '1.7.1')).toContain('release that first')
})
