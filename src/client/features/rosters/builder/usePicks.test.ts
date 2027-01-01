import { describe, expect, it } from 'vitest'
import { type KeyedPick, unitsByPick } from '../rosterPicks'
import { removedUnit } from './removedUnit'
import {
  batchFits,
  draftModels,
  heldCopies,
  pickEditor,
  requestedUnit,
  settledWarlord,
  unitLimitMessage,
  vsPriceChange,
  vsTakesSpread,
  vsTakesSteps,
  type WargearPress,
} from './usePicks'
import { definitions } from '../../../../core/vsUnit.fixtures'
import { vsFirstFielding, vsUnitRecords } from '../../../../core/vsDataUnit'
import { withHeldVs } from '../../../../core/savedPicks'
import { priceVsRoster } from '../../../../core/vsDataRoster'
import type { VsPick } from '../../../../core/roster'
import { VS_ENHANCEMENT, VS_MODELS } from '../../../../core/unitChoices'
import { grenadierRecords, grenadierSquad, headtakerRecords, headtakers } from '../../../../core/vsCompositions.fixtures'
import { vsDataDefinitions } from '../../../../core/vsDataConstruction'
import { vsPickReadIn } from '../../../../core/vsPickUpgrade'
import { record } from '../../../../core/vsRecord.fixtures'

/** The group a model's heavy weapon is chosen from, and a choice nested under it. */
const group = 'members/heavy-terminator/heavy-weapon'
const nested = `${group}/launcher/ammunition`

type Edit = ReturnType<typeof pickEditor>

/** An editor over a list, and what its edits leave the list holding. */
function editor(initial: KeyedPick[], context: Parameters<typeof pickEditor>[1], nextKey: () => number = () => 1) {
  let picks = initial
  const edit = pickEditor((update) => (picks = typeof update === 'function' ? update(picks) : update), context, nextKey)
  return { edit, picks: () => picks }
}

/** What one edit leaves the list holding. */
function edited(spreads: Record<string, Record<string, number>>, run: (edit: Edit) => void) {
  const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'imperium', spreads }], { catalogueId: 'imperium', units: [] })
  run(edit)
  return picks()[0]
}

function harness(models = 3) {
  const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'imperium' }], {
    catalogueId: 'imperium',
    units: [
      {
        size: { models, min: 1, max: 6 },
        toggles: [],
        choices: [
          {
            key: 'weapons',
            options: [
              { id: 'blaster', count: 3 },
              { id: 'carbine', count: 0 },
            ],
          },
        ],
      },
    ],
  })
  return { edit, pick: () => picks()[0] }
}

describe('a unit two entry IDs name', () => {
  const listedAs = new Map([['headtakers-2', 'headtakers']])
  const limits = new Map([
    ['headtakers', 3],
    ['headtakers-2', 3],
  ])
  const pick = (key: number, entryId: string): KeyedPick => ({ key, entryId, catalogueId: 'space-wolves' })
  const mixed = [pick(0, 'headtakers'), pick(1, 'headtakers-2'), pick(2, 'headtakers')]
  const context = { catalogueId: 'space-wolves', units: [], limits, listedAs }

  it('holds as many copies under each ID as the list holds of the unit', () => {
    expect(heldCopies([...mixed, pick(3, 'hounds')], listedAs)).toEqual({ headtakers: 3, 'headtakers-2': 3, hounds: 1 })
  })

  it.each(['headtakers', 'headtakers-2'])('refuses a copy past its limit added as %s', (entryId) => {
    const { edit, picks } = editor(mixed, context)
    edit.add(entryId)
    expect(picks()).toEqual(mixed)
  })

  it('refuses to duplicate either copy past its limit, and duplicates one within it', () => {
    const full = editor(mixed, context)
    full.edit.duplicate(1)
    const two = editor(mixed.slice(0, 2), context, () => 9)
    two.edit.duplicate(1)
    expect([full.picks(), two.picks().map((held) => held.entryId)]).toEqual([mixed, ['headtakers', 'headtakers-2', 'headtakers-2']])
  })

  it('counts a saved loadout’s copies against the limit under either ID', () => {
    const batch = [{ entryId: 'headtakers-2' }, { entryId: 'headtakers' }]
    const held = (count: number) => heldCopies(mixed.slice(0, count), listedAs)
    expect([batchFits(batch, held(1), limits, [], listedAs), batchFits(batch, held(2), limits, [], listedAs)]).toEqual([true, false])
  })
})

it('keeps a resized unit on the datasheet its saved one was split into', () => {
  const lances = 'adeptus-custodes.venatari-with-verutum-lances'
  const destroyers = 'adeptus-custodes.venatari-with-kinetic-destroyers'
  const split = vsDataDefinitions({
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      unit: { [destroyers]: record('Venatari', { faction: 'adeptus-custodes', sizes: [3] }) },
      model: { [`${destroyers}.venatari`]: record('Venatari', { unit: destroyers, min: 3, max: 3, wargear: {} }) },
    },
  })
  const vs = {
    models: { [`${lances}.venatari`]: 6 },
    options: { [`${lances}.venatari-custodian-venatari-lance`]: { [`${lances}.kinetic-destroyer-and-tarsis-buckler`]: 6 } },
  }
  const { edit, picks } = editor([{ key: 0, entryId: 'venatari', vs }], {
    catalogueId: 'custodes',
    units: [{ size: { models: 6, min: 3, max: 3 }, toggles: [], choices: [], vs: vsUnitRecords(split, destroyers)! }],
  })
  edit.resize(0, (models) => models - 1)
  expect(vsPickReadIn(split, lances, picks()[0]!.vs!)).toEqual({
    unit: destroyers,
    vs: { models: { [`${destroyers}.venatari`]: 3 }, options: {} },
  })
})

