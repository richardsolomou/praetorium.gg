import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api'
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { databaseUrl } from './database'
import * as authSchema from './authSchema'
import * as oauthSchema from './oauthSchema'
import * as schema from './schema'

it('requires DATABASE_URL', () => {
  expect(() => databaseUrl({})).toThrow('DATABASE_URL is required')
})

it.each(['postgres://app@db/app', 'postgresql://app@db/app'])('accepts %s', (url) => {
  expect(databaseUrl({ DATABASE_URL: url })).toBe(url)
})

it.each(['mysql://app:secret@db/app', 'secret'])('rejects %s without echoing it', (url) => {
  expect(() => databaseUrl({ DATABASE_URL: url })).toThrow(/^DATABASE_URL must be a postgres:\/\/ or postgresql:\/\/ URL$/)
})

it('has a migration for every schema change', async () => {
  const journal = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8')) as { entries: { idx: number }[] }
  const latest = String(journal.entries.at(-1)?.idx ?? 0).padStart(4, '0')
  const snapshot = JSON.parse(await readFile(`drizzle/meta/${latest}_snapshot.json`, 'utf8'))
  expect(await generateMigration(snapshot, generateDrizzleJson({ ...schema, ...authSchema, ...oauthSchema }))).toEqual([])
})
