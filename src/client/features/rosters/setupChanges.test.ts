import { expect, it } from 'vitest'
import { EMPTY_SETUP } from './guestDraft'
import type { RosterSetupFaction } from './RosterSetupDialog'
import type { RosterSetupReview } from './rosterSetupReview'
import { atBattleSize, detachmentsProblem, savesWithoutReview, withOfferedDisposition } from './setupChanges'

const detachment = (id: string, points: number, ...dispositions: string[]) => ({
  id,
  slug: id,
  name: id,
  points,
  dispositions: dispositions.map((name) => ({ id: name, name })),
})
const faction: RosterSetupFaction = {
  id: 'book',
  slug: 'book',
  name: 'Book',
  displayName: 'Book',
  icon: null,
  detachments: [detachment('swarm', 2, 'assets'), detachment('queen', 1, 'hold'), detachment('horde', 1, 'hold')],
}
const setup = { ...EMPTY_SETUP, catalogueId: 'book', limit: 2000, detachmentIds: ['swarm', 'queen'], disposition: 'hold' }

it('keeps a disposition while the detachments offer it, and names the only one there is', () => {
  expect(withOfferedDisposition(faction, { ...setup, detachmentIds: ['swarm', 'horde'] }).disposition).toBe('hold')
  expect(withOfferedDisposition(faction, { ...setup, detachmentIds: ['swarm'] }).disposition).toBe('assets')
  expect(withOfferedDisposition(faction, { ...setup, disposition: 'gone' }).disposition).toBeNull()
})

it('says when detachments no longer fit a battle size, rather than dropping one', () => {
  expect(detachmentsProblem(faction, setup)).toBeNull()
  const smaller = atBattleSize(setup, 1000)
  expect(smaller.detachmentIds).toEqual(setup.detachmentIds)
  expect(detachmentsProblem(faction, smaller)).toContain('costs 3 DP')
  expect(detachmentsProblem(faction, atBattleSize(setup, 600))).toContain('at most 1 detachment')
  expect(detachmentsProblem(faction, { ...setup, detachmentIds: [] })).toBe('Choose a detachment.')
})

const tyrant = { key: 0, enhancements: ['Flow'], upgrades: [], choices: [{ key: 'relic', chosen: 'flow' }] }
const price = { points: 1500, detachmentError: null, borrowedError: null, errors: [], unhandled: [], units: [tyrant] }
const review = (change: { picks?: object[]; limit?: number; after?: object; before?: object }) => {
  const source = { limit: 2000, pointsBudget: null, waivedRules: [], picks: [{ entryId: 'tyrant', choices: { relic: 'flow' } }] }
  return {
    source,
    candidate: { ...source, limit: change.limit ?? 2000, picks: change.picks ?? source.picks },
    before: { ...price, ...change.before },
    after: { ...price, ...change.after },
  } as unknown as RosterSetupReview
}
const illegal = { errors: [{ entryName: 'Tyrant', message: 'does not allow Toughness 10' }] }

it.each([
  ['nothing changes for the units', review({}), true],
  ['a problem the list already had stays', review({ before: illegal, after: illegal }), true],
  ['a unit loses a choice', review({ picks: [{ entryId: 'tyrant', choices: {} }] }), false],
  ['a unit loses an Enhancement its detachment gave it', review({ after: { units: [{ ...tyrant, enhancements: [] }] } }), false],
  ['a unit becomes illegal', review({ after: illegal }), false],
  ['the list goes over its points', review({ limit: 1000 }), false],
  ['a list already over goes further over', review({ limit: 1000, before: { points: 2005 }, after: { points: 2005 } }), false],
])('saves at once only when a change costs the list nothing: %s', (_case, checked, saves) => {
  expect(savesWithoutReview(checked)).toBe(saves)
})

it('reviews an empty list only for a borrowed disposition it can no longer pay for', () => {
  const empty = (after: object) => {
    const checked = review({ limit: 1000, after })
    return { ...checked, source: { ...checked.source, picks: [] }, candidate: { ...checked.candidate, picks: [] } }
  }
  expect(savesWithoutReview(empty(illegal))).toBe(true)
  expect(savesWithoutReview(empty({ borrowedError: 'This combination costs 4 DP' }))).toBe(false)
})