describe('consecutive counter presses', () => {
  it('resizes from the current equipment and removes remembered inactive compositions', () => {
    const { edit, picks } = editor(
      [
        {
          key: 0,
          entryId: 'squad',
          models: 3,
          choices: { composition: 'three', banner: 'vexilla' },
          spreads: {
            'composition/two/weapons': { spear: 0, axe: 2 },
            'composition/three/weapons': { spear: 1, axe: 2 },
            banner: { vexilla: 1 },
          },
        },
      ],
      {
        catalogueId: 'cat',
        units: [
          {
            size: { models: 3, min: 2, max: 3, options: [2, 3] },
            toggles: [],
            choices: [
              {
                key: 'composition',
                name: 'Unit Composition',
                options: [
                  { id: 'two', count: 0 },
                  { id: 'three', count: 1 },
                ],
              },
              {
                key: 'composition/three/weapons',
                options: [
                  { id: 'spear', count: 1 },
                  { id: 'axe', count: 2 },
                ],
              },
            ],
          },
        ],
      },
    )
    edit.resize(0, () => 2)
    expect(picks()[0]).toMatchObject({
      models: 2,
      choices: { banner: 'vexilla' },
      spreads: { 'composition/three/weapons': { spear: 1, axe: 2 }, banner: { vexilla: 1 } },
    })
    expect(picks()[0]?.spreads).not.toHaveProperty('composition/two/weapons')
    expect(picks()[0]?.choices).not.toHaveProperty('composition')
  })
  it('moves a bundled weapon pick to its counterpart at the new size', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'pack', choices: { bundles: 'one-seven' } }], {
      catalogueId: 'imperium',
      units: [
        {
          size: { models: 10, min: 10, max: 20, options: [10, 20] },
          toggles: [],
          choices: [
            {
              key: 'bundles',
              bundlesModels: true,
              bundleBySize: { 10: 'one-seven', 20: 'one-sixteen' },
              options: [{ id: 'one-seven', count: 1 }],
            },
          ],
        },
      ],
    })
    edit.resize(0, () => 20)
    expect(picks()[0]?.choices).toEqual({ bundles: 'one-sixteen' })
  })
  it('saves the shown counts a press leaves alone when the group has no saved spread yet', () => {
    const { edit, pick } = harness()
    edit.spread(0, 'weapons', (counts) => ({ carbine: (counts.carbine ?? 0) + 1 }))
    expect(pick()?.spreads?.weapons).toEqual({ blaster: 3, carbine: 1 })
  })

  it('applies each spread press to the counts the pick already holds', () => {
    const { edit, pick } = harness()
    const moveToCarbine = (counts: Record<string, number>) => ({
      blaster: (counts.blaster ?? 0) - 1,
      carbine: (counts.carbine ?? 0) + 1,
    })

    edit.spread(0, 'weapons', moveToCarbine)
    edit.spread(0, 'weapons', moveToCarbine)

    expect(pick()?.spreads?.weapons).toEqual({ blaster: 1, carbine: 2 })
  })

  it('applies each size press to the model count the pick already holds', () => {
    const { edit, pick } = harness()

    edit.resize(0, (models) => models + 1)
    edit.resize(0, (models) => models + 1)

    expect(pick()?.models).toBe(5)
    edit.resize(0, (models) => models + 10)
    expect(pick()?.models).toBe(6)
  })

  it('leaves the pick unchanged when a spread press cannot act', () => {
    const { edit, pick } = harness()

    edit.spread(0, 'weapons', () => null)

    expect(pick()?.spreads).toBeUndefined()
  })
})

describe('resizing a squad with saved model counts', () => {
  type Unit = NonNullable<Parameters<typeof pickEditor>[1]['units'][number]>
  const member = (choiceKey: string) => ({ choiceKey })
  const resized = (unit: Unit, spreads: KeyedPick['spreads'], step: (models: number) => number, presses = 1) => {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'cat', models: unit.size.models, spreads }], {
      catalogueId: 'cat',
      units: [unit],
    })
    for (let press = 0; press < presses; press++) edit.resize(0, step)
    return picks()[0]
  }
  const eradicators: Unit = {
    size: { models: 3, min: 3, max: 6 },
    toggles: [],
    choices: [
      {
        key: 'eradicators',
        options: [
          { id: 'rifle', count: 1, default: true },
          { id: 'multi', count: 1 },
        ],
      },
    ],
    models: [{ members: [member('eradicators'), member('eradicators')] }],
  }
  const marines: Unit = {
    size: { models: 10, min: 5, max: 10 },
    toggles: [],
    choices: [
      {
        key: 'marines',
        options: [
          { id: 'bubotic', count: 4 },
          { id: 'heavy', count: 1 },
          { id: 'boltgun', count: 2, default: true },
          { id: 'spewer', count: 1 },
        ],
      },
      { key: 'marines/special', optional: true, options: [{ id: 'melta', count: 1 }] },
    ],
    models: [{ members: [member('marines'), member('marines/special')] }],
  }
  const saved = (unit: Unit) =>
    Object.fromEntries(
      unit.choices.map((choice) => [choice.key, Object.fromEntries(choice.options.map((option) => [option.id, option.count]))]),
    )

  it('grows the saved counts into the default loadout', () => {
    expect(resized(eradicators, saved(eradicators), () => 6)?.spreads?.eradicators).toEqual({ rifle: 4, multi: 1 })
  })

  it('folds consecutive size presses against the counts the unit was built with', () => {
    expect(resized(eradicators, saved(eradicators), (models) => models + 1, 3)?.spreads?.eradicators).toEqual({ rifle: 4, multi: 1 })
  })

  it('rebases saved counts that disagree with the build on what the build shows', () => {
    expect(resized(eradicators, { eradicators: { rifle: 0, multi: 1 } }, () => 4)?.spreads?.eradicators).toEqual({ rifle: 2, multi: 1 })
  })

  it('shrinks out of the default loadout before the player’s picks', () => {
    expect(resized(marines, saved(marines), () => 8)?.spreads?.marines).toEqual({ bubotic: 4, heavy: 1, boltgun: 0, spewer: 1 })
  })

  it('shrinks the largest remaining loadout once the default is gone', () => {
    expect(resized(marines, saved(marines), () => 5)?.spreads?.marines).toEqual({ bubotic: 1, heavy: 1, boltgun: 0, spewer: 1 })
  })

  it('keeps specialists filed under the squad while it can shrink without them', () => {
    expect(resized(marines, saved(marines), () => 5)?.spreads?.['marines/special']).toEqual({ melta: 1 })
  })

  it('removes specialists filed under the squad once nothing else is left', () => {
    const crowded: Unit = {
      ...marines,
      size: { models: 3, min: 1, max: 10 },
      choices: [
        { key: 'marines', options: [{ id: 'boltgun', count: 1, default: true }] },
        { key: 'marines/special', optional: true, options: [{ id: 'melta', count: 1 }] },
      ],
    }
    expect(resized(crowded, saved(crowded), () => 1)?.spreads).toEqual({ marines: { boltgun: 0 }, 'marines/special': { melta: 0 } })
  })

  it('leaves a squad without saved counts to the build', () => {
    expect(resized(eradicators, undefined, () => 6)?.spreads).toBeUndefined()
  })
})

describe('datasheet roster caps', () => {
  const editWithLimit = (limit: number | null, initial: number) => {
    let nextKey = initial
    const { edit, picks } = editor(
      Array.from({ length: initial }, (_, key) => ({ key, entryId: 'squad', catalogueId: 'imperium' })),
      { catalogueId: 'imperium', units: [], limits: new Map([['squad', limit]]) },
      () => nextKey++,
    )
    return { edit, count: () => picks().length }
  }

  it('adds the first and final allowed copies', () => {
    const { edit, count } = editWithLimit(2, 0)
    edit.add('squad')
    edit.add('squad')
    expect(count()).toBe(2)
  })

  it('rejects an add and duplicate at the cap', () => {
    const { edit, count } = editWithLimit(2, 2)
    edit.add('squad')
    edit.duplicate(0)
    expect(count()).toBe(2)
  })

  it('allows an uncapped datasheet', () => {
    const { edit, count } = editWithLimit(null, 2)
    edit.duplicate(0)
    expect(count()).toBe(3)
  })

  it('rejects a saved loadout at the cap', () => {
    const { edit, count } = editWithLimit(2, 2)
    edit.apply([{ entryId: 'squad', catalogueId: 'imperium' }])
    expect(count()).toBe(2)
  })
})

