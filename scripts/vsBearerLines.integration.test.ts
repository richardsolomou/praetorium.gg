import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Datasheet } from '../src/core/datasheet'
import type { RosterPick } from '../src/core/roster'
import { combatUnitTarget } from '../src/core/combatUnit'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { buildRosterPick, rosterDatasheetContext, withVsLoadoutTrees } from '../src/shared/rosterDatasheetContext'
import { defaultSnapshot } from '../src/shared/rosterGradeMeasures'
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
  /**
   * The player's and the simulator's Unit lines for a datasheet picked with `options`, the player's bearer saves, and the
   * groups the simulator defends with against shooting, its rules applied. A model named in `omitted` has no count
   * saved, as a mandatory one may not; `catalogue` is what the pick saves for the catalogue to build it by.
   */
  const linesOf = (
    faction: string,
    unit: string,
    options: Record<string, Record<string, number>>,
    models: Record<string, number> = {},
    omitted: readonly string[] = [],
    catalogue: Pick<RosterPick, 'spreads'> = {},
  ) => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) => (loaded.index.catalogues.get(id)?.name ?? '').endsWith(faction))!
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === unit)!
    const first = vsFirstPickOf(loaded, list, entryId)!
    const counts = Object.fromEntries(Object.entries({ ...first.models, ...models }).filter(([model]) => !omitted.includes(model)))
    const picks: RosterPick[] = [{ entryId, ...catalogue, vs: { ...first, models: counts, options: { ...first.options, ...options } } }]
    // The catalogue's sheet of the pick's loadout tree, which #3397's printed reads take (`withVsLoadoutTrees`).
    const context = rosterDatasheetContext(loaded, { ...list, picks, pickIndex: 0 })
    const sheet = datasheetIn(loaded, catalogueId, entryId, context && withVsLoadoutTrees(context))
    const combatant = rosterCombatant(loaded, rules, { ...list, picks, pickIndex: 0 }, undefined, { attachmentChoices: false })!
    const { target, error } = combatUnitTarget(defaultSnapshot(combatant), 'ranged')
    return {
      sheet: shown(sheet?.profiles),
      bearerSaves: sheet?.bearerSaves ?? [],
      combat: shown(combatant.selected.profiles),
      /** The lines the simulator defends on, which the roster assessment prints too. */
      defence: shown(combatant.selected.defence),
      target:
        error ??
        target!.groups.map(
          (group) => `${group.models}: Sv ${group.save}+, W ${group.wounds}${group.invulnerable ? `, InSv ${group.invulnerable}+` : ''}`,
        ),
    }
  }

  const sarcophagus = { 'adepta-sororitas.mortifiers.mortifier-wargear': { 'adepta-sororitas.mortifiers.anchorite-sarcophagus': 1 } }

  // A Legends datasheet's catalogue picks keep to its printed datasheet; its VS pick's lines are read by its own unit.
  it('defends a VS pick of a Legends datasheet on the line VS Data prints for its unit', () =>
    expect(linesOf('Chaos Knights', 'Mutoid Vermin [Legends]', {})).toMatchObject({
      defence: ['Mutoid Vermin: M 8", Sv 7+, W 1'],
      target: ['16: Sv 7+, W 1'],
    }))

  // The simulator resolves a unit's weapons in its sheet's order, against a target whose wounds an earlier weapon can
  // waste; a model takes the first melee weapon it carries, and a weapon its first mode.
  it.each([
    ['Imperium - Adepta Sororitas', 'Exorcist'],
    ['Imperium - Astra Militarum', 'Primaris Psyker'],
    ['Imperium - Astra Militarum', 'Commissar Yarrick'],
    ['Chaos - Chaos Space Marines', 'Sorcerer on Bike [Legends]'],
  ])('fires a VS pick’s weapons in the order its datasheet prints them, as its catalogue pick does (%s %s)', (book, unit) => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) => loaded.index.catalogues.get(id)?.name === book)!
    const list = { catalogueId, detachmentIds: [] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === unit)!
    const named = (name: string) =>
      name
        .replace(/^[^a-z]+/i, '')
        .replace(/\s*[-–]\s+/g, ' - ')
        .toLowerCase()
    const order = (pick: RosterPick) => {
      const combatant = rosterCombatant(loaded, rules, { ...list, picks: [pick], pickIndex: 0 }, undefined, { attachmentChoices: false })!
      const profiles = combatant.selected.profiles.filter((profile) => profile.type.endsWith('Weapons'))
      const nameOf = (id: string) => named(profiles.find((profile) => profile.id === id)?.name ?? id)
      const melee = (id: string) => profiles.find((profile) => profile.id === id)?.type.startsWith('Melee')
      return {
        profiles: profiles.map((profile) => named(profile.name)),
        // Each model's first melee weapon, and each weapon's modes in their order.
        melee: combatant.carriers.map((carrier) => carrier.weapons.find((weapon) => weapon.profileIds?.some(melee))?.name.toLowerCase()),
        modes: combatant.carriers.map((carrier) =>
          carrier.weapons
            .map((weapon) => (weapon.profileIds ?? []).map(nameOf))
            .map((modes) => modes.join(' | '))
            .toSorted((left, right) => left.localeCompare(right)),
        ),
      }
    }
    expect(order({ entryId, vs: vsFirstPickOf(loaded, list, entryId)! })).toEqual(order({ entryId }))
  })

  // Where VS Data names a model, weapon or mode otherwise, or lacks a mode, a model's own print of a weapon, or an ability's
  // combat reading (#184 in richardsolomou/richardsolomou-hedge), a VS pick fights as its catalogue pick still. VS Data
  // v0.1.17 types the Fire Raptor Gunship's Strafing Run and Longstrike's Armour Hunter, so those two now fight on VS Data's
  // readings, which must still match.
  it.each([
    ['Aeldari', 'Corsair Voidscarred'],
    ['Necrons', 'The Silent King'],
    ['au Empire', 'Sun Shark Bomber'],
    ['Deathwatch', 'Aggressor Squad'],
    ['Orks', 'Beast Snagga Boyz'],
    ['Orks', 'Stormboyz'],
    ['Deathwatch', 'Indomitor Kill Team'],
    ['Space Marines', 'Fire Raptor Gunship'],
    ['au Empire', 'Longstrike'],
  ])('fights a VS pick as its catalogue pick where VS Data prints its datasheet otherwise (%s %s)', (book, unit) => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) => loaded.index.catalogues.get(id)?.name.endsWith(book))!
    const list = { catalogueId, detachmentIds: [] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => (loaded.index.definitions.get(id)?.name ?? '').replace(/\s*\[[^\]]*\]$/, '') === unit,
    )!
    const fights = (pick: RosterPick) => {
      const combatant = rosterCombatant(loaded, rules, { ...list, picks: [pick], pickIndex: 0 }, undefined, { attachmentChoices: false })!
      const printing = (id: string) => {
        const profile = combatant.selected.profiles.find((entry) => entry.id === id)
        // A Torrent weapon's skill, which it doesn't roll, either source prints as "-" or "N/A".
        return profile ? [profile.type, ...profile.values.map(({ value }) => value.toLowerCase().replace(/^-$/, 'n/a'))].join('/') : id
      }
      return {
        carriers: combatant.carriers.map((carrier) => [
          carrier.models,
          carrier.weapons.map((weapon) => (weapon.profileIds ?? []).map(printing)),
        ]),
        // What each rule does, as either source names it.
        rules: combatant.rules
          .flatMap((rule) => (rule.reading ? [JSON.stringify(rule.reading)] : []))
          .toSorted((left, right) => left.localeCompare(right)),
      }
    }
    const [vs, catalogue] = [fights({ entryId, vs: vsFirstPickOf(loaded, list, entryId)! }), fights({ entryId })]
    expect(vs.carriers).toEqual(catalogue.carriers)
    // VS Data reads some abilities the catalogue's words don't.
    expect(vs.rules).toEqual(expect.arrayContaining(catalogue.rules))
  })

  // A VS choice fights as the catalogue's same choice: a weapon it swaps in takes the place of the one it replaces, a model
  // VS Data names otherwise follows the catalogue's model of its weapons, and a line VS Data prints for an ability the
  // choice gives up no longer fires.
  it.each([
    [
      'Adeptus Astartes - Space Marines',
      'Scout Bike Squad',
      'space-marines.scout-bike-squad.scout-biker-sergeant-bolt-pistol',
      'power-fist',
      ['power fist', 'combat knife'],
      [],
    ],
    [
      'Aeldari',
      'Corsair Voidscarred',
      'aeldari.corsair-voidscarred.corsair-voidscarred-wargear',
      'faolchu',
      ['power sword', 'power sword', 'power sword'],
      [],
    ],
    [
      'Astra Militarum',
      'Sentinel Commander',
      'astra-militarum.sentinel-commander.ability-martial-zealot',
      'dauntless-veteran',
      ['power fist'],
      ['power fist (martial zealot)'],
    ],
  ])('fights a VS choice of %s %s as the catalogue fights it', (book, unit, option, choice, melee, unfired) => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) => loaded.index.catalogues.get(id)?.name.endsWith(book))!
    const list = { catalogueId, detachmentIds: [] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => (loaded.index.definitions.get(id)?.name ?? '').replace(/\s*\[[^\]]*\]$/, '') === unit,
    )!
    const first = vsFirstPickOf(loaded, list, entryId)!
    const vs = { ...first, options: { ...first.options, [option]: { [option.replace(/[^.]+$/, choice)]: 1 } } }
    const combatant = rosterCombatant(loaded, rules, { ...list, picks: [{ entryId, vs }], pickIndex: 0 }, undefined, {
      attachmentChoices: false,
    })!
    const profiles = combatant.selected.profiles.filter((profile) => profile.type.endsWith('Weapons'))
    const fired = new Set(combatant.carriers.flatMap((carrier) => carrier.weapons.flatMap((weapon) => weapon.profileIds ?? [])))
    const isMelee = (id: string) => profiles.find((profile) => profile.id === id)?.type.startsWith('Melee')
    expect(
      combatant.carriers.flatMap((carrier) => carrier.weapons.find((weapon) => weapon.profileIds?.some(isMelee))?.name.toLowerCase() ?? []),
    ).toEqual(melee)
    expect(profiles.filter((profile) => fired.has(profile.id) && unfired.includes(profile.name.toLowerCase()))).toEqual([])
  })

  it('moves and saves as its sarcophagus says on the line the catalogue renames for it, the save in play left to the rule', () =>
    expect(linesOf('Adepta Sororitas', 'Mortifiers', sarcophagus)).toMatchObject({
      sheet: ['Mortifier w/ sarcophagus: M 7", Sv 3+, W 5, InSv 6+'],
      // A VS pick fights on VS Data's line, under VS Data's name.
      combat: ['Mortifiers: M 7", Sv 4+, W 5, InSv 6+'],
      target: ['1: Sv 3+, W 5, InSv 6+'],
    }))

  it('prints a Mortifier beside one with the sarcophagus on its own line', () =>
    expect(linesOf('Adepta Sororitas', 'Mortifiers', sarcophagus, { 'adepta-sororitas.mortifiers.mortifier': 2 })).toMatchObject({
      sheet: ['Mortifier: M 8", Sv 4+, W 5, InSv 6+', 'Mortifier w/ sarcophagus: M 7", Sv 3+, W 5, InSv 6+'],
      target: ['1: Sv 4+, W 5, InSv 6+', '1: Sv 3+, W 5, InSv 6+'],
    }))

  const bullgryn = 'astra-militarum.bullgryn-squad'
  const bruteShields = (option: string, count = 1) => ({ [`${bullgryn}.${option}`]: { [`${bullgryn}.brute-shield`]: count } })
  const oneBruteShield = {
    sheet: ['Bullgryn (Brute Shield): M 6", Sv 3+, W 3, InSv 4+', 'Bullgryn (Slabshield): M 6", Sv 3+, W 4'],
    bearerSaves: [],
    target: ['1: Sv 3+, W 3, InSv 4+', '2: Sv 3+, W 4'],
  }

  it('keeps the Bullgryn holding Slabshields at 4 Wounds beside a Bone ’ead that swaps its own for a Brute Shield', () =>
    expect(linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-bone-ead-slabshield'))).toMatchObject({
      ...oneBruteShield,
      sheet: ['Bullgryn (Brute shield): M 6", Sv 3+, W 3, InSv 4+', 'Bullgryn (Slabshield): M 6", Sv 3+, W 4'],
    }))

  it('splits the Bullgryn who swap a Slabshield for a Brute Shield from those who keep theirs', () =>
    expect(linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-slabshield'))).toMatchObject(oneBruteShield))

  it('counts a Bone ’ead whose count the pick leaves out among the Bullgryn keeping their Slabshields', () =>
    expect(
      linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-slabshield'), {}, [`${bullgryn}.bullgryn-bone-ead`]),
    ).toMatchObject({
      ...oneBruteShield,
      combat: ['Bullgryn Squad: M 6", Sv 3+, W 3', 'Bullgryn Squad (Slabshield): M 6", Sv 3+, W 4'],
    }))

  it('prints no Brute Shield on the Bone ’ead keeping its Slabshield once every other Bullgryn swaps', () =>
    expect(linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-slabshield', 2))).toMatchObject({
      sheet: ['Bullgryn (Brute Shield): M 6", Sv 3+, W 3, InSv 4+', 'Bullgryn (Slabshield): M 6", Sv 3+, W 4'],
      bearerSaves: [],
      target: ['2: Sv 3+, W 3, InSv 4+', '1: Sv 3+, W 4'],
    }))

  it('gives the Brute Shield’s 4++ to its bearer alone where a retired VS Data reference leaves the catalogue to build the squad', () => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) =>
      (loaded.index.catalogues.get(id)?.name ?? '').endsWith('Astra Militarum'),
    )!
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => loaded.index.definitions.get(id)?.name === 'Bullgryn Squad',
    )!
    // The Bullgryn's own shields, two by default, of which one is swapped.
    const shields = buildRosterPick(loaded, catalogueId, [], { entryId })!.choices.find((choice) =>
      choice.options.some((option) => option.name === 'Slabshield' && option.count === 2),
    )!
    const spread = Object.fromEntries(shields.options.map((option) => [option.id, 1]))
    const retired = { [`${bullgryn}.bullgryn-bone-ead-slabshield`]: { 'astra-militarum.retired-gun': 1 } }
    const { target } = linesOf('Astra Militarum', 'Bullgryn Squad', retired, {}, [], { spreads: { [shields.key]: spread } })
    expect((target as string[]).map((group) => group.replace(/, W \d+/, ''))).toEqual(['2: Sv 3+', '1: Sv 3+, InSv 4+'])
  })

  it('moves and saves Shieldvanes’ bearer apart, the save in play left to the rule so it is made once', () =>
    expect(
      linesOf('Necrons', 'Tomb Blades', { 'necrons.tomb-blades.tomb-blade-wargear-2': { 'necrons.tomb-blades.shieldvanes': 1 } }),
    ).toMatchObject({
      sheet: ['Tomb Blade: M 12", Sv 4+, W 2', 'Tomb Blade (Shieldvanes): M 8", Sv 3+, W 2'],
      combat: ['Tomb Blades: M 12", Sv 4+, W 2', 'Tomb Blades (Shieldvanes): M 8", Sv 4+, W 2'],
      target: ['2: Sv 4+, W 2', '1: Sv 3+, W 2'],
    }))

  const terminators = 'space-marines.terminator-assault-squad'
  const stormShields = (...holders: string[]) =>
    Object.fromEntries(
      holders.map((holder) => [`${terminators}.${holder}-twin-lightning-claws`, { [`${terminators}.storm-shield-and-thunder-hammer`]: 1 }]),
    )
  const terminatorLines = [
    'Assault Terminator w/ Storm Shield: M 5", Sv 2+, W 4, InSv 4+',
    'Assault Terminator w/ Lightning Claws: M 5", Sv 2+, W 3, InSv 4+',
    'Assault Terminator Sergeant w/ Storm Shield: M 5", Sv 2+, W 4, InSv 4+',
  ]

  it('splits none of the lines the catalogue prints for each Assault Terminator loadout by the Sergeant’s Storm Shield', () =>
    expect(linesOf('Adeptus Astartes - Space Marines', 'Terminator Assault Squad', stormShields('terminator-sergeant'))).toMatchObject({
      sheet: terminatorLines,
      target: ['4: Sv 2+, W 3, InSv 4+', '1: Sv 2+, W 4, InSv 4+'],
    }))

  it('keeps the Sergeant’s Storm Shield Wound beside a Terminator taking one too', () =>
    expect(
      linesOf('Adeptus Astartes - Space Marines', 'Terminator Assault Squad', stormShields('terminator-sergeant', 'terminator')),
    ).toMatchObject({ sheet: terminatorLines, target: ['3: Sv 2+, W 3, InSv 4+', '2: Sv 2+, W 4, InSv 4+'] }))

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
    // VS Data prints one line for the unit, which the Shield Drone's bearer leaves for a line of its own.
    const combat = [
      `Crisis ${kind} Battlesuits: M 10", Sv 3+, W 4${save}`,
      `Crisis ${kind} Battlesuits (Shield Drone): M 10", Sv 3+, W 5${save}`,
    ]
    expect(
      linesOf('au Empire', `Crisis ${kind} Battlesuits`, {
        [`${unit}.crisis-${kind.toLowerCase()}-shasui-wargear`]: { [`${unit}.shield-drone`]: 1 },
      }),
    ).toMatchObject({ sheet: lines, combat, target: [`2: Sv 3+, W 4${save}`, `1: Sv 3+, W 5${save}`] })
  })
})
