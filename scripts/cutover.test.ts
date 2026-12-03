import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { copyText, receiptResult, toPostgres } from './cutover'

describe('toPostgres', () => {
  it('keeps a tagged u64 past 2^53 exact', () => {
    expect(toPostgres({ $u64: '18446744073709551615' }, 'bigint', 'spacetime')).toBe('18446744073709551615')
  })

  it('stores an absent option as null', () => {
    expect(toPostgres(undefined, 'integer', 'spacetime')).toBeNull()
  })

  it('reads a SQLite array from its JSON text', () => {
    expect(toPostgres('["openid","profile"]', 'ARRAY', 'sqlite')).toEqual(['openid', 'profile'])
  })

  it('reads a SQLite flag as a boolean', () => {
    expect(toPostgres(0, 'boolean', 'sqlite')).toBe(false)
  })

  it('refuses a SQLite date in seconds', () => {
    expect(() => toPostgres(1_790_000_000, 'timestamp with time zone', 'sqlite')).toThrow('Cannot store')
  })
})

describe('copyText', () => {
  it('escapes tabs and newlines in text', () => {
    expect(copyText('a\tb\nc\\d', 'text')).toBe('a\\tb\\nc\\\\d')
  })

  it('quotes array items that hold quotes and commas', () => {
    expect(copyText(['a,"b"'], 'ARRAY')).toBe('{"a,\\\\"b\\\\""}')
  })
})

describe('receiptResult', () => {
  it('unwraps a result the module stored as JSON of JSON text', () => {
    expect(receiptResult(JSON.stringify(JSON.stringify({ outcome: 'applied' })))).toBe('{"outcome":"applied"}')
  })

  it('keeps a result stored once', () => {
    expect(receiptResult('true')).toBe('true')
  })
})

// The release image runs it with plain `node`, which resolves only imports that name their `.ts` file.
it('loads under plain node, as the release image runs it', () => {
  const run = spawnSync(process.execPath, ['scripts/cutover.ts'], { encoding: 'utf8', env: { PATH: process.env.PATH } })
  expect(run.stderr).toContain('DATABASE_URL is required')
})
