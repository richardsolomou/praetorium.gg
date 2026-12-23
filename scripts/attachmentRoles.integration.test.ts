import { beforeAll, describe, expect, it } from 'vitest'
import { referenceDatasheetBySlug } from '../src/server/referenceCatalogue'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { addedPick, bookUnitNamed } from './lib/bookDatasheets'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsSummaries } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const ultramarines = '4029-9237-e8db-af55'

describe.skipIf(!holdsSummaries(source))('a character whose role depends on the army', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  // The page the book prints, as the server reads it where no compiled reference is loaded.
  const sheet = (name: string) =>
    referenceDatasheetBySlug(
      { canonicalCatalogue: () => null, catalogue: () => snapshot.catalogue, rules: () => snapshot.rules },
      { catalogueId: ultramarines, slug: bookUnitNamed(snapshot.catalogue, ultramarines, name).slug },
    )!

  beforeAll(() => {
    snapshot = sharedSnapshot(source)
  })

  it('names both roles Cato Sicarius can join Victrix Honour Guard in', () => {
    expect(sheet('Cato Sicarius').attachments.map(({ kind, name }) => `${kind} ${name}`)).toEqual([
      'support Victrix Honour Guard',
      'leader Victrix Honour Guard',
    ])
  })

  it('lists Cato Sicarius among Victrix Honour Guard leaders and supporters', () => {
    const victrix = sheet('Victrix Honour Guard')
    expect([victrix.leaders, victrix.supporters].map((related) => related.some(({ name }) => name === 'Cato Sicarius'))).toEqual([
      true,
      true,
    ])
  })

  it('offers the simulator each unit Cato Sicarius can join once', () => {
    const combatant = rosterCombatant(snapshot.catalogue, null, {
      catalogueId: ultramarines,
      detachmentIds: [],
      picks: [addedPick(snapshot.catalogue, { catalogueId: ultramarines, detachmentIds: [] }, 'Cato Sicarius')],
      pickIndex: 0,
    })
    expect(combatant?.attachmentOptions.map(({ name }) => name)).toEqual(['Victrix Honour Guard'])
  })
})
