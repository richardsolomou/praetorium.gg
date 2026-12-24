import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import { saveRosterSchema } from '../../../contracts/schemas'
import { frozenPickKey } from '../../../core/frozenPicks'
import { picksAfterDetachmentChange, picksAfterSetupChange } from '../../../core/rosterSetup'
import type { CustomUnit } from '../../../core/customUnits'
import { withUnitStat, withWeaponStat } from './customUnitEdits'
import { annotatedPicks, normalisePicks } from './rosterPicks'

describe('changing roster detachments', () => {
  const picks: RosterPick[] = [
    { entryId: 'captain', choices: { weapon: 'sword', relic: 'honour-vehement', doctrine: 'captain-upgrade' } },
    { entryId: 'intercessors', choices: { rifle: 'bolt-rifle' } },
  ]
  const units = [
    {
      choices: [{ key: 'weapon' }, { key: 'relic', kind: 'enhancement' as const }, { key: 'doctrine', kind: 'upgrade' as const }],
    },
    { choices: [{ key: 'rifle' }] },
  ]

  it('clears enhancements and upgrades when a detachment is replaced', () => {
    expect(picksAfterDetachmentChange(picks, units, ['awakened'], ['obeisance'])).toEqual([
      { entryId: 'captain', choices: { weapon: 'sword' } },
      { entryId: 'intercessors', choices: { rifle: 'bolt-rifle' } },
    ])
  })

  it('clears enhancements and upgrades when a detachment is removed', () => {
    expect(picksAfterDetachmentChange(picks, units, ['awakened', 'obeisance'], ['awakened'])).toEqual([
      { entryId: 'captain', choices: { weapon: 'sword' } },
      { entryId: 'intercessors', choices: { rifle: 'bolt-rifle' } },
    ])
  })

  it("clears a VS Data pick's Enhancement when a detachment is replaced", () => {
    const vs = { models: { 'sm.captain.captain': 1 }, options: {}, enhancement: 'sm.gladius.artificer-armour' }
    expect(picksAfterDetachmentChange([{ entryId: 'captain', vs }], [undefined], ['gladius'], ['firestorm'])[0]?.vs).toEqual({
      models: vs.models,
      options: {},
    })
  })

  it("clears a VS Data pick's Enhancement when a rules version and its detachment change together", () => {
    const vs = { models: { 'sm.captain.captain': 1 }, options: {}, enhancement: 'sm.gladius.artificer-armour' }
    const moved = picksAfterSetupChange(
      [{ entryId: 'captain', vs }],
      [undefined],
      { catalogueId: 'sm', detachmentIds: ['gladius'] },
      { catalogueId: 'preview-x~sm', detachmentIds: ['firestorm'] },
    )
    expect(moved[0]?.vs).toEqual({ models: vs.models, options: {} })
  })

  it('keeps enhancements and upgrades when a retired detachment ID moves to its current one', () => {
    const moved = picksAfterSetupChange(
      picks,
      units,
      { catalogueId: 'sm', detachmentIds: ['profile-detachment-option-14f0-2e5f-1ef8-7d6a-f261-3980-2765-e3be'] },
      { catalogueId: 'sm', detachmentIds: ['549e-86b2-b786-c802'] },
    )
    expect(moved).toEqual(picks)
  })

  it('keeps enhancements and upgrades when another detachment is added', () => {
    expect(picksAfterDetachmentChange(picks, units, ['awakened'], ['awakened', 'obeisance'])).toEqual(picks)
  })

  it('keeps enhancements and upgrades when the detachments do not change', () => {
    expect(picksAfterDetachmentChange(picks, units, ['awakened', 'obeisance'], ['obeisance', 'awakened'])).toEqual(picks)
  })
})

it('keeps allied selections and attachments when shrinking removes a detachment', () => {
  const source: RosterPick[] = [
    { entryId: 'captain', attachedTo: 1, choices: { weapon: 'sword', relic: 'relic' } },
    { entryId: 'ally', catalogueId: 'allies', models: 3 },
  ]
  expect(
    picksAfterDetachmentChange(
      source,
      [{ choices: [{ key: 'relic', kind: 'enhancement' }] }, { choices: [] }],
      ['first', 'second'],
      ['first'],
    ),
  ).toEqual([
    { entryId: 'captain', attachedTo: 1, choices: { weapon: 'sword' } },
    { entryId: 'ally', catalogueId: 'allies', models: 3 },
  ])
})

it('keeps a saved unit on the cheapest choices it never made through the builder', () => {
  expect(annotatedPicks([{ entryId: 'leman-russ', floor: true }])[0]?.floor).toBe(true)
})

it('saves a customisation as the stored list returns it, so its own save never reloads the builder', () => {
  const custom = {
    abilities: [
      { description: 'Stands back up ', name: 'Second Wind ' },
      { name: '  ', description: 'Half typed' },
    ],
    points: 10,
  }
  const sent = annotatedPicks([{ entryId: 'squad', custom }])
  const stored = saveRosterSchema.parse({
    catalogueId: 'army',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    name: 'Crusade',
    prep: null,
    picks: sent,
  }).picks
  expect(sent[0]?.custom).toEqual({ points: 10, abilities: [{ name: 'Second Wind', description: 'Stands back up' }] })
  expect(JSON.stringify(annotatedPicks(stored))).toBe(JSON.stringify(sent))
})