describe('applying a saved loadout', () => {
  const applied = (
    loadout: Parameters<ReturnType<typeof pickEditor>['apply']>[0],
    limits: ReadonlyMap<string, number | null> = new Map([['squad', null]]),
  ) => {
    let next = 1
    const { edit, picks } = editor(
      [{ key: 0, entryId: 'captain', catalogueId: 'imperium' }],
      { catalogueId: 'imperium', units: [], limits },
      () => next++,
    )
    edit.apply(loadout)
    return picks().slice(1)
  }
  const attached = [
    { entryId: 'squad', catalogueId: 'imperium' },
    { entryId: 'lieutenant', catalogueId: 'imperium', attachedTo: 0 },
    { entryId: 'ancient', catalogueId: 'imperium', attachedTo: 1 },
  ]
  const unlimited = new Map<string, number | null>([
    ['squad', null],
    ['lieutenant', null],
    ['ancient', null],
  ])

  it('adds the configured unit with its wargear', () => {
    expect(applied([{ entryId: 'squad', catalogueId: 'imperium', models: 10, choices: { weapon: 'plasma' } }])[0]).toEqual({
      key: 1,
      entryId: 'squad',
      catalogueId: 'imperium',
      models: 10,
      choices: { weapon: 'plasma' },
      attachedTo: undefined,
    })
  })

  it('keeps the saved nickname', () => {
    expect(applied([{ entryId: 'squad', catalogueId: 'imperium', nickname: 'Tesla Wall' }])[0]?.nickname).toBe('Tesla Wall')
  })

  it('never joins its own unit to the unit at the saved attachment position', () => {
    expect(applied([{ entryId: 'squad', catalogueId: 'imperium', attachedTo: 0 }])[0]?.attachedTo).toBeUndefined()
  })

  it('joins each attached unit to the new unit it was saved against', () => {
    expect(applied(attached, unlimited).map((pick) => pick.attachedTo)).toEqual([undefined, 1, 2])
  })

  it('adds nothing of a group when one of its units is at its cap', () => {
    expect(applied(attached, new Map([...unlimited, ['ancient', 0]]))).toEqual([])
  })
})

/**
 * The same group can be answered as one chosen option or as a spread of counts, and
 * only one of those is a choice. Clearing the choice alone left the count behind,
 * which put the option straight back: the button emptied the group and the group
 * refilled itself, so nothing on screen moved.
 */
describe('clearing a choice', () => {
  it('empties the counts recorded for that group, not only the chosen option', () => {
    expect(edited({ [group]: { launcher: 1 } }, (edit) => edit.choose(0, group, ''))?.spreads).toEqual({})
  })

  it('empties what was recorded under the group’s own options', () => {
    expect(edited({ [group]: { launcher: 1 }, [nested]: { krak: 1 } }, (edit) => edit.choose(0, group, ''))?.spreads).toEqual({})
  })

  it('leaves another group alone', () => {
    const spreads = { [group]: { launcher: 1 }, members: { terminator: 4 } }

    expect(edited(spreads, (edit) => edit.choose(0, group, ''))?.spreads).toEqual({ members: { terminator: 4 } })
  })
})

/** Spreads apply after choices, so a group saved both ways silently ignored the option chosen. */
describe('answering a group one way', () => {
  it('drops the group’s counts when an option is chosen', () => {
    expect(edited({ [group]: { launcher: 2, cannon: 0 } }, (edit) => edit.choose(0, group, 'cannon'))?.spreads).toEqual({})
  })

  it('keeps the selections remembered under the group’s options when an option is chosen', () => {
    const spreads = { [group]: { launcher: 1 }, [nested]: { krak: 1 } }

    expect(edited(spreads, (edit) => edit.choose(0, group, 'launcher'))?.spreads).toEqual({ [nested]: { krak: 1 } })
  })

  it('drops the chosen option when the group is counted instead', () => {
    const { edit, pick } = harness()
    edit.choose(0, 'weapons', 'blaster')
    edit.spread(0, 'weapons', () => ({ blaster: 2, carbine: 1 }))
    expect(pick()?.choices).toEqual({})
  })

  it('keeps choices for other groups when a group is counted', () => {
    const { edit, pick } = harness()
    edit.choose(0, 'banner', 'vexilla')
    edit.spread(0, 'weapons', () => ({ blaster: 2, carbine: 1 }))
    expect(pick()?.choices).toEqual({ banner: 'vexilla' })
  })
})

describe('a unit a reference page asks the builder to add', () => {
  const limits = new Map<string, number | null>([
    ['squad', 3],
    ['tank', null],
  ])

  it('waits until the roster has its limits', () => {
    expect(requestedUnit('squad', 0, null)).toEqual({ kind: 'pending' })
  })

  it('is added while the roster has room for another copy', () => {
    expect(requestedUnit('squad', 2, limits)).toEqual({ kind: 'add' })
  })

  it('is added when nothing limits its copies', () => {
    expect(requestedUnit('tank', 9, limits)).toEqual({ kind: 'add' })
  })

  it('is refused with the picker’s reason when the roster holds its limit', () => {
    expect(requestedUnit('squad', 3, limits)).toEqual({
      kind: 'refused',
      reason: 'limit',
      message: 'Limit reached: 3 of 3 permitted copies in the roster.',
    })
  })

  it('is refused when the roster’s book does not offer it', () => {
    expect(requestedUnit('stranger', 0, limits)).toMatchObject({ kind: 'refused', reason: 'not_offered' })
  })
})

it('explains a requested unit blocked by current construction prerequisites', () => {
  const limits = new Map([['ally', 0]])
  expect(requestedUnit('ally', 0, limits)).toEqual({
    kind: 'refused',
    reason: 'limit',
    message: 'No copies available with the current detachments and prerequisite units.',
  })
})

it('names the unit that unlocks a datasheet the roster cannot take yet', () => {
  expect(unitLimitMessage('ally', 0, new Map([['ally', 0]]), new Map([['ally', 'Khorne Battleline']]))).toBe(
    'Add a Khorne Battleline unit to the roster first.',
  )
})

it('explains a copy of a unit the roster’s army no longer offers', () => {
  expect(unitLimitMessage('stranger', 1, new Map([['squad', 3]]))).toBe('This roster’s army does not include that unit.')
})

