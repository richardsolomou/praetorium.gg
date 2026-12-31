import { expect, it } from 'vitest'
import { type PicksBattle, unitPicksOf, withUnitPicks } from './battleChoicePicks'
import { choiceOptionsFor } from './choiceRule'

it('applies a pick made on a Leader to the Bodyguard it is attached to', () => {
  const placed = [{}, { attachedTo: 0 }]
  const units = withUnitPicks({}, placed, 1, 'Noospheric Transference', ['Halo Override'])
  expect(unitPicksOf(units, placed, 0, 'Noospheric Transference')).toEqual(['Halo Override'])
})

// A Bodyguard (0) led by a Command Squad (1), which a Loyal Protector (2) joined, and by another Leader (3).
const fielded = [{}, { attachedTo: 0 }, { attachedTo: 1 }, { attachedTo: 0 }]
/** The battle as its log stands: `changes` gives the seqs at which each place fell or stood again. */
const inBattle = (changes: PicksBattle['changes'], fielding = 1): PicksBattle => ({ fielded, fielding, changes })
// The Command Squad falls at seq 5, cut from both ends, so the Loyal Protector stands alone.
const cut = [{}, {}, {}, { attachedTo: 0 }]
const squadDown = inBattle([undefined, [5]])

it('lets a Loyal Protector cut off by its Command Squad pick for itself while the Bodyguard keeps the unit’s', () => {
  const ordered = withUnitPicks({}, fielded, 3, 'Order', ['Take Aim!'])
  expect(unitPicksOf(ordered, cut, 2, 'Order', squadDown)).toEqual(['Take Aim!'])

  const cleared = withUnitPicks(ordered, cut, 2, 'Order', [], squadDown)
  expect([unitPicksOf(cleared, cut, 2, 'Order', squadDown), unitPicksOf(cleared, cut, 3, 'Order', squadDown)]).toEqual([
    undefined,
    ['Take Aim!'],
  ])
  const advanced = withUnitPicks(cleared, cut, 0, 'Order', ['Move! Move! Move!'], squadDown)
  expect([unitPicksOf(advanced, cut, 2, 'Order', squadDown), unitPicksOf(advanced, cut, 3, 'Order', squadDown)]).toEqual([
    undefined,
    ['Move! Move! Move!'],
  ])
})

it('reads a newer choice saved under the name by an older client', () => {
  const menu = { rule: 'Order', ruleRecord: 'ability:astra-militarum.voice-of-command' }
  const recorded = withUnitPicks({}, fielded, 0, menu, ['Take Aim!'])
  const edited = withUnitPicks(recorded, fielded, 0, menu.rule, ['Take Cover!'])
  expect(unitPicksOf(edited, fielded, 0, menu)).toEqual(['Take Cover!'])
  expect(choiceOptionsFor({ [menu.ruleRecord]: ['Take Aim!'], [menu.rule]: ['Take Cover!'] }, menu)).toEqual(['Take Cover!'])
})

it('replaces a part’s older name-keyed pick when the same part picks again by record', () => {
  const legacy = withUnitPicks({}, cut, 2, 'Order', ['Take Aim!'], squadDown)
  const menu = { rule: 'Order', ruleRecord: 'ability:astra-militarum.voice-of-command' }
  expect(unitPicksOf(legacy, cut, 2, menu, squadDown)).toEqual(['Take Aim!'])

  const updated = withUnitPicks(legacy, cut, 2, menu, ['Fix Bayonets!'], squadDown)
  expect(updated).toEqual({ '[2]@1/5:@ability:astra-militarum.voice-of-command': ['Fix Bayonets!'] })
  expect(unitPicksOf(updated, cut, 2, menu, squadDown)).toEqual(['Fix Bayonets!'])
})

it('gives a Command Squad brought back the Order its Loyal Protector picked while it was down', () => {
  const ordered = withUnitPicks({}, fielded, 0, 'Order', ['Take Aim!'])
  const advanced = withUnitPicks(ordered, cut, 2, 'Order', ['Move! Move! Move!'], squadDown)
  // The Bodyguard falls at seq 6, then the Command Squad is marked standing again at seq 7, with its Loyal Protector.
  const rejoined = [{}, {}, { attachedTo: 1 }, {}]
  const battle = inBattle([[6], [5, 7]])
  expect([unitPicksOf(advanced, rejoined, 1, 'Order', battle), unitPicksOf(advanced, rejoined, 3, 'Order', battle)]).toEqual([
    ['Move! Move! Move!'],
    ['Take Aim!'],
  ])
})

