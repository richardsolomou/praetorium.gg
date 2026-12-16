import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterLoadoutDatasheets } from '../src/shared/rosterReads'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// What a VS pick's wargear gives it where a read takes its catalogue tree at its default loadout: VS Data's choices, not
// the tree's, decide it (#141).
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the wargear a VS pick takes', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** A list of one VS pick of `unit` from the book named `book`, taking `choice` for `option`. */
  const taking = (book: string, unit: string, option: string, choice: string, detachment = false) => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) => loaded.index.catalogues.get(id)?.name?.endsWith(book))!
    const list = { catalogueId, detachmentIds: detachment ? [loaded.detachments.get(catalogueId)!.options[0]!.id] : [] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === unit)!
    const first = vsFirstPickOf(loaded, list, entryId)!
    const picks: RosterPick[] = [{ entryId, vs: { ...first, options: { ...first.options, [option]: { [choice]: 1 } } } }]
    return { ...list, entryId, picks, pickIndex: 0 }
  }
  const fought = (data: ReturnType<typeof taking>) => rosterCombatant(loaded, rules, data, undefined, { attachmentChoices: false })!

  it('fights a Necron Lord with the Resurrection Orb he takes', () => {
    const combatant = fought(taking('Necrons', 'Lord [Legends]', 'necrons.lord.lord-wargear', 'necrons.lord.resurrection-orb'))
    // The orb fights once, under VS Data's name: the tree's own "Resurrection orb" must not add a second.
    expect(combatant.rules.map((rule) => rule.name).filter((name) => /^resurrection orb$/i.test(name))).toEqual(['Resurrection Orb'])
  })

  // VS Data's Marker Drone grants the MARKERLIGHT keyword, which shows as a keyword and no ability of its own.
  it('fights and shows a Cadre Fireblade with the Markerlight keyword his Marker Drone gives him', () => {
    const data = taking(
      'Empire',
      'Cadre Fireblade',
      'tau-empire.cadre-fireblade.cadre-fireblade-wargear',
      'tau-empire.cadre-fireblade.marker-drone',
    )
    // Both sheets hold MARKERLIGHT once, as a keyword and no ability, and his panel names the drone that gives it.
    const markerlight = (sheet: { abilities: readonly { name: string }[]; keywords: readonly string[] } | null | undefined) => ({
      ability: Boolean(sheet?.abilities.some((ability) => ability.name === 'Markerlight')),
      keywords: sheet?.keywords.filter((keyword) => keyword.toUpperCase() === 'MARKERLIGHT').length,
    })
    const held = { ability: false, keywords: 1 }
    const shown = rosterLoadoutDatasheets(loaded, data, rules).selected
    expect([markerlight(fought(data).selected), markerlight(shown), shown?.grantedKeywords]).toEqual([
      held,
      held,
      [{ keyword: 'Markerlight', sources: ['Marker Drone'] }],
    ])
  })

  it('shows the Wound a storm shield gives the one sergeant who takes it', () => {
    const data = taking(
      'Dark Angels',
      'Terminator Assault Squad',
      'space-marines.terminator-assault-squad.terminator-sergeant-twin-lightning-claws',
      'space-marines.terminator-assault-squad.storm-shield-and-thunder-hammer',
      true,
    )
    const lines = rosterLoadoutDatasheets(loaded, data, rules)
      .selected?.profiles.filter((profile) => profile.type === 'Unit')
      .map((profile) => `${profile.name}: W ${profile.values.find((value) => value.name === 'W')?.value}`)
    expect(lines).toEqual(['Terminator Assault Squad: W 3', 'Terminator Assault Squad (Storm Shield): W 4'])
  })
})