describe('unit nicknames and notes', () => {
  function annotated(run: (edit: Edit) => void) {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'imperium', nickname: 'Alpha', note: 'Hold home.' }], {
      catalogueId: 'imperium',
      units: [],
      limits: new Map([['squad', null]]),
    })
    run(edit)
    return picks()
  }

  it('renames one unit', () => {
    expect(annotated((edit) => edit.annotate(0, 'nickname', 'Bravo'))[0]?.nickname).toBe('Bravo')
  })

  it('removes a note the player emptied', () => {
    expect(annotated((edit) => edit.annotate(0, 'note', '  '))[0]).not.toHaveProperty('note')
  })

  it('duplicates a unit without its nickname or note', () => {
    expect(annotated((edit) => edit.duplicate(0))[1]).toEqual({ key: 1, entryId: 'squad', catalogueId: 'imperium' })
  })
})

describe('a VS pick its unit is built from the catalogue for', () => {
  // As a device holding VS Data older than the pick's builds it: newer VS Data would read the `vs` over the edit.
  const vs = { models: { 'castellum-stronghold': 1 }, options: { 'castellum-stronghold-weapons': { 'twin-icarus-missiles': 1 } } }
  function editedStale(run: (edit: Edit) => void, repricing: Parameters<typeof pickEditor>[1]['repricing'] = false) {
    const { edit, picks } = editor([{ key: 0, entryId: 'stronghold', catalogueId: 'imperium', vs }], {
      catalogueId: 'imperium',
      repricing,
      units: [
        {
          size: { models: 1, min: 1, max: 1 },
          toggles: [],
          choices: [
            {
              key: 'weapons',
              options: [
                { id: 'missiles', count: 1 },
                { id: 'battle-cannon', count: 0 },
              ],
            },
          ],
        },
      ],
    })
    run(edit)
    return picks()[0]
  }

  it('saves a loadout edit as its catalogue choices alone', () => {
    expect(editedStale((edit) => edit.choose(0, 'weapons', 'battle-cannon'))).toEqual({
      key: 0,
      entryId: 'stronghold',
      catalogueId: 'imperium',
      choices: { weapons: 'battle-cannon' },
    })
  })

  it('keeps its `vs` through an edit that leaves its loadout alone', () => {
    expect(editedStale((edit) => edit.annotate(0, 'nickname', 'Bastion'))?.vs).toEqual(vs)
  })

  // The unit may be the last price's placeholder for a pick a reselect has since given a `vs` VS Data reads.
  it('keeps its `vs` through a loadout edit while the list reprices from picks it does not know', () => {
    expect(editedStale((edit) => edit.choose(0, 'weapons', 'battle-cannon'), true)?.vs).toEqual(vs)
  })

  it('keeps its `vs` through a loadout edit while the list reprices, its unit priced before a reselect wrote that `vs`', () => {
    expect(
      editedStale((edit) => edit.choose(0, 'weapons', 'battle-cannon'), [{ entryId: 'stronghold', catalogueId: 'imperium' }])?.vs,
    ).toEqual(vs)
  })

  // Another pick's reprice says nothing about this one: its unit was built from this very `vs`, which VS Data here can't read.
  it('saves a loadout edit as its catalogue choices while the list reprices, its unit priced from it as it stands', () => {
    expect(
      editedStale((edit) => edit.choose(0, 'weapons', 'battle-cannon'), [{ entryId: 'stronghold', catalogueId: 'imperium', vs }]),
    ).toEqual({ key: 0, entryId: 'stronghold', catalogueId: 'imperium', choices: { weapons: 'battle-cannon' } })
  })
})

describe('where units start', () => {
  function embarked(run: (edit: Edit) => void, start: Partial<KeyedPick>[] = [{}, {}, {}]) {
    const { edit, picks } = editor(
      [
        { key: 10, entryId: 'squad', catalogueId: 'imperium', ...start[0] },
        { key: 11, entryId: 'captain', catalogueId: 'imperium', ...start[1] },
        { key: 12, entryId: 'rhino', catalogueId: 'imperium', ...start[2] },
      ],
      { catalogueId: 'imperium', units: [], limits: new Map([['squad', null]]) },
      () => 13,
    )
    run(edit)
    return picks()
  }

  it('starts a unit in one place at a time', () => {
    const boarded = embarked((edit) => edit.startIn(10, { embarkedIn: 12 }), [{ startsIn: 'deep-strike' }])[0]
    const reserved = embarked((edit) => edit.startIn(10, { startsIn: 'deep-strike' }), [{ embarkedIn: 12 }])[0]
    expect([boarded, reserved].map((pick) => [pick?.embarkedIn, pick?.startsIn])).toEqual([
      [12, undefined],
      [undefined, 'deep-strike'],
    ])
  })

  it('puts a unit back on the battlefield', () => {
    expect(embarked((edit) => edit.startIn(10, {}), [{ embarkedIn: 12 }])[0]).not.toHaveProperty('embarkedIn')
  })

  it('leaves passengers on the battlefield when their transport is removed', () => {
    expect(embarked((edit) => edit.drop(2), [{ embarkedIn: 12 }])[0]).not.toHaveProperty('embarkedIn')
  })

  it('puts a removed transport back in its place with its passengers, but not one since attached elsewhere', () => {
    const { edit, picks } = editor(
      [
        { key: 10, entryId: 'squad', catalogueId: 'imperium', embarkedIn: 12 },
        { key: 11, entryId: 'captain', catalogueId: 'imperium', embarkedIn: 12 },
        { key: 12, entryId: 'rhino', catalogueId: 'imperium' },
        { key: 13, entryId: 'guard', catalogueId: 'imperium' },
      ],
      { catalogueId: 'imperium', units: [] },
    )
    const removed = removedUnit(picks(), 2)!
    edit.drop(2)
    edit.join(1, 13)
    edit.restore(removed, false)
    expect(picks().map(({ key, embarkedIn, attachedTo }) => ({ key, embarkedIn, attachedTo }))).toEqual([
      { key: 10, embarkedIn: 12, attachedTo: undefined },
      { key: 11, embarkedIn: undefined, attachedTo: 13 },
      { key: 12, embarkedIn: undefined, attachedTo: undefined },
      { key: 13, embarkedIn: undefined, attachedTo: undefined },
    ])
  })

  it('puts a removed Warlord back wearing the crown the list passed on when it left', () => {
    const { edit, picks } = editor(
      [
        { key: 20, entryId: 'squad', catalogueId: 'imperium', attachedTo: 21, toggles: { warlord: 1 } },
        { key: 21, entryId: 'guard', catalogueId: 'imperium' },
        { key: 22, entryId: 'captain', catalogueId: 'imperium' },
      ],
      {
        catalogueId: 'imperium',
        units: [undefined, { size: { models: 1, min: 1, max: 1 }, toggles: [{ key: 'warlord', name: 'Warlord' }], choices: [] }],
      },
    )
    const removed = removedUnit(picks(), 0)!
    edit.drop(0)
    edit.warlord(1, 'warlord', true)
    edit.restore(removed, true)
    expect(picks().map(({ key, attachedTo, toggles }) => ({ key, attachedTo, warlord: toggles?.warlord }))).toEqual([
      { key: 20, attachedTo: 21, warlord: 1 },
      { key: 21, attachedTo: undefined, warlord: undefined },
      { key: 22, attachedTo: undefined, warlord: 0 },
    ])
  })

  it('puts several units back on the battlefield at once', () => {
    const picks = embarked((edit) => edit.putBack([10, 11]), [{ embarkedIn: 12 }, { startsIn: 'strategic-reserves' }])
    expect(picks.map((pick) => pick.embarkedIn ?? pick.startsIn)).toEqual([undefined, undefined, undefined])
  })

  it('duplicates a unit without its planned start', () => {
    expect(embarked((edit) => edit.duplicate(0), [{ embarkedIn: 12 }])[1]).not.toHaveProperty('embarkedIn')
    expect(embarked((edit) => edit.duplicate(0), [{ startsIn: 'deep-strike' }])[1]).not.toHaveProperty('startsIn')
  })

  it('leaves a character’s planned start to the unit it joins', () => {
    expect(embarked((edit) => edit.join(1, 10), [{}, { startsIn: 'deep-strike' }])[1]).not.toHaveProperty('startsIn')
  })

  it('leaves a planned start to the unit a newly added character joins', () => {
    expect(embarked((edit) => edit.add('squad', { joinedBy: 11 }), [{}, { embarkedIn: 12 }])[1]).not.toHaveProperty('embarkedIn')
  })
})

