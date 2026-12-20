import fs from 'node:fs'
import { expect, it } from 'vitest'
import { intercessorSquad, spaceMarines, vsOnlySnapshot } from '../../src/server/vsOnly.fixtures'
import { compiledChangeSource } from './catalogueHistoryCompile'

it('compiles the change source of a snapshot VS Data alone builds, with each datasheet its book offers', () => {
  const directory = vsOnlySnapshot()
  try {
    const source = compiledChangeSource(directory, ['summaries'])
    expect({
      datasheets: source?.datasheets.map(({ catalogueId, id, name }) => ({ catalogueId, id, name })),
      offers: source?.datasheetOffers,
    }).toEqual({
      datasheets: [{ catalogueId: spaceMarines.catalogueId, id: intercessorSquad.entryId, name: 'Intercessor Squad' }],
      offers: [{ catalogueId: spaceMarines.catalogueId, id: intercessorSquad.entryId }],
    })
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