describe('a customisation the builder writes in any order', () => {
  /** The customisation as a save sends it, and as the stored list returns it and the autosave reads it back. */
  const roundTrip = (custom: CustomUnit) => {
    const sent = annotatedPicks([{ entryId: 'squad', custom }])
    const stored = saveRosterSchema.parse({
      catalogueId: 'army',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      name: 'Crusade',
      prep: null,
      picks: sent,
    }).picks
    return {
      sent: JSON.stringify(sent[0]?.custom),
      stored: JSON.stringify(stored[0]?.custom),
      readBack: JSON.stringify(annotatedPicks(stored)[0]?.custom),
    }
  }

  it('saves stats, weapon figures and grants set against the schema’s order as the stored list returns them', () => {
    const { sent, stored, readBack } = roundTrip({
      weapons: { bolter: { damage: '2', attacks: 'D6' } },
      units: { squad: { invulnerable: null, wounds: 3, toughness: 6 } },
      abilities: [{ attachedUnit: true, grants: { feelNoPain: 5, sustained: 1, lethal: true }, description: 'Fights on', name: 'Oath' }],
      points: 5,
    })
    expect(sent).toBe(stored)
    expect(readBack).toBe(sent)
  })

  it('reads its own save back unchanged whatever order the player steps the figures in', () => {
    const edits: ((custom: CustomUnit) => CustomUnit)[] = [
      (custom) => withUnitStat(custom, ['squad'], 'wounds', 3),
      (custom) => withUnitStat(custom, ['squad'], 'toughness', 6),
      (custom) => withUnitStat(custom, ['squad'], 'invulnerable', 4),
      (custom) => withWeaponStat(custom, 'bolter', 'damage', '2'),
      (custom) => withWeaponStat(custom, 'bolter', 'attacks', '3'),
      (custom) => withWeaponStat(custom, 'bolter', 'keywords', ['Lethal Hits']),
    ]
    const orders = (left: number[]): number[][] =>
      left.length ? left.flatMap((first) => orders(left.filter((each) => each !== first)).map((rest) => [first, ...rest])) : [[]]
    const mismatched = orders(edits.map((_, at) => at)).filter((order) => {
      // T is also put back as printed after each order, as a player stepping back to it does.
      const custom = order.reduce<CustomUnit>((edited, at) => edits[at]!(edited), {})
      const back = withUnitStat(custom, ['squad'], 'toughness', undefined)
      return [custom, back].some((each) => roundTrip(each).sent !== roundTrip(each).stored)
    })
    expect(mismatched).toEqual([])
  })

  it('sends a customisation the stored schema refuses as typed, without throwing, for the save to refuse', () => {
    const lines = Object.fromEntries(Array.from({ length: 11 }, (_, at) => [`line-${at}`, { wounds: 2 }]))
    expect(annotatedPicks([{ entryId: 'squad', custom: { units: lines } }])[0]?.custom).toEqual({ units: lines })
  })
})

it('sends a VS Data pick its loadout', () => {
  const vs = { models: { 'host.squad.trooper': 4 }, options: {} }
  expect(normalisePicks([{ entryId: 'squad', vs }])[0]?.vs).toBe(vs)
})

it('saves a translation a pick was served as its own with the list’s content', () => {
  const translatedVs = { models: { 'host.squad.trooper': 4 }, options: {} }
  expect(annotatedPicks([{ entryId: 'squad', translatedVs }])[0]?.vs).toBe(translatedVs)
})

it('saves a pick that retains an earlier rules version with it', () => {
  const saved = {
    catalogueId: 'army',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    picks: [{ entryId: 'squad', vs: { models: { trooper: 4 }, options: {} }, rulesVersion: 'earlier' }],
  }
  const draft = saveRosterSchema.parse({ ...saved, name: 'Converted roster', prep: null, picks: annotatedPicks(saved.picks) })
  expect(draft.picks[0]?.rulesVersion).toBe('earlier')
})

it('prices and saves a unit kept as last built with its record', () => {
  const pick: RosterPick = { entryId: 'captain', catalogueId: 'army', choices: { weapon: 'relic-blade' } }
  const frozen = {
    key: frozenPickKey(pick),
    rulesVersion: 'mfm-1-7',
    capturedAt: 1,
    name: 'Captain',
    points: 80,
    models: 1,
    wargear: [{ name: 'Relic blade', count: 1 }],
    enhancements: [],
    upgrades: [],
    errors: [],
    combat: null,
  }
  expect(normalisePicks([{ ...pick, frozen }])[0]?.frozen).toBe(frozen)
  const saved = { catalogueId: 'army', detachmentIds: [], disposition: null, limit: 2000, picks: [{ ...pick, frozen }] }
  const draft = saveRosterSchema.parse({ ...saved, name: 'Kept roster', prep: null, picks: annotatedPicks(saved.picks) })
  expect(draft.picks[0]?.frozen).toEqual(frozen)
})

it("prices a customisation by its points and stats alone, and saves it whole with its abilities' text", () => {
  const abilities = [{ name: 'Crucible Champion', description: 'Fights first.' }]
  const custom = { points: 20, abilities, units: { captain: { movement: 7, toughness: 4, save: 3, wounds: 5, leadership: 6 } } }
  const pick: RosterPick = { entryId: 'captain', catalogueId: 'army', custom }
  expect({
    priced: normalisePicks([pick, { ...pick, custom: { abilities } }]).map((entry) => entry.custom),
    saved: annotatedPicks([pick])[0]?.custom,
  }).toEqual({ priced: [{ points: 20, units: custom.units }, undefined], saved: custom })
})