describe('adding a unit to attach', () => {
  function added(limits: Map<string, number | null>, run: (edit: Edit) => void) {
    const { edit, picks } = editor(
      [
        { key: 0, entryId: 'squad', catalogueId: 'cat' },
        { key: 1, entryId: 'captain', catalogueId: 'cat' },
      ],
      { catalogueId: 'cat', units: [], limits },
      () => 2,
    )
    run(edit)
    return picks()
  }
  const open = new Map<string, number | null>([
    ['captain', null],
    ['squad', null],
  ])

  it('adds a new leader already joined to the chosen unit', () => {
    expect(added(open, (edit) => edit.add('captain', { joins: 0 })).at(-1)).toEqual({
      key: 2,
      entryId: 'captain',
      catalogueId: 'cat',
      attachedTo: 0,
    })
  })

  it('joins the chosen character to a newly added bodyguard', () => {
    expect(added(open, (edit) => edit.add('squad', { joinedBy: 1 }))[1]?.attachedTo).toBe(2)
  })

  it('adds nothing when the copy limit is reached', () => {
    expect(added(new Map([['captain', 1]]), (edit) => edit.add('captain', { joins: 0 }))).toHaveLength(2)
  })

  it('adds nothing when the chosen unit has left the roster', () => {
    expect(added(open, (edit) => edit.add('captain', { joins: 9 }))).toHaveLength(2)
  })
})

describe('the one Warlord', () => {
  const character = (selected = false, required = false) => ({
    toggles: [{ key: 'warlord', name: 'Warlord', selected, ...(required ? { required } : {}) }],
  })
  const squad = { toggles: [] }
  const picks = (...keys: number[]) => keys.map((key) => ({ key, entryId: `unit-${key}` }))

  it('is the eligible unit added first, wherever it sits in the list', () => {
    expect(settledWarlord(picks(4, 2, 7), [character(), squad, character()], true)).toEqual({ index: 0, toggle: 'warlord' })
    expect(settledWarlord(picks(4, 1, 7), [character(), character(), squad], true)).toEqual({ index: 1, toggle: 'warlord' })
  })

  it('is not chosen while the list already has one', () => {
    expect(settledWarlord(picks(0, 1), [character(), character(true)], true)).toBeNull()
  })

  it('is not chosen when no unit can be Warlord', () => {
    expect(settledWarlord(picks(0, 1), [squad, squad], true)).toBeNull()
  })

  it('stays away once the player removes it', () => {
    expect(settledWarlord(picks(0, 1), [character(), character()], false)).toBeNull()
  })

  it('goes to a unit that must be Warlord, from the one already crowned', () => {
    const required = { toggles: [{ key: 'captain', kind: 'warlord' as const, name: 'Commander', selected: false, required: true }] }
    expect(settledWarlord(picks(0, 1), [character(true), required], false)).toEqual({ index: 1, toggle: 'captain' })
  })

  it('stays with a unit that must be Warlord when another claims it', () => {
    expect(settledWarlord(picks(0, 1), [character(false, true), character(true)], false)).toEqual({ index: 0, toggle: 'warlord' })
  })

  it('keeps the first of two crowns', () => {
    expect(settledWarlord(picks(3, 1), [character(true), character(true)], false)).toEqual({ index: 1, toggle: 'warlord' })
  })
})

