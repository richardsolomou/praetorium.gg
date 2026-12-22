import { beforeAll, describe, expect, it } from 'vitest'
import type { Datasheet } from '../src/core/datasheet'
import type { RosterPick } from '../src/core/roster'
import { combatUnitTarget } from '../src/core/combatUnit'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { defaultSnapshot } from '../src/shared/combatSnapshots'
import type { LoadedRules } from '../src/shared/rules'
import { vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, pickSheet, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('the lines a VS pick’s bearers of a piece stand on', () => {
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
   * The simulator's Unit lines for a datasheet picked with `options`, and the
   * groups the simulator defends with against shooting, its rules applied. A model named in `omitted` has no count
   * saved, as a mandatory one may not.
   */
  const linesOf = (
    faction: string,
    unit: string,
    options: Record<string, Record<string, number>>,
    models: Record<string, number> = {},
    omitted: readonly string[] = [],
  ) => {
    const catalogueId = loaded.factions.find((book) => book.name.endsWith(faction))!.id
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const entryId = unitNamed(loaded, catalogueId, unit)
    const first = vsFirstPickOf(loaded, list, entryId)!
    const counts = Object.fromEntries(Object.entries({ ...first.models, ...models }).filter(([model]) => !omitted.includes(model)))
    const picks: RosterPick[] = [{ entryId, vs: { ...first, models: counts, options: { ...first.options, ...options } } }]
    const combatant = rosterCombatant(loaded, rules, { ...list, picks, pickIndex: 0 }, undefined, { attachmentChoices: false })!
    const { target, error } = combatUnitTarget(defaultSnapshot(combatant), 'ranged')
    return {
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

  // A VS pick lists its weapons in the order VS Data prints its datasheet's (`unit.weapons`), and each weapon's modes in
  // theirs (`wargear.profiles`), which may differ from its catalogue pick's.
  it.each([
    ['Imperium - Adepta Sororitas', 'Exorcist'],
    ['Imperium - Astra Militarum', 'Primaris Psyker'],
    ['Imperium - Astra Militarum', 'Commissar Yarrick'],
    ['Chaos - Chaos Space Marines', 'Sorcerer on Bike [Legends]'],
  ])('lists a VS pick’s weapons and their modes in the order VS Data prints them (%s %s)', (book, unit) => {
    const catalogueId = bookNamed(loaded, book)
    const list = { catalogueId, detachmentIds: [] }
    const entryId = unitNamed(loaded, catalogueId, unit)
    const definitions = vsDefinitionsOf(loaded)!
    const printed = definitions.get('unit', vsUnitIdOf(loaded, catalogueId, entryId)!)!.data.weapons ?? []
    const pick = { entryId, vs: vsFirstPickOf(loaded, list, entryId)! }
    const combatant = rosterCombatant(loaded, rules, { ...list, picks: [pick], pickIndex: 0 }, undefined, { attachmentChoices: false })!
    const at = (order: readonly string[], id = '') => (order.includes(id) ? order.indexOf(id) : order.length)
    const weapons = combatant.carriers.flatMap((carrier) => carrier.weapons.filter((weapon) => weapon.profileIds?.length))
    const firstFiring = (id: string) => weapons.find((weapon) => weapon.profileIds!.includes(id))!
    const placed = (id: string) => {
      const weapon = firstFiring(id)
      const modes = definitions.get('wargear', weapon.wargear?.[0] ?? '')?.data.profiles ?? []
      return at(printed, weapon.wargear?.[0]) * 100 + at(modes, id)
    }
    const sorted = (values: number[]) => values.toSorted((left, right) => left - right)
    const sheet = combatant.selected.profiles.filter((profile) => profile.type.endsWith('Weapons')).map((profile) => placed(profile.id))
    const carried = combatant.carriers.map((carrier) => carrier.weapons.map((weapon) => at(printed, weapon.wargear?.[0])))
    expect(weapons.map((weapon) => weapon.wargear?.[0]).filter((id) => printed.includes(id ?? ''))).not.toEqual([])
    expect({ sheet, carried }).toEqual({ sheet: sorted(sheet), carried: carried.map(sorted) })
  })

  // VS Data v0.1.23 gives a Legends vehicle or monster's Damaged ability its effect, which BSData's words leave unread.
  it.each([
    ['Astra Militarum', 'Macharius'],
    ['Tyranids', 'Scythed Hierodule'],
  ])('hits with −1 while Damaged as a VS pick of %s %s [Legends]', (book, unit) => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith(book))!.id
    const list = { catalogueId, detachmentIds: [] }
    const entryId = unitNamed(loaded, catalogueId, `${unit} [Legends]`)
    const pick = { entryId, vs: vsFirstPickOf(loaded, list, entryId)! }
    const combatant = rosterCombatant(loaded, rules, { ...list, picks: [pick], pickIndex: 0 }, undefined, { attachmentChoices: false })!
    expect(combatant.rules.find((rule) => rule.name.startsWith('Damaged'))?.reading?.compiled?.choices).toMatchObject([
      { effects: [{ role: 'attacker', phases: ['ranged', 'melee'], options: { hitModifier: -1 } }] },
    ])
  })

  // A VS choice fights as the datasheet's same choice: a weapon it swaps in takes the place of the one it replaces, a model
  // takes the weapons VS Data's model of it carries, and a line VS Data prints for an ability the
  // choice gives up no longer fires.
  it.each([
    [
      'Adeptus Astartes - Space Marines',
      'Scout Bike Squad [Legends]',
      'space-marines.scout-bike-squad.scout-biker-sergeant-bolt-pistol',
      'power-fist',
      [['combat knife'], ['combat knife', 'power fist']],
      [],
    ],
    [
      'Aeldari',
      'Corsair Voidscarred',
      'aeldari.corsair-voidscarred.corsair-voidscarred-wargear',
      'faolchu',
      [
        ['close combat weapon', 'power sword'],
        ['close combat weapon', 'power sword'],
        ['close combat weapon', 'power sword'],
      ],
      [],
    ],
    [
      'Astra Militarum',
      'Sentinel Commander [Crucible]',
      'astra-militarum.sentinel-commander.ability-martial-zealot',
      'dauntless-veteran',
      [['power fist']],
      ['power fist (martial zealot)'],
    ],
  ])('fights a VS choice of %s %s as its datasheet fights it', (book, unit, option, choice, melee, unfired) => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith(book))!.id
    const list = { catalogueId, detachmentIds: [] }
    const entryId = unitNamed(loaded, catalogueId, unit)
    const first = vsFirstPickOf(loaded, list, entryId)!
    const vs = { ...first, options: { ...first.options, [option]: { [option.replace(/[^.]+$/, choice)]: 1 } } }
    const combatant = rosterCombatant(loaded, rules, { ...list, picks: [{ entryId, vs }], pickIndex: 0 }, undefined, {
      attachmentChoices: false,
    })!
    const profiles = combatant.selected.profiles.filter((profile) => profile.type.endsWith('Weapons'))
    const fired = new Set(combatant.carriers.flatMap((carrier) => carrier.weapons.flatMap((weapon) => weapon.profileIds ?? [])))
    const isMelee = (id: string) => profiles.find((profile) => profile.id === id)?.type.startsWith('Melee')
    // The melee weapons each model holds, in VS Data's order of its models.
    expect(
      combatant.carriers.map((carrier) =>
        carrier.weapons
          .filter((weapon) => weapon.profileIds?.some(isMelee))
          .map((weapon) => weapon.name.toLowerCase())
          .toSorted(),
      ),
    ).toEqual(melee)
    expect(profiles.filter((profile) => fired.has(profile.id) && unfired.includes(profile.name.toLowerCase()))).toEqual([])
  })

  it('moves and saves as its sarcophagus says on the line the catalogue renames for it, the save in play left to the rule', () =>
    expect(linesOf('Adepta Sororitas', 'Mortifiers', sarcophagus)).toMatchObject({
      // A VS pick fights on VS Data's line, under VS Data's name.
      combat: ['Mortifiers: M 7", Sv 4+, W 5, InSv 6+'],
      target: ['1: Sv 3+, W 5, InSv 6+'],
    }))

  it('defends a Mortifier apart from one with the sarcophagus', () =>
    expect(linesOf('Adepta Sororitas', 'Mortifiers', sarcophagus, { 'adepta-sororitas.mortifiers.mortifier': 2 })).toMatchObject({
      target: ['1: Sv 4+, W 5, InSv 6+', '1: Sv 3+, W 5, InSv 6+'],
    }))

  const bullgryn = 'astra-militarum.bullgryn-squad'
  const bruteShields = (option: string, count = 1) => ({ [`${bullgryn}.${option}`]: { [`${bullgryn}.brute-shield`]: count } })
  const oneBruteShield = {
    target: ['1: Sv 3+, W 3, InSv 4+', '2: Sv 3+, W 4'],
  }

  it('keeps the Bullgryn holding Slabshields at 4 Wounds beside a Bone ’ead that swaps its own for a Brute Shield', () =>
    expect(linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-bone-ead-slabshield'))).toMatchObject(oneBruteShield))

  it('splits the Bullgryn who swap a Slabshield for a Brute Shield from those who keep theirs', () =>
    expect(linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-slabshield'))).toMatchObject(oneBruteShield))

  it('counts a Bone ’ead whose count the pick leaves out among the Bullgryn keeping their Slabshields', () =>
    expect(
      linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-slabshield'), {}, [`${bullgryn}.bullgryn-bone-ead`]),
    ).toMatchObject({
      ...oneBruteShield,
      combat: ['Bullgryn Squad: M 6", Sv 3+, W 3', 'Bullgryn Squad (Slabshield): M 6", Sv 3+, W 4'],
    }))

  it('gives no Brute Shield to the Bone ’ead keeping its Slabshield once every other Bullgryn swaps', () =>
    expect(linesOf('Astra Militarum', 'Bullgryn Squad', bruteShields('bullgryn-slabshield', 2))).toMatchObject({
      target: ['2: Sv 3+, W 3, InSv 4+', '1: Sv 3+, W 4'],
    }))

  it('moves and saves Shieldvanes’ bearer apart, the save in play left to the rule so it is made once', () =>
    expect(
      linesOf('Necrons', 'Tomb Blades', { 'necrons.tomb-blades.tomb-blade-wargear-2': { 'necrons.tomb-blades.shieldvanes': 1 } }),
    ).toMatchObject({
      combat: ['Tomb Blades: M 12", Sv 4+, W 2', 'Tomb Blades (Shieldvanes): M 8", Sv 4+, W 2'],
      target: ['2: Sv 4+, W 2', '1: Sv 3+, W 2'],
    }))

  const terminators = 'space-marines.terminator-assault-squad'
  const stormShields = (...holders: string[]) =>
    Object.fromEntries(
      holders.map((holder) => [`${terminators}.${holder}-twin-lightning-claws`, { [`${terminators}.storm-shield-and-thunder-hammer`]: 1 }]),
    )

  it('gives the Sergeant’s Storm Shield its Wound alone', () =>
    expect(linesOf('Adeptus Astartes - Space Marines', 'Terminator Assault Squad', stormShields('terminator-sergeant'))).toMatchObject({
      target: ['4: Sv 2+, W 3, InSv 4+', '1: Sv 2+, W 4, InSv 4+'],
    }))

  it('keeps the Sergeant’s Storm Shield Wound beside a Terminator taking one too', () =>
    expect(
      linesOf('Adeptus Astartes - Space Marines', 'Terminator Assault Squad', stormShields('terminator-sergeant', 'terminator')),
    ).toMatchObject({ target: ['3: Sv 2+, W 3, InSv 4+', '2: Sv 2+, W 4, InSv 4+'] }))

  // VS Data prints one line for the Shas'vre and the Shas'ui the pick fields none of, so the drone is the line's every model's.
  it.each([
    [1, 9],
    [2, 10],
  ])('prints %i Shield Drones’ Wounds on a lone Broadside Shas’vre’s sheet', (drones, wounds) => {
    const broadside = 'tau-empire.broadside-battlesuits'
    const options = { [`${broadside}.broadside-shasvre-wargear`]: { [`${broadside}.shield-drone`]: drones } }
    const catalogueId = bookNamed(loaded, "Xenos - T'au Empire")
    const pick = firstPick(loaded, { catalogueId, detachmentIds: [] }, unitNamed(loaded, catalogueId, 'Broadside Battlesuits'))
    const picks = [{ ...pick, vs: { ...pick.vs!, options } }]
    expect(shown(pickSheet(loaded, rules, { catalogueId, detachmentIds: [], picks, pickIndex: 0 })?.profiles)).toEqual([
      `Broadside Battlesuits: M 5", Sv 2+, W ${wounds}`,
    ])
    expect(linesOf('au Empire', 'Broadside Battlesuits', options).target).toEqual([`1: Sv 2+, W ${wounds}`])
  })

  // The Shas'ui's weapon swap splits them before they take the drones, which go one to each as the sheet counts them.
  it('defends each Shas’ui with the Shield Drone the sheet gives it once one swaps its rail rifle', () => {
    const broadside = 'tau-empire.broadside-battlesuits'
    const options = {
      [`${broadside}.broadside-shasui-heavy-rail-rifle`]: { [`${broadside}.high-yield-missile-pods`]: 1 },
      [`${broadside}.broadside-shasui-wargear`]: { [`${broadside}.shield-drone`]: 2 },
    }
    expect(linesOf('au Empire', 'Broadside Battlesuits', options, { [`${broadside}.broadside-shasui`]: 2 })).toMatchObject({
      combat: ['Broadside Battlesuits: M 5", Sv 2+, W 8', 'Broadside Battlesuits (Shield Drone): M 5", Sv 2+, W 9'],
      target: ['1: Sv 2+, W 8', '2: Sv 2+, W 9'],
    })
  })

  it.each([
    ['Fireknife', ''],
    ['Starscythe', ''],
    ['Sunforge', ', InSv 4+'],
  ])('gives the one Crisis %s Shas’ui with a Shield Drone its Wound on a line of its own', (kind, save) => {
    const unit = `tau-empire.crisis-${kind.toLowerCase()}-battlesuits`
    // VS Data prints one line for the unit, which the Shield Drone's bearer leaves for a line of its own.
    const combat = [
      `Crisis ${kind} Battlesuits: M 10", Sv 3+, W 4${save}`,
      `Crisis ${kind} Battlesuits (Shield Drone): M 10", Sv 3+, W 5${save}`,
    ]
    expect(
      linesOf('au Empire', `Crisis ${kind} Battlesuits`, {
        [`${unit}.crisis-${kind.toLowerCase()}-shasui-wargear`]: { [`${unit}.shield-drone`]: 1 },
      }),
    ).toMatchObject({ combat, target: [`2: Sv 3+, W 4${save}`, `1: Sv 3+, W 5${save}`] })
  })
})
