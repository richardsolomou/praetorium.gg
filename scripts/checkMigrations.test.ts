import { expect, test } from 'vitest'
import { migrationProblem } from './checkMigrations'

test.each([
  'DROP TABLE "old" CASCADE;',
  'ALTER TABLE "rosters" DROP COLUMN "old";',
  'ALTER TABLE "rosters"\n  RENAME COLUMN "old" TO "new";',
  'ALTER TABLE "old" RENAME TO "new";',
  'ALTER TABLE rosters DROP old;',
  'ALTER TABLE rosters DROP IF EXISTS old;',
  'ALTER TABLE rosters RENAME old TO newer;',
  'ALTER TABLE rosters DROP CONSTRAINT rosters_old, DROP old;',
  'ALTER TABLE rosters DROP identity;',
  'ALTER TABLE rosters ADD COLUMN "size" numeric(4, 2),\n  DROP\n  old;',
  `ALTER TYPE "kind" RENAME VALUE 'a' TO 'b';`,
  'ALTER SCHEMA public RENAME TO old_public;',
  'DO $$ BEGIN ALTER TABLE rosters DROP COLUMN old; END $$;',
])('refuses %s until a release has stopped reading it', (sql) => {
  expect(migrationProblem(sql, '1.7.1')).toContain('Unread since')
  expect(migrationProblem(`-- Unread since v1.8.0\n${sql}`, '1.7.1')).toContain('release that first')
  expect(migrationProblem(`-- Unread since v1.7.1\n${sql}`, '1.7.1')).toBeUndefined()
  expect(migrationProblem(`-- Unread since v1.7.1\n${sql}`, '1.10.0')).toBeUndefined()
})

test('allows a migration that only adds, whatever its comments and values say', () => {
  const sql = `-- Replaces the DROP TABLE of an earlier draft.
CREATE TABLE "notes" ("id" text PRIMARY KEY NOT NULL, "kind" text DEFAULT 'drop table' NOT NULL);--> statement-breakpoint
ALTER TABLE "rosters" ADD COLUMN "note" text;
ALTER TABLE "rosters" ALTER COLUMN "note" DROP NOT NULL;
ALTER TABLE "rosters" ALTER COLUMN "note" DROP DEFAULT;
ALTER TABLE "rosters" ALTER COLUMN "note" DROP
  IDENTITY;
ALTER TABLE "rosters" DROP
  CONSTRAINT "rosters_owner";
ALTER TABLE "rosters" RENAME CONSTRAINT "a" TO "b";
DROP INDEX "rosters_old";
ALTER INDEX "a" RENAME TO "b";`
  expect(migrationProblem(sql, '1.7.1')).toBeUndefined()
})
