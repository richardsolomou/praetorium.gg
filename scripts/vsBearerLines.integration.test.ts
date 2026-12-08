import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Datasheet } from '../src/core/datasheet'
import type { RosterPick } from '../src/core/roster'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the lines a VS pick’s bearers of a piece stand on', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const shown = (profiles: Datasheet['profiles'] | undefined) =>
    (profiles ?? []).flatMap((profile) =>
      profile.type === 'Unit'
        ? [
            `${profile.name}: ${profile.values
              .filter((value) => ['M', 'Sv', 'W', 'InSv'].includes(value.name))
              .map((value) => `${value.name} ${value.value}`)
              .join(', ')}`,
          ]
        : [],
    )
  /** The player's and the simulator's Unit lines for a datasheet picked with `options`, and the player's bearer saves. */
  const linesOf = (faction: string, unit: string, options: Record<string, Record<string, number>>, models: Record<string, number> = {}) => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) => (loaded.index.catalogues.get(id)?.name ?? '').endsWith(faction))!
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === unit)!
    const first = vsFirstPickOf(loaded, list, entryId)!
    const picks: RosterPick[] = [
      { entryId, vs: { ...first, models: { ...first.models, ...models }, options: { ...first.options, ...options } } },
    ]
    const sheet = datasheetIn(loaded, catalogueId, entryId, rosterDatasheetContext(loaded, { ...list, picks, pickIndex: 0 }))
    const combatant = rosterCombatant(loaded, rules, { ...list, picks, pickIndex: 0 }, undefined, { attachmentChoices: false })
    return { sheet: shown(sheet?.profiles), bearerSaves: sheet?.bearerSaves ?? [], combat: shown(combatant?.selected.profiles) }
  }

  const sarcophagus = { 'adepta-sororitas.mortifiers.mortifier-wargear': { 'adepta-sororitas.mortifiers.anchorite-sarcophagus': 1 } }

  it('moves and saves as its sarcophagus says on the line the catalogue renames for it, the save in play left to the rule', () =>
    expect(linesOf('Adepta Sororitas', 'Mortifiers', sarcophagus)).toMatchObject({
      sheet: ['Mortifier w/ sarcophagus: M 7", Sv 3+, W 5, InSv 6+'],
      combat: ['Mortifier w/ sarcophagus: M 7", Sv 4+, W 5, InSv 6+'],
    }))

  it('prints a Mortifier beside one with the sarcophagus on its own line', () =>
    expect(linesOf('Adepta Sororitas', 'Mortifiers', sarcophagus, { 'adepta-sororitas.mortifiers.mortifier': 2 }).sheet).toEqual([
      'Mortifier: M 8", Sv 4+, W 5, InSv 6+',
      'Mortifier w/ sarcophagus: M 7", Sv 3+, W 5, InSv 6+',
    ]))

  it('keeps the Bullgryn holding Slabshields at 4 Wounds beside a Bone ’ead that swaps its own for a Brute Shield', () =>
    expect(
      linesOf('Astra Militarum', 'Bullgryn Squad', {
        'astra-militarum.bullgryn-squad.bullgryn-bone-ead-slabshield': { 'astra-militarum.bullgryn-squad.brute-shield': 1 },
      }),
    ).toMatchObject({
      sheet: ['Bullgryn (Brute shield): M 6", Sv 3+, W 3, InSv 4+', 'Bullgryn (Slabshield): M 6", Sv 3+, W 4'],
      bearerSaves: [],
    }))

  it('splits the Bullgryn who swap a Slabshield for a Brute Shield from those who keep theirs', () =>
    expect(
      linesOf('Astra Militarum', 'Bullgryn Squad', {
        'astra-militarum.bullgryn-squad.bullgryn-slabshield': { 'astra-militarum.bullgryn-squad.brute-shield': 1 },
      }),
    ).toMatchObject({
      sheet: ['Bullgryn (Brute Shield): M 6", Sv 3+, W 3, InSv 4+', 'Bullgryn (Slabshield): M 6", Sv 3+, W 4'],
      bearerSaves: [],
    }))

  it('moves and saves Shieldvanes’ bearer apart, the save in play left to the rule so it is made once', () =>
    expect(
      linesOf('Necrons', 'Tomb Blades', { 'necrons.tomb-blades.tomb-blade-wargear-2': { 'necrons.tomb-blades.shieldvanes': 1 } }),
    ).toMatchObject({
      sheet: ['Tomb Blade: M 12", Sv 4+, W 2', 'Tomb Blade (Shieldvanes): M 8", Sv 3+, W 2'],
      combat: ['Tomb Blade: M 12", Sv 4+, W 2', 'Tomb Blade (Shieldvanes): M 8", Sv 4+, W 2'],
    }))

  it.each([
    ['Fireknife', ''],
    ['Starscythe', ''],
    ['Sunforge', ', InSv 4+'],
  ])('gives the one Crisis %s Shas’ui with a Shield Drone its Wound on a line of its own', (kind, save) => {
    const unit = `tau-empire.crisis-${kind.toLowerCase()}-battlesuits`
    const lines = [
      `Crisis ${kind} Shas’ui: M 10", Sv 3+, W 4${save}`,
      `Crisis ${kind} Shas’ui (Shield Drone): M 10", Sv 3+, W 5${save}`,
      `Crisis ${kind} Shas’vre: M 10", Sv 3+, W 4${save}`,
    ]
    expect(
      linesOf('au Empire', `Crisis ${kind} Battlesuits`, {
        [`${unit}.crisis-${kind.toLowerCase()}-shasui-wargear`]: { [`${unit}.shield-drone`]: 1 },
      }),
    ).toMatchObject({ sheet: lines, combat: lines })
  })
})
