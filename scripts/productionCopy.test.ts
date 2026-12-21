import { is } from 'drizzle-orm'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { expect, it } from 'vitest'
import * as authSchema from '../src/db/authSchema'
import * as oauthSchema from '../src/db/oauthSchema'
import * as productSchema from '../src/db/schema'
import { LEFT_OUT_TABLES } from './productionCopy'

// pg_restore adds foreign keys after the data, so one copied row that points at a left-out row fails the whole copy.
it('leaves out every table with a foreign key to a table it leaves out', () => {
  const leftOut = new Set<string>(LEFT_OUT_TABLES)
  const tables = [authSchema, oauthSchema, productSchema]
    .flatMap((module) => Object.values(module).filter((value): value is PgTable => is(value, PgTable)))
    .map(getTableConfig)
  const dangling = tables.filter(
    ({ name, foreignKeys }) =>
      !leftOut.has(name) && foreignKeys.some((key) => leftOut.has(getTableConfig(key.reference().foreignTable).name)),
  )
  expect(dangling.map(({ name }) => name)).toEqual([])
})