describe('a VS Data pick', () => {
  const records = vsUnitRecords(definitions, 'host.squad')!
  const { unit: _unit, ...fielded } = vsFirstFielding(definitions, 'host.squad')
  const squad = { models: fielded.models ?? {}, options: fielded.options ?? {} }
  const unit = { size: { models: 5, min: 5, max: 10, options: [5, 10] }, toggles: [], choices: [], vs: records }
  const vsEditor = (vs = squad) => editor([{ key: 0, entryId: 'squad', catalogueId: 'host', vs }], { catalogueId: 'host', units: [unit] })

  it('starts as VS Data first fields it, where the builder fields its datasheet by VS Data', () => {
    const { edit, picks } = editor([], {
      catalogueId: 'host',
      units: [],
      limits: new Map([['squad', null]]),
      firstPicks: new Map([['squad', squad]]),
    })
    edit.add('squad')
    expect(picks()[0]?.vs).toBe(squad)
  })

  it('resizes to its next listed size', () => {
    const { edit, picks } = vsEditor()
    edit.resize(0, (models) => models + 1)
    expect(picks()[0]?.vs?.models['host.squad.trooper']).toBe(9)
  })

  it('fields the size its VS Data holds, not the catalogue size saved beside it', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'host', models: 5, vs: squad }], {
      catalogueId: 'host',
      units: [unit],
    })
    edit.resize(0, (models) => models + 1)
    expect(draftModels(picks()[0]!, unit)).toBe(10)
  })

  it('refuses a press its caps do not allow', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'host', vs: squad }], {
      catalogueId: 'host',
      units: [{ ...unit, choices: [{ key: 'host.squad.trooper-rifle', options: [{ id: 'host.cannon', count: 0 }] }] }],
    })
    edit.spread(0, 'host.squad.trooper-rifle', () => ({ 'host.cannon': 2 }))
    expect(picks()[0]?.vs).toBe(squad)
  })

  it('keeps its upgrade when the Enhancement choice is cleared', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'captain', catalogueId: 'host', vs: { ...squad, enhancement: 'drill' } }], {
      catalogueId: 'host',
      units: [
        {
          ...unit,
          choices: [
            {
              key: 'enhancement',
              options: [
                { id: 'banner', count: 1 },
                { id: 'relic', count: 0 },
              ],
            },
          ],
        },
      ],
    })
    edit.choose(0, 'enhancement', '')
    expect(picks()[0]?.vs?.enhancement).toBe('drill')
  })

  it('is edited as the catalogue builds it where VS Data does not price its datasheet', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'host', vs: squad }], {
      catalogueId: 'host',
      units: [{ ...unit, vs: undefined }],
    })
    edit.choose(0, 'weapons', 'carbine')
    expect(picks()[0]?.choices).toEqual({ weapons: 'carbine' })
  })

  it('saves a served translation as its own once edited', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'host', translatedVs: squad }], {
      catalogueId: 'host',
      units: [unit],
    })
    edit.resize(0, (models) => models + 1)
    expect(picks()[0]?.vs?.models['host.squad.trooper']).toBe(9)
  })

  describe('whose carrier a translation guessed', () => {
    const carrierGuessed = { item: 'host.squad.icon', kind: 'host.squad.trooper' }
    const guessedEditor = (choices: { key: string; options: { id: string; count: number }[] }[] = []) =>
      editor([{ key: 0, entryId: 'squad', catalogueId: 'host', translatedVs: { ...squad, carrierGuessed } }], {
        catalogueId: 'host',
        units: [{ ...unit, choices }],
      })

    it('drops the guess once the player rearms the unit', () => {
      const { edit, picks } = guessedEditor()
      edit.resize(0, (models) => models + 1)
      expect(picks()[0]?.vs?.carrierGuessed).toBeUndefined()
    })

    it('keeps the guess through a press its caps refuse', () => {
      const { edit, picks } = guessedEditor([{ key: 'host.squad.trooper-rifle', options: [{ id: 'host.cannon', count: 0 }] }])
      edit.spread(0, 'host.squad.trooper-rifle', () => ({ 'host.cannon': 2 }))
      expect(withHeldVs(picks()[0]!).vs?.carrierGuessed).toEqual(carrierGuessed)
    })

    it('keeps the guess when the player only names the unit', () => {
      const { edit, picks } = guessedEditor()
      edit.annotate(0, 'nickname', 'Gore Hounds')
      expect(picks()[0]?.vs?.carrierGuessed).toEqual(carrierGuessed)
    })

    it('keeps the guess when the player gives the unit an Enhancement', () => {
      const { edit, picks } = guessedEditor([{ key: VS_ENHANCEMENT, options: [{ id: 'host.vanguard.banner', count: 0 }] }])
      edit.choose(0, VS_ENHANCEMENT, 'host.vanguard.banner')
      expect(picks()[0]?.vs?.carrierGuessed).toEqual(carrierGuessed)
    })

    it('drops the guess and keeps the loadout once the player keeps the item where it went', () => {
      const { edit, picks } = guessedEditor()
      edit.keepCarrier(0)
      expect(picks()[0]?.vs).toEqual(squad)
    })
  })

  it('keeps reading a served translation while another pick is edited', () => {
    const { edit, picks } = editor(
      [
        { key: 0, entryId: 'squad', catalogueId: 'host', translatedVs: squad },
        { key: 1, entryId: 'squad', catalogueId: 'host', vs: squad },
      ],
      { catalogueId: 'host', units: [unit, unit] },
    )
    edit.resize(1, (models) => models + 1)
    expect(picks()[0]).toEqual({ key: 0, entryId: 'squad', catalogueId: 'host', translatedVs: squad })
  })

  it('takes the Warlord from every other pick', () => {
    const { edit, picks } = editor(
      [
        { key: 0, entryId: 'captain', catalogueId: 'host', vs: { ...squad, warlord: 'host.captain.captain' } },
        { key: 1, entryId: 'squad', catalogueId: 'host', vs: squad },
      ],
      { catalogueId: 'host', units: [unit, unit] },
    )
    edit.warlord(1, 'host.squad.sergeant', true)
    expect(picks().map((pick) => pick.vs?.warlord)).toEqual([undefined, 'host.squad.sergeant'])
  })
})

describe('a VS Data pick its compositions size', () => {
  const { unit: id, sergeant, grenadiers, team, specials, plasmaGun } = grenadierSquad
  const defined = (records: typeof grenadierRecords) =>
    vsDataDefinitions({
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: records,
    })
  const squad = grenadierRecords.unit![id]!
  // Fielded at nine alone, so no composition gives the Heavy Weapons Team up.
  const nineAlone = { ...grenadierRecords, unit: { [id]: { ...squad, data: { ...squad.data, sizes: [9] } } } }
  const nine = { models: { [sergeant]: 1, [grenadiers]: 7, [team]: 1 }, options: {} }
  const unit = {
    size: { models: 9, min: 9, max: 10, options: [9, 10] },
    toggles: [],
    choices: [
      {
        key: VS_MODELS,
        options: [
          { id: grenadiers, count: 7 },
          { id: team, count: 1 },
        ],
      },
    ],
    vs: vsUnitRecords(defined(grenadierRecords), id)!,
  }
  const stuck = { ...unit, vs: vsUnitRecords(defined(nineAlone), id)! }
  const served = { key: 0, entryId: 'grenadiers', catalogueId: 'astra-militarum', translatedVs: nine }

  it('refuses a models press that leads to no composition, and keeps reading the translation it was served', () => {
    const { edit, picks } = editor([served], { catalogueId: 'astra-militarum', units: [stuck] })
    const press = () => ({ [grenadiers]: 8, [team]: 0 })
    edit.spread(0, VS_MODELS, press)
    expect([picks()[0], vsTakesSpread(served, stuck, [[VS_MODELS, press]])]).toEqual([served, false])
  })

  it('moves a models press to a composition of another size where its own size has none that way', () => {
    const { edit, picks } = editor([served], { catalogueId: 'astra-militarum', units: [unit] })
    edit.spread(0, VS_MODELS, () => ({ [grenadiers]: 8, [team]: 0 }))
    expect(picks()[0]?.vs?.models).toEqual({ [sergeant]: 1, [grenadiers]: 9, [team]: 0 })
  })

  it('moves a models press to the next composition of the same size, keeping the wargear that still fits', () => {
    const { headtaker, wolf, weapons, shield } = headtakers
    const pressed = (models: Record<string, number>, shields: number, counts: Record<string, number>) => {
      const vs = { models, options: { [weapons]: { [shield]: shields } } }
      const priced = {
        size: { models: 6, min: 3, max: 12, options: [3, 6, 12] },
        toggles: [],
        choices: [{ key: VS_MODELS, options: Object.entries(models).map(([model, count]) => ({ id: model, count })) }],
        vs: vsUnitRecords(defined(headtakerRecords), headtakers.unit)!,
      }
      const pick = { key: 0, entryId: 'headtakers', catalogueId: 'space-wolves', vs }
      const { edit, picks } = editor([pick], { catalogueId: 'space-wolves', units: [priced] })
      edit.spread(0, VS_MODELS, () => counts)
      return picks()[0]!.vs
    }
    expect([
      pressed({ [headtaker]: 3, [wolf]: 3 }, 2, { [wolf]: 2, [headtaker]: 4 }),
      pressed({ [headtaker]: 6, [wolf]: 0 }, 5, { [wolf]: 1, [headtaker]: 5 }),
    ]).toEqual([
      { models: { [headtaker]: 6, [wolf]: 0 }, options: { [weapons]: { [shield]: 2 } } },
      { models: { [headtaker]: 3, [wolf]: 3 }, options: { [weapons]: { [shield]: 3 } } },
    ])
  })

  it('refuses a models press that leads to no composition even where it trims wargear past its cap', () => {
    // Three plasma guns where two are allowed, as a list saved through the API may hold: the press would trade that problem
    // for the composition's, leaving as many problems as before.
    const overCap = {
      ...served,
      translatedVs: {
        ...nine,
        options: { [specials]: { [plasmaGun]: 3 } },
        carrierGuessed: { item: plasmaGun, kind: grenadiers },
      },
    }
    const { edit, picks } = editor([overCap], { catalogueId: 'astra-militarum', units: [stuck] })
    edit.spread(0, VS_MODELS, () => ({ [grenadiers]: 8, [team]: 0 }))
    expect(picks()[0]).toEqual(overCap)
  })

  it('resizes into the composition the new size fields', () => {
    const { edit, picks } = editor([served], { catalogueId: 'astra-militarum', units: [unit] })
    edit.resize(0, (models) => models + 1)
    expect(picks()[0]?.vs?.models).toEqual({ [sergeant]: 1, [grenadiers]: 9, [team]: 0 })
  })
})

