import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDatasheetContext, withVsLoadoutTrees } from '../src/shared/rosterDatasheetContext'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the wounds a VS pick’s wargear gives its bearers', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('gives a sergeant who takes a storm shield its wound, as it does the Terminators who take one', () => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) =>
      (loaded.index.catalogues.get(id)?.name ?? '').endsWith('Dark Angels'),
    )!
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => loaded.index.definitions.get(id)?.name === 'Terminator Assault Squad',
    )!
    const shield = 'space-marines.terminator-assault-squad.storm-shield-and-thunder-hammer'
    const picks: RosterPick[] = [
      {
        entryId,
        vs: {
          ...vsFirstPickOf(loaded, list, entryId)!,
          options: {
            'space-marines.terminator-assault-squad.terminator-twin-lightning-claws': { [shield]: 4 },
            'space-marines.terminator-assault-squad.terminator-sergeant-twin-lightning-claws': { [shield]: 1 },
          },
        },
      },
    ]
    const wounds = (profiles: { name: string; type: string; values: { name: string; value: string }[] }[] | undefined) =>
      Object.fromEntries(
        (profiles ?? []).flatMap((profile) =>
          profile.type === 'Unit' ? [[profile.name, profile.values.find((value) => value.name === 'W')?.value]] : [],
        ),
      )
    // The catalogue's sheet of the pick's loadout tree, which #3397's printed reads take (`withVsLoadoutTrees`).
    const context = rosterDatasheetContext(loaded, { ...list, picks, pickIndex: 0 })
    const sheet = datasheetIn(loaded, catalogueId, entryId, context && withVsLoadoutTrees(context))
    const combatant = rosterCombatant(loaded, rules, { ...list, picks, pickIndex: 0 }, undefined, { attachmentChoices: false })
    const expected = {
      'Assault Terminator w/ Storm Shield': '4',
      'Assault Terminator w/ Lightning Claws': '3',
      'Assault Terminator Sergeant w/ Storm Shield': '4',
    }
    // The combat sheet is VS Data's one line, which every model's Storm Shield gives its Wound.
    expect([wounds(sheet?.profiles), wounds(combatant?.selected.profiles)]).toEqual([expected, { 'Terminator Assault Squad': '4' }])
  })
})