it('keeps a part’s pick to the battle it was made in', () => {
  const ordered = withUnitPicks({}, fielded, 0, 'Order', ['Take Aim!'])
  const advanced = withUnitPicks(ordered, cut, 2, 'Order', ['Move! Move! Move!'], squadDown)
  // The same list fielded in another battle, where the Command Squad also fell, reads the unit's pick.
  expect(unitPicksOf(advanced, cut, 2, 'Order', inBattle([undefined, [5]], 2))).toEqual(['Take Aim!'])
  // A part's pick kept before picks followed the battle's log names no battle, so none reads it.
  expect(unitPicksOf({ ...ordered, '[2]:Order': ['Move! Move! Move!'] }, cut, 2, 'Order', squadDown)).toEqual(['Take Aim!'])
})

it('still reads a pick kept under a Leader’s own place for the whole unit and each part cut from it', () => {
  const placed = [{}, { attachedTo: 0 }, { attachedTo: 0 }]
  // As picks were kept before they followed the unit: under the Leader they were made on.
  const units = { '2:Order': ['Take Aim!'] }
  const battle = { fielded: placed, fielding: 1, changes: [[4]] }
  const lost = [{}, {}, {}]
  expect([0, 1, 2].map((place) => unitPicksOf(units, lost, place, 'Order', battle))).toEqual([['Take Aim!'], ['Take Aim!'], ['Take Aim!']])
  // Picking for the whole unit replaces it.
  expect(withUnitPicks(units, placed, 1, 'Order', ['First Rank, Fire!'])).toEqual({ '0:Order': ['First Rank, Fire!'] })
})

it('gives the whole unit a pick made on a Leader while its Bodyguard’s loss was still being sent', () => {
  const placed = [{}, { attachedTo: 0 }, { attachedTo: 0 }]
  const ordered = withUnitPicks({}, placed, 0, 'Order', ['Take Aim!'])
  // The screen showed the Bodyguard down, but the press came back stale, so the log never recorded that loss.
  const pressed = [{}, {}, {}]
  const guarded = withUnitPicks(ordered, pressed, 1, 'Order', ['Move! Move! Move!'], { fielded: placed, fielding: 1, changes: [] })
  // The first Leader falls at seq 9: the Bodyguard and the other Leader keep what the whole unit showed.
  const battle = { fielded: placed, fielding: 1, changes: [undefined, [9]] }
  const left = [{}, {}, { attachedTo: 0 }]
  expect([unitPicksOf(guarded, left, 0, 'Order', battle), unitPicksOf(guarded, left, 2, 'Order', battle)]).toEqual([
    ['Move! Move! Move!'],
    ['Move! Move! Move!'],
  ])
})

it('reads a whole-unit pick an older client saved over a part’s newer kind of pick', () => {
  const ordered = withUnitPicks({}, fielded, 0, 'Order', ['Take Aim!'])
  const advanced = withUnitPicks(ordered, cut, 2, 'Order', ['Move! Move! Move!'], squadDown)
  // The Command Squad stands again at seq 7, and a client from before part picks followed the log picks for the whole
  // unit: it drops only the older kinds of part key and puts the whole unit's key last.
  const { '0:Order': _replaced, ...older } = advanced
  const resaved = { ...older, '0:Order': ['First Rank, Fire!'] }
  const back = inBattle([undefined, [5, 7]])
  expect([0, 1, 2, 3].map((place) => unitPicksOf(resaved, fielded, place, 'Order', back))).toEqual(
    [0, 1, 2, 3].map(() => ['First Rank, Fire!']),
  )
})

it('keeps the same list’s part picks in another battle, and an older client’s, when a part picks', () => {
  const ordered = withUnitPicks({}, fielded, 0, 'Order', ['Take Aim!'])
  const elsewhere = withUnitPicks(ordered, cut, 2, 'Order', ['Move! Move! Move!'], inBattle([undefined, [5]], 2))
  const advanced = withUnitPicks({ ...elsewhere, '[2]:Order': ['Fix Bayonets!'] }, cut, 2, 'Order', ['Get Back in the Fight!'], squadDown)
  expect(unitPicksOf(advanced, cut, 2, 'Order', inBattle([undefined, [5]], 2))).toEqual(['Move! Move! Move!'])
  expect(advanced['[2]:Order']).toEqual(['Fix Bayonets!'])
})
