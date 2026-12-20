import fs from 'node:fs'
import { expect, it } from 'vitest'
import { intercessorSquad, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlySnapshot } from '../../src/server/vsOnly.fixtures'
import { compiledChangeSource } from './catalogueHistoryCompile'

const books = [spaceMarines.catalogueId, `${VS_ONLY_RULES_VERSION}~${spaceMarines.catalogueId}`]

it('compiles the change source of a snapshot VS Data alone builds, with each datasheet its book offers', () => {
  const directory = vsOnlySnapshot()
  try {
    const source = compiledChangeSource(directory, ['summaries'])
    expect({
      datasheets: source?.datasheets.map(({ catalogueId, id, name }) => ({ catalogueId, id, name })),
      offers: source?.datasheetOffers,
    }).toEqual({
      // The base rules version again under its own book IDs, as history files the rules versions it composes.
      datasheets: books.map((catalogueId) => ({ catalogueId, id: intercessorSquad.entryId, name: 'Intercessor Squad' })),
      offers: books.map((catalogueId) => ({ catalogueId, id: intercessorSquad.entryId })),
    })
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
