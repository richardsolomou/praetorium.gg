import { describe, expect, it } from 'vitest'
import { collectionCsv, importChange, readCollectionCsv, type ImportedRow } from './collectionCsv'
import { parseCsv } from './csv'

const sheets = [
  { id: 'warriors', name: 'Necron Warriors', faction: 'Necrons' },
  { id: 'overlord', name: 'Overlord', faction: 'Necrons' },
  { id: 'tarantula', name: 'Tarantula Air Defense Battery', appName: 'Tarantula Air Defence Battery', faction: 'Space Marines' },
  { id: 'rhino-sm', name: 'Rhino', faction: 'Space Marines' },
  { id: 'rhino-csm', name: 'Rhino', faction: 'Chaos Space Marines' },
]

const read = (text: string) => {
  const result = readCollectionCsv(text, sheets)
  if ('error' in result) throw new Error(result.error)
  return result.rows
}
const status = (rows: ImportedRow[]) => rows.map((row) => row.status)

describe('collection CSV', () => {
  it('writes only the header for an empty collection', () => {
    expect(collectionCsv([])).toBe('faction,datasheet,datasheet_id,models,built,painted,wanted,counts_as_ids\r\n')
  })

  it('round-trips several datasheets through their ids, with what the models also count as', () => {
    const rows = [
      {
        entryId: 'warriors',
        name: 'Necron Warriors',
        faction: 'Necrons',
        models: 20,
        built: 10,
        painted: 5,
        wanted: 0,
        countsAs: ['overlord'],
      },
      { entryId: 'rhino-sm', name: 'Rhino', faction: 'Space Marines', models: 0, built: 0, painted: 0, wanted: 1 },
    ]
    expect(read(collectionCsv(rows))).toEqual([
      {
        line: 2,
        name: 'Necron Warriors',
        status: 'recognised',
        entryId: 'warriors',
        models: 20,
        built: 10,
        painted: 5,
        wanted: 0,
        countsAs: ['overlord'],
      },
      { line: 3, name: 'Rhino', status: 'recognised', entryId: 'rhino-sm', models: 0, built: 0, painted: 0, wanted: 1 },
    ])
  })

  it('drops links to datasheets the current rules lack', () => {
    expect(read('datasheet_id,models,counts_as_ids\nwarriors,2,overlord;retired\n')[0]).toMatchObject({ countsAs: ['overlord'] })
  })

  it('drops a link to the datasheet itself', () => {
    expect(read('datasheet_id,models,counts_as_ids\nwarriors,2,warriors\n')[0]).not.toHaveProperty('countsAs')
  })

  it('quotes cells holding commas and quotes', () => {
    expect(
      parseCsv(
        collectionCsv([{ entryId: 'a', name: 'Lord, "the" Great', faction: 'X', models: 1, built: 0, painted: 0, wanted: 0 }]),
      )[1]![1],
    ).toBe('Lord, "the" Great')
  })

  it('keeps spreadsheet formulas from running', () => {
    expect(collectionCsv([{ entryId: 'a', name: '=HYPERLINK("x")', faction: 'X', models: 1, built: 0, painted: 0, wanted: 0 }])).toContain(
      `"'=HYPERLINK(""x"")"`,
    )
  })

  it('reads a byte order mark and bare line feeds', () => {
    expect(parseCsv('﻿a,b\nc,d\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
  })

  it('matches a name when the file has no ids', () => {
    expect(status(read('datasheet,models\nnecron   warriors,10\n'))).toEqual(['recognised'])
  })

  it.each(['Tarantula Air Defence Battery', 'Tarantula Air Defense Battery'])(
    'matches both the official app’s and the catalogue’s name of a datasheet: %s',
    (name) => {
      expect(read(`datasheet,models\n${name},1\n`)[0]).toMatchObject({ status: 'recognised', entryId: 'tarantula' })
    },
  )

  it('asks which datasheet a shared name means', () => {
    expect(status(read('datasheet,models\nRhino,1\n'))).toEqual(['ambiguous'])
  })

  it('uses the faction column to settle a shared name', () => {
    expect(read('faction,datasheet,models\nSpace Marines,Rhino,1\n')[0]).toMatchObject({ status: 'recognised', entryId: 'rhino-sm' })
  })

  it('reports a name no current datasheet has', () => {
    expect(status(read('datasheet,models\nSquiggoth,1\n'))).toEqual(['unmatched'])
  })

  it('round-trips datasheets the current rules no longer list, named by their ids as the export names them', () => {
    const retired = { faction: '', built: 0, painted: 0 }
    const rows = [
      { ...retired, entryId: 'old-owned', name: 'old-owned', models: 3, built: 2, painted: 1, wanted: 0, countsAs: ['overlord'] },
      { ...retired, entryId: 'old-wanted', name: 'old-wanted', models: 0, wanted: 2 },
      { ...retired, entryId: 'old-both', name: 'old-both', models: 1, wanted: 4 },
    ]
    const name = 'A datasheet from earlier rules'
    expect(read(collectionCsv(rows))).toEqual([
      { line: 2, name, status: 'recognised', entryId: 'old-both', models: 1, built: 0, painted: 0, wanted: 4 },
      { line: 3, name, status: 'recognised', entryId: 'old-owned', models: 3, built: 2, painted: 1, wanted: 0, countsAs: ['overlord'] },
      { line: 4, name, status: 'recognised', entryId: 'old-wanted', models: 0, built: 0, painted: 0, wanted: 2 },
    ])
  })

  it('still reports an id the current rules lack when the file names its datasheet otherwise', () => {
    expect(status(read('datasheet,datasheet_id,models\nSquiggoth,squiggoth,1\n'))).toEqual(['unmatched'])
  })

  it('uses the first of two rows for one datasheet', () => {
    expect(status(read('datasheet_id,models\nwarriors,10\nwarriors,20\n'))).toEqual(['recognised', 'duplicate'])
  })

  it.each([
    ['links on a row without owned models', 'datasheet_id,wanted,counts_as_ids\nwarriors,2,overlord\n'],
    ['more painted than built models', 'datasheet_id,models,built,painted\nwarriors,10,2,3\n'],
    ['more built than owned models', 'datasheet_id,models,built\nwarriors,1,2\n'],
    ['counts that are not whole numbers', 'datasheet_id,models\nwarriors,-1\n'],
    ['a row with nothing to import', 'datasheet_id,models\nwarriors,0\n'],
  ])('refuses %s', (_, text) => {
    expect(status(read(text))).toEqual(['invalid'])
  })

  it('refuses a file without a datasheet column', () => {
    expect(readCollectionCsv('name,models\nwarriors,1\n', sheets)).toEqual({ error: expect.stringContaining('datasheet') })
  })

  it('refuses an oversized file before reading it', () => {
    expect(readCollectionCsv(`datasheet,models\n${'x'.repeat(1_000_001)}`, sheets)).toEqual({ error: expect.stringContaining('larger') })
  })
})

describe('import change', () => {
  const counts = { models: 10, built: 5, painted: 2, wanted: 0 }

  const wish = (wanted: number) => ({ models: 0, built: 0, painted: 0, wanted })

  it.each<[string, ...Parameters<typeof importChange>, ReturnType<typeof importChange>]>([
    ['a datasheet the collection lacks', counts, undefined, 'new'],
    ['identical counts', counts, counts, 'same'],
    ['different owned counts', { ...counts, painted: 3 }, counts, 'conflict'],
    ['a wish beside an owned datasheet', wish(4), counts, 'new'],
    ['a different wish', wish(4), { ...counts, wanted: 2 }, 'conflict'],
    ['links to a datasheet without any', { ...counts, countsAs: ['overlord'] }, counts, 'new'],
    ['different links', { ...counts, countsAs: ['overlord'] }, { ...counts, countsAs: ['lord'] }, 'conflict'],
    ['no links beside saved links, which it leaves alone', counts, { ...counts, countsAs: ['lord'] }, 'same'],
    ['a zero count beside a saved count, which it leaves alone', wish(2), { ...counts, wanted: 2 }, 'same'],
  ])('reads %s', (_, imported, saved, change) => {
    expect(importChange(imported, saved)).toBe(change)
  })
})
