import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { reminderKey, subjectReminder } from '../src/core/reminders'
import { buildUnit, type RosterPick } from '../src/core/roster'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../src/shared/rosterReads'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A Tomb Blade's Shadowloom gives its bearer Stealth, which holds only where every model in the unit has it (#2617).
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('an ability wargear gives its bearer', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let catalogueId: string
  let detachmentIds: string[]
  let entryId: string

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
    catalogueId = [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === 'Xenos - Necrons')!.id
    detachmentIds = [loaded.detachments.get(catalogueId)!.options[0]!.id]
    entryId = pickerUnitsFor(loaded, rules, catalogueId, '').find((unit) => unit.name === 'Tomb Blades')!.id
  })

  /** Whether three Tomb Blades, `looms` of them with a Shadowloom, show Stealth on their card and fight with its cover. */
  const stealthy = (pick: (looms: number) => RosterPick) =>
    [1, 3].map((looms) => {
      const combatant = rosterCombatants(loaded, rules, {
        catalogueId,
        detachmentIds,
        picks: [pick(looms)],
        pickIndices: [0],
        inactivePicks: [],
      })[0]!
      return {
        looms,
        chip: combatant.selected.abilities.some((ability) => ability.name === 'Stealth'),
        cover: combatant.rules.some((rule) => JSON.stringify(rule).includes('"cover":true')),
      }
    })
  const everyModel = [
    { looms: 1, chip: false, cover: false },
    { looms: 3, chip: true, cover: true },
  ]

  it('is the unit’s only where every model bears it, on a VS pick', { timeout: 60_000 }, () => {
    const vs = (looms: number): RosterPick => ({
      entryId,
      vs: {
        models: { 'necrons.tomb-blades.tomb-blade': 3 },
        options: { 'necrons.tomb-blades.tomb-blade-wargear': { 'necrons.tomb-blades.shadowloom': looms } },
      },
    })
    expect(stealthy(vs)).toEqual(everyModel)
  })

  it('is the unit’s only where every model bears it, on a catalogue pick', { timeout: 60_000 }, () => {
    const choice = buildUnit(entryId, loaded.index, 3, undefined, { primaryCatalogueId: catalogueId })!.choices.find((each) =>
      each.options.some((option) => option.name === 'Shadowloom'),
    )!
    const loom = choice.options.find((option) => option.name === 'Shadowloom')!.id
    expect(stealthy((looms) => ({ entryId, models: 3, spreads: { [choice.key]: { [loom]: looms } } }))).toEqual(everyModel)
  })

  // A keyword the wargear gives its bearer is the unit's from any model, as a unit has every keyword any model has: an
  // assault launcher gives its bearer EXPLOSIVES, which the sheet lists among its keywords.
  const explosive = (pick: Omit<RosterPick, 'entryId'>) => {
    const bookId = [...loaded.index.catalogues.values()].find(
      (catalogue) => catalogue.name === 'Imperium - Adeptus Astartes - Dark Angels',
    )!.id
    const unitId = pickerUnitsFor(loaded, rules, bookId, '').find((unit) => unit.name.startsWith('Centurion Assault Squad'))!.id
    return rosterCombatants(loaded, rules, {
      catalogueId: bookId,
      detachmentIds: [loaded.detachments.get(bookId)!.options[0]!.id],
      picks: [{ entryId: unitId, ...pick }],
      pickIndices: [0],
      inactivePicks: [],
    })[0]!.selected.keywords.some((keyword) => keyword.toUpperCase() === 'EXPLOSIVES')
  }

  it('gives the unit a keyword from one bearer of three, on a VS pick', { timeout: 60_000 }, () => {
    const vs = {
      models: {
        'space-marines.centurion-assault-squad.assault-centurion': 2,
        'space-marines.centurion-assault-squad.assault-centurion-sergeant': 1,
      },
      options: {
        'space-marines.centurion-assault-squad.assault-centurion-centurion-bolters': {
          'space-marines.centurion-assault-squad.centurion-assault-launcher': 1,
        },
      },
    }
    expect(explosive({ vs })).toBe(true)
  })

  it('gives the unit a keyword from its bearers, on a catalogue pick', { timeout: 60_000 }, () => {
    expect(explosive({})).toBe(true)
  })

  // Gifted with Infection gives its bearer Deadly Demise, which holds model by model, so one bearer of three keeps it
  // (#3246). The builder no longer offers Tri-lobe Vectors, so this reads a saved pick.
  it('shows a per-model ability on its bearers alone, on a saved VS pick', { timeout: 60_000 }, () => {
    const bookId = [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === 'Chaos - Death Guard')!.id
    const triLobes = [...loaded.index.definitions.values()].find(
      (definition) => definition.name === 'Tri-lobe Vectors [Crucible]' && datasheetIn(loaded, bookId, definition.id),
    )!.id
    const demise = (gifted: number) =>
      rosterCombatants(loaded, rules, {
        catalogueId: bookId,
        detachmentIds: [loaded.detachments.get(bookId)!.options[0]!.id],
        picks: [
          {
            entryId: triLobes,
            vs: {
              models: { 'death-guard.tri-lobe-vectors.tri-lobe-vector': 3 },
              options: {
                'death-guard.tri-lobe-vectors.specialisms': { 'death-guard.tri-lobe-vectors.gifted-with-infection': gifted },
              },
            },
          },
        ],
        pickIndices: [0],
        inactivePicks: [],
      })[0]!.selected.abilities.flatMap((ability) =>
        ability.name.startsWith('Deadly Demise') ? [{ name: ability.name, condition: ability.condition }] : [],
      )
    expect([0, 1].map(demise)).toEqual([[], [{ name: 'Deadly Demise D3', condition: 'on 1 of 3 models' }]])
  })

  // A Captain's Relic Shield prints twice, worded two ways, for one VS Data record: the builder shows it once (#3066),
  // while combat keeps both pieces, whose profiles it finds the bearer by.
  it('shows a held piece printed twice once, while combat keeps both', { timeout: 60_000 }, () => {
    const bookId = [...loaded.index.catalogues.values()].find(
      (catalogue) => catalogue.name === 'Imperium - Adeptus Astartes - Space Marines',
    )!.id
    const captain = pickerUnitsFor(loaded, rules, bookId, '').find((unit) => unit.name === 'Captain')!.id
    const choice = buildUnit(captain, loaded.index, 1, undefined, { primaryCatalogueId: bookId })!.choices.find((each) =>
      each.options.some((option) => option.name.includes('Relic Shield')),
    )!
    const list = {
      catalogueId: bookId,
      detachmentIds: [loaded.detachments.get(bookId)!.options[0]!.id],
      picks: [{ entryId: captain, choices: { [choice.key]: choice.options.find((option) => option.name.includes('Relic Shield'))!.id } }],
    }
    const shields = (abilities: readonly { name: string }[] | undefined) =>
      abilities?.filter((ability) => ability.name === 'Relic Shield').length
    const pick = { ...list, entryId: captain, pickIndex: 0 }
    const sheet = rosterLoadoutDatasheets(loaded, pick, rules).selected
    const unitSheet = rosterDatasheet(loaded, pick, () => rosterDatasheetContext(loaded, pick), false, rules)
    const combatant = rosterCombatants(loaded, rules, { ...list, pickIndices: [0], inactivePicks: [] })[0]!
    // An alert a player saved on either copy before the merge is the shown chip's, so its button opens and replaces it.
    const shown = unitSheet?.abilities.find((ability) => ability.name === 'Relic Shield')
    const savedOn = combatant.selected.abilities.filter((ability) => ability.name === 'Relic Shield').map((ability) => reminderKey(ability))
    expect({
      sheet: shields(sheet?.abilities),
      unitSheet: shields(unitSheet?.abilities),
      combat: shields(combatant.selected.abilities),
      bearers: combatant.rules.filter((rule) => rule.name === 'Relic Shield' && rule.heldBy).length,
      alerts: savedOn.map((key) => shown && subjectReminder([{ key }], shown)?.key),
    }).toEqual({ sheet: 1, unitSheet: 1, combat: 2, bearers: 2, alerts: savedOn })
  })

  // A T'au battlesuit's VS pick with a Marker Drone: Advanced Armour's Feel No Pain, granted by the profile's text and
  // by VS Data's record of it, shows once, and the drone's MARKERLIGHT is a keyword, not a core ability without text.
  it('shows a T’au battlesuit’s granted abilities once and its Marker Drone’s keyword as one', { timeout: 60_000 }, () => {
    const bookId = [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === "Xenos - T'au Empire")!.id
    const units = pickerUnitsFor(loaded, rules, bookId, '')
    const sheetOf = (name: string, unit: string, model: string) => {
      const unitId = units.find((each) => each.name === name)!.id
      const vs = {
        models: { [`tau-empire.${unit}.${model}-shasvre`]: 1, [`tau-empire.${unit}.${model}-shasui`]: 2 },
        options: { [`tau-empire.${unit}.${model}-shasvre-wargear`]: { [`tau-empire.${unit}.marker-drone`]: 1 } },
      }
      const list = {
        catalogueId: bookId,
        detachmentIds: [loaded.detachments.get(bookId)!.options[0]!.id],
        picks: [{ entryId: unitId, vs }],
      }
      const pick = { ...list, entryId: unitId, pickIndex: 0 }
      const sheet = rosterDatasheet(loaded, pick, () => rosterDatasheetContext(loaded, pick), false, rules)!
      return {
        core: sheet.abilities.filter((ability) => ability.kind === 'core').map((ability) => ability.name),
        keywords: (sheet.grantedKeywords ?? []).map(({ keyword }) => keyword),
      }
    }
    expect({
      broadside: sheetOf('Broadside Battlesuits', 'broadside-battlesuits', 'broadside').core,
      starscythe: sheetOf('Crisis Starscythe Battlesuits', 'crisis-starscythe-battlesuits', 'crisis-starscythe'),
    }).toEqual({
      broadside: ['Feel No Pain 4+*'],
      starscythe: { core: ['Deep Strike'], keywords: ['Markerlight'] },
    })
  })
})
