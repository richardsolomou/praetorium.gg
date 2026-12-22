import { beforeAll, describe, expect, it } from 'vitest'
import { combatKeyword } from '../src/core/combatKeywords'
import { splitWeaponKeywords } from '../src/core/ruleReference'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import type { LoadedRules } from '../src/shared/rules'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, referencePage, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// Legends datasheets print VS Data's stat lines, which Slice 1 checked against the Legends PDFs, and battles read them.
describe.skipIf(!holdsVsData(directory))('a Legends datasheet’s stat lines', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory) as { catalogue: LoadedCatalogue; rules: LoadedRules })
  })

  const valueOf = (
    profiles: { name: string; type: string; values: { name: string; value: string }[] }[] | undefined,
    profile: string,
    characteristic: string,
  ) => profiles?.find((each) => each.type === 'Unit' && each.name === profile)?.values.find((value) => value.name === characteristic)?.value
  /** VS Data's one unit line for a unit. */
  const lineOf = (unit: string) => vsDefinitionsOf(loaded)!.unitProfilesOf(unit)[0]!.data
  /** The reference page a book prints for the unit of that name. */
  const pageOf = (book: string, name: string) => {
    const catalogueId = bookNamed(loaded, book)
    return referencePage(loaded, rules, catalogueId, unitNamed(loaded, catalogueId, name))
  }
  const marines = 'Imperium - Adeptus Astartes - Space Marines'

  it('prints the line VS Data states, and battles read it', () => {
    const catalogueId = bookNamed(loaded, 'Imperium - Adepta Sororitas')
    const entryId = unitNamed(loaded, catalogueId, 'Death Cult Assassins [Legends]')
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const combatant = rosterCombatant(loaded, rules, { ...list, picks: [firstPick(loaded, list, entryId)], pickIndex: 0 }, undefined, {
      attachmentChoices: false,
    })
    const wounds = String(lineOf('adepta-sororitas.death-cult-assassins').wounds)
    expect([
      valueOf(referencePage(loaded, rules, catalogueId, entryId)?.profiles, 'Death Cult Assassins', 'W'),
      valueOf(combatant?.selected.profiles, 'Death Cult Assassins', 'W'),
    ]).toEqual([wounds, wounds])
  })

  // Captain on Bike [Legends] is VS Data's Legends unit, at T5 where the current Captain on Bike is T6.
  it('reads no line of a current unit its Legends namesake shares a name with', () => {
    const toughness = valueOf(pageOf(marines, 'Captain on Bike [Legends]')?.profiles, 'Captain on Bike', 'T')
    expect(toughness).toBeDefined()
    expect(toughness).not.toBe(String(lineOf('space-marines.captain-on-bike').toughness))
  })

  it('shows no base size of a current unit its Legends namesake shares a name with', () => {
    const current = pageOf(marines, 'Captain on Bike')?.baseSize
    expect(current).toBeTruthy()
    expect(pageOf(marines, 'Captain on Bike [Legends]')?.baseSize).not.toBe(current)
  })

  // The Indomitor Kill Team's Assault bolters carry abilities the combat parser reads, as VS Data spells them.
  it('prints weapon abilities the simulator can read', () => {
    const bolters = pageOf('Imperium - Agents of the Imperium', 'Indomitor Kill Team [Legends]')?.profiles.find((profile) =>
      /^assault bolters$/i.test(profile.name),
    )
    const keywords = splitWeaponKeywords(bolters?.values.find((value) => value.name === 'Keywords')?.value)
    expect(keywords.length).toBeGreaterThan(0)
    expect(keywords.filter((keyword) => combatKeyword(keyword) === null)).toEqual([])
  })
})
