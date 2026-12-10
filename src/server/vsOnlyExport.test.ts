import { describe, expect, it } from 'vitest'
import type { ExportRosterInput } from '../contracts/schemas'
import { pricedRosterExport } from '../shared/rosterFiles'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, intercessorSquad, vsOnlyCatalogue } from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()

/** The Gladius list of one Intercessor Squad as the builder first adds it, exported in `format`. */
const exported = (format: ExportRosterInput['format']) => {
  const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
  const units = [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }]
  return pricedRosterExport({ ...list, name: 'Gladius', disposition: null, units, format }, loaded, null)
}

describe('a list exported with no BSData definitions', () => {
  it('names its book in the Tabletop Simulator file as BSData last named it, which Yellowscribe reads', () => {
    const xml = exported('ros')?.file.text ?? ''
    expect(xml.match(/<force [^>]*catalogueName="([^"]*)"/)?.[1]).toBe('Imperium - Adeptus Astartes - Space Marines')
  })
})