describe('a VS Data swap pressed step by step', () => {
  const records = vsUnitRecords(definitions, 'host.knight')!
  const choices = ['pistol', 'rifle', 'cannon'].map((weapon) => ({
    key: `host.knight.knight-${weapon}`,
    options: [{ id: 'host.sword', count: 0 }],
  }))
  const knight = (swords: string[]) => ({
    key: 0,
    entryId: 'knight',
    catalogueId: 'host',
    vs: {
      models: { 'host.knight.knight': 1 },
      options: Object.fromEntries(swords.map((weapon) => [`host.knight.knight-${weapon}`, { 'host.sword': 1 }])),
    },
  })
  const takes = (swords: string[], steps: [string, string][]) => vsTakesSteps(knight(swords), { choices, vs: records }, steps)

  it('refuses a swap a cap it shares with another answer leaves no room for', () => {
    expect(takes(['rifle'], [['host.knight.knight-cannon', 'host.sword']])).toBe(false)
  })

  it('refuses a swap whose cleared answer frees a different cap from the one binding it', () => {
    expect(
      takes(
        ['pistol', 'cannon'],
        [
          ['host.knight.knight-pistol', ''],
          ['host.knight.knight-rifle', 'host.sword'],
        ],
      ),
    ).toBe(false)
  })

  it('refuses such a swap for a pick still read from a translation it was served', () => {
    const { vs, ...served } = knight(['pistol', 'cannon'])
    const steps: [string, string][] = [
      ['host.knight.knight-pistol', ''],
      ['host.knight.knight-rifle', 'host.sword'],
    ]
    expect(vsTakesSteps({ ...served, translatedVs: vs }, { choices, vs: records }, steps)).toBe(false)
  })

  it('takes a swap whose cleared answer frees the cap binding it', () => {
    expect(
      takes(
        ['rifle'],
        [
          ['host.knight.knight-rifle', ''],
          ['host.knight.knight-cannon', 'host.sword'],
        ],
      ),
    ).toBe(true)
  })
})

describe('what a press changes a VS Data unit’s points by', () => {
  // Two suits that start with a priced pod, as Crisis Fireknives do, each swapping it for a free rifle or a dearer lance.
  const id = 'host.suits'
  const [suit, swap] = [`${id}.suit`, `${id}.swap`]
  const [pod, rifle, lance] = ['host.pod', 'host.rifle', 'host.lance'] as const
  const priced = vsDataDefinitions({
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [
      {
        id: 'test',
        factions: [
          {
            id: 'host',
            detachments: [],
            units: [
              {
                id,
                name: 'Suits',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 2, points: 100 }] }],
                wargear: [
                  { item: pod, points: 5 },
                  { item: lance, points: 15 },
                ],
              },
            ],
          },
        ],
      },
    ],
    definitions: {
      faction: { host: record('Host') },
      unit: { [id]: record('Suits', { faction: 'host', keywords: [], sizes: [2] }) },
      model: { [suit]: record('Suit', { unit: id, min: 2, max: 2, wargear: { [pod]: 1 } }) },
      'roster-option': {
        [swap]: record('Swap', {
          unit: id,
          carrier: suit,
          per: 'carrier',
          choose: { min: 0, max: 1 },
          replaces: { [pod]: 1 },
          choices: [rifle, lance],
        }),
      },
      wargear: { [pod]: record('Pod'), [rifle]: record('Rifle'), [lance]: record('Lance') },
    },
  })
  const unit = {
    size: { models: 2, min: 2, max: 2 },
    toggles: [],
    choices: [{ key: swap, options: [rifle, lance].map((weapon) => ({ id: weapon, count: 0 })) }],
    vs: vsUnitRecords(priced, id)!,
  }
  const total = ({ models, options }: VsPick) =>
    priceVsRoster(priced, { faction: 'host', detachments: [], units: [{ unit: id, models, options }] }).points

  it.each<[string, Record<string, number>, Record<string, number>, number]>([
    ['a free weapon in place of a priced one', {}, { [rifle]: 1 }, -5],
    ['a dearer weapon in place of a priced one', {}, { [lance]: 1 }, 10],
    ['the priced weapon given back', { [rifle]: 2 }, { [rifle]: 1 }, 5],
    ['a swap for another swap', { [lance]: 1 }, { [lance]: 0, [rifle]: 1 }, -15],
    ['a group moving together', { [rifle]: 2 }, { [rifle]: 0, [lance]: 2 }, 30],
  ])('says what the total does for %s', (_, held, counts, change) => {
    const pick = { key: 0, entryId: 'suits', catalogueId: 'host', vs: { models: { [suit]: 2 }, options: { [swap]: held } } }
    const press: WargearPress = [swap, () => counts]
    const { edit, picks } = editor([pick], { catalogueId: 'host', units: [unit] })
    edit.spread(0, swap, () => counts)
    expect(total(picks()[0]!.vs!) - total(pick.vs)).toBe(change)
    expect(vsPriceChange(pick, unit, [press])).toBe(change)
  })

  it('says what an option of a full group changes once the group is put down', () => {
    const full = { key: 0, entryId: 'suits', catalogueId: 'host', vs: { models: { [suit]: 2 }, options: { [swap]: { [rifle]: 2 } } } }
    const one: WargearPress = [swap, () => ({ [lance]: 1 })]
    expect(vsPriceChange(full, unit, [one], [[swap, () => ({ [rifle]: 0 })]])).toBe(
      total({ ...full.vs, options: { [swap]: { [lance]: 1 } } }) - total({ ...full.vs, options: {} }),
    )
  })

  it('says nothing from records a device saved before they carried prices', () => {
    const { points: _points, ...old } = unit.vs
    const pick = { key: 0, entryId: 'suits', catalogueId: 'host', vs: { models: { [suit]: 2 }, options: {} } }
    expect(vsPriceChange(pick, { ...unit, vs: old }, [[swap, rifle]])).toBeUndefined()
  })
})

