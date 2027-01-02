import { describe, expect, it } from 'vitest'
import type { PriceInput } from '../contracts/schemas'
import { rosterPickSchema } from '../core/pickSchemas'
import { type FrozenPick, frozenPickKey } from '../core/frozenPicks'
import type { RosterPick } from '../core/roster'
import { calculateRosterPrice, calculateRosterTotals } from '../shared/pricing'
import { SAVED_DATASHEET_UNAVAILABLE } from '../shared/retiredDatasheet'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { SAVED_CHOICE_UNAVAILABLE } from '../shared/vsDataLegality'
import { gladiusList, intercessorSquad, vsOnlyCatalogue } from './vsOnly.fixtures'

// A saved list once the BSData catalogue is gone (`vsOnlyCatalogue`): a squad VS Data fields, and a Captain saved by its
// catalogue choices, which VS Data couldn't take over and nothing can build any more.
const captain: RosterPick = { entryId: 'captain-entry', choices: { 'wargear-choice': 'relic-blade' } }
const record = (pick: RosterPick, points = 80): FrozenPick => ({
  key: frozenPickKey(pick),
  rulesVersion: 'mfm-1-7',
  capturedAt: 1,
  name: 'Captain',
  points,
  models: 1,
  wargear: [{ name: 'Relic blade', count: 1 }],
  enhancements: [],
  upgrades: [],
  errors: [],
  combat: null,
})

const listOf = (held: RosterPick): PriceInput => {
  const loaded = vsOnlyCatalogue()
  const input = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
  const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, input, intercessorSquad.entryId)! }
  return { ...input, units: [squad, held] }
}

describe('a saved pick kept as last built, once the catalogue no longer builds it', () => {
  it('prices at its kept points, in the list and in the library, as one to reselect', () => {
    const loaded = vsOnlyCatalogue()
    const list = listOf({ ...captain, frozen: record(captain) })

    const price = calculateRosterPrice(list, loaded, null)
    expect(price?.points).toBe(85 + 80)
    expect(price?.errors).toContainEqual({ entryId: 'captain-entry', entryName: 'Captain', message: SAVED_CHOICE_UNAVAILABLE, picks: [1] })
    expect(price?.errors.map((error) => error.message)).not.toContain(SAVED_DATASHEET_UNAVAILABLE)
    expect(calculateRosterTotals(list, loaded, null)?.points).toBe(85 + 80)
  })

  it('names every kept copy of one datasheet, so each shows as its own unit to reselect', () => {
    const loaded = vsOnlyCatalogue()
    const kept = { ...captain, frozen: record(captain) }
    const list = listOf(kept)

    const price = calculateRosterPrice({ ...list, units: [...list.units, kept] }, loaded, null)
    expect(price?.points).toBe(85 + 80 + 80)
    expect(price?.errors).toContainEqual({
      entryId: 'captain-entry',
      entryName: 'Captain',
      message: SAVED_CHOICE_UNAVAILABLE,
      picks: [1, 2],
    })
  })

  it('reads as no longer available, and unpriced, once the pick holds anything else than it was kept from', () => {
    const loaded = vsOnlyCatalogue()
    const list = listOf({ ...captain, choices: { 'wargear-choice': 'power-fist' }, frozen: record(captain) })

    const price = calculateRosterPrice(list, loaded, null)
    expect(price?.points).toBe(85)
    expect(price?.errors.map((error) => error.message)).toContain(SAVED_DATASHEET_UNAVAILABLE)
    expect(calculateRosterTotals(list, loaded, null)).toBeNull()
  })

  it('is read by its own choices alone, never a nickname or note', () => {
    expect(frozenPickKey({ ...captain, nickname: 'Brother Tor', note: 'Lead the line', attachedTo: 0 })).toBe(frozenPickKey(captain))
    expect(frozenPickKey({ ...captain, toggles: { warlord: 0 } })).toBe(frozenPickKey(captain))
    expect(frozenPickKey({ ...captain, toggles: { warlord: 1 } })).not.toBe(frozenPickKey(captain))
  })
})

describe('a stored pick with a kept record', () => {
  it('keeps the record through the pick schema', () => {
    const kept = { ...captain, frozen: record(captain) }
    expect(rosterPickSchema.parse(kept)).toEqual(kept)
  })

  it('drops a record it can no longer read rather than refusing the pick', () => {
    const unreadable = { ...captain, frozen: { ...record(captain), points: -1 } }
    expect(rosterPickSchema.parse(unreadable)).toEqual(captain)
  })
})