describe('a VS Data patron that counts toward a minimum', () => {
  // A Daemonic Charioteer's shape: Plague counts as its melee weapon, and another patron's weapons need that patron taken.
  const id = 'host.chariot'
  const [chariot, patron, blades] = [`${id}.chariot`, `${id}.patron`, `${id}.blades`]
  const records = vsUnitRecords(
    vsDataDefinitions({
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host') },
        unit: {
          [id]: record('Chariot', {
            faction: 'host',
            keywords: ['MONSTER'],
            sizes: [1],
            optionGroups: [{ min: 1, max: 2, options: [{ option: blades }, { option: patron, choices: ['host.plague'] }] }],
          }),
        },
        model: { [chariot]: record('Chariot', { unit: id, min: 1, max: 1, wargear: { 'host.excess': 1 } }) },
        'roster-option': {
          [patron]: record('Patron', {
            unit: id,
            carrier: chariot,
            choose: { min: 0, max: 1 },
            replaces: { 'host.excess': 1 },
            choices: ['host.plague', 'host.change'],
          }),
          [blades]: record('Blades', {
            unit: id,
            carrier: chariot,
            choose: { min: 0, max: 1 },
            choices: ['host.blade'],
            requires: { option: patron, choices: ['host.change'] },
          }),
        },
        wargear: Object.fromEntries(['excess', 'plague', 'change', 'blade'].map((name) => [`host.${name}`, record(name)])),
      },
    }),
    id,
  )!
  const choices = [
    {
      key: patron,
      options: [
        { id: 'host.plague', count: 1 },
        { id: 'host.change', count: 0 },
      ],
    },
  ]
  const onPlague = {
    key: 0,
    entryId: 'chariot',
    catalogueId: 'host',
    vs: { models: { [chariot]: 1 }, options: { [patron]: { 'host.plague': 1 } } },
  }

  it('takes another patron, whose weapons the player arms next', () => {
    expect(vsTakesSteps(onPlague, { choices, vs: records }, [[patron, 'host.change']])).toBe(true)
  })

  it('gives the starting patron back', () => {
    expect(vsTakesSteps(onPlague, { choices, vs: records }, [[patron, '']])).toBe(true)
  })
})

describe('a saved pick the price could not build', () => {
  const picks = [
    { key: 10, entryId: 'retired' },
    { key: 11, entryId: 'lord' },
  ]
  const lord = { key: 1, size: { models: 1, min: 1, max: 3 }, choices: [], toggles: [{ key: 'warlord', name: 'Warlord' }] }

  it('leaves each priced unit to the edits of its own pick', () => {
    const { edit, picks: after } = editor(picks, { catalogueId: 'cat', units: unitsByPick([lord], picks.length) })
    edit.resize(1, (models) => models + 1)
    expect(after()[1]?.models).toBe(2)
  })

  it('settles the Warlord on the pick its unit stands for', () => {
    expect(settledWarlord(picks, unitsByPick([lord], picks.length), true)?.index).toBe(1)
  })
})

describe('reselecting a unit kept as last built', () => {
  const first = { models: { captain: 1 }, options: {} }
  const kept: KeyedPick = {
    key: 3,
    entryId: 'captain',
    catalogueId: 'imperium',
    choices: { weapon: 'relic-blade' },
    toggles: { warlord: 1 },
    nickname: 'Brother Tor',
    note: 'Lead the line',
    attachedTo: 0,
    frozen: {
      key: '0123456789abcdef',
      rulesVersion: 'mfm-1-7',
      capturedAt: 1,
      name: 'Captain',
      points: 80,
      models: 1,
      wargear: [],
      enhancements: [],
      upgrades: [],
      errors: [],
      combat: null,
    },
  }

  it('fields it afresh by VS Data, keeping its place, name, note and the unit it joins', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad' }, kept], {
      catalogueId: 'imperium',
      units: [],
      firstPicks: new Map([['captain', first]]),
    })
    expect(edit.canReselect('captain')).toBe(true)
    edit.reselect(1)
    expect(picks()[1]).toEqual({
      key: 3,
      entryId: 'captain',
      catalogueId: 'imperium',
      attachedTo: 0,
      nickname: 'Brother Tor',
      note: 'Lead the line',
      vs: first,
    })
  })

  it('keeps the customisation the player made for narrative play', () => {
    const custom = { points: -10, abilities: [{ name: 'Second Wind', description: '' }] }
    const { edit, picks } = editor([{ ...kept, custom }], {
      catalogueId: 'imperium',
      units: [],
      firstPicks: new Map([['captain', first]]),
    })
    edit.reselect(0)
    expect(picks()[0]?.custom).toBe(custom)
  })

  it('leaves a unit VS Data does not field as it is', () => {
    const { edit, picks } = editor([kept], { catalogueId: 'imperium', units: [], firstPicks: new Map() })
    expect(edit.canReselect('captain')).toBe(false)
    edit.reselect(0)
    expect(picks()[0]).toBe(kept)
  })
})

describe('customising a unit', () => {
  it('customises a unit and puts it back as printed once nothing is left changed', () => {
    const { edit, picks } = editor([{ key: 0, entryId: 'squad', catalogueId: 'imperium' }], { catalogueId: 'imperium', units: [] })
    edit.customise(0, {})
    expect(picks()[0]).toEqual({ key: 0, entryId: 'squad', catalogueId: 'imperium' })
    edit.customise(0, { points: 15 })
    expect(picks()[0]?.custom).toEqual({ points: 15 })
    edit.customise(0, undefined)
    expect(picks()[0]).toEqual({ key: 0, entryId: 'squad', catalogueId: 'imperium' })
  })
})
