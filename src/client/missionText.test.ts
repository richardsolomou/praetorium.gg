import { describe, expect, it } from 'vitest'
import { alternatives, appliesInMode, awardLimit, awardTotal, counted, payoutJoin } from './missionText'

describe('which payouts apply to a hand', () => {
  it.each(['tactical', 'fixed'])('includes standard payouts in a %s hand', (mode) => {
    expect(appliesInMode({ mode: 'standard' }, mode)).toBe(true)
  })

  it.each([
    ['fixed', 'tactical'],
    ['tactical', 'fixed'],
  ])('excludes %s payouts from a %s hand', (awardMode, mode) => {
    expect(appliesInMode({ mode: awardMode }, mode)).toBe(false)
  })
})

const per = (vp: number, max: number | null) => ({ vp, max, per: 'enemy-unit-destroyed-this-turn' })

describe('what a payout is worth', () => {
  it('counts on past the last whole multiple of a ceiling', () => {
    expect(awardLimit(per(2, 5))).toBe(3)
  })

  it('leaves an uncapped payout unbounded', () => {
    expect(awardLimit(per(3, null))).toBeNull()
  })

  it.each([
    { pays: 'nothing when the condition was not met', award: per(2, 5), count: 0, total: 0 },
    { pays: 'per something up to the ceiling', award: per(2, 5), count: 2, total: 4 },
    { pays: 'no more than the ceiling', award: per(2, 5), count: 3, total: 5 },
    { pays: 'every count of an uncapped payout', award: per(3, null), count: 4, total: 12 },
    { pays: 'a flat payout once however many times it is counted', award: { vp: 5, max: null, per: null }, count: 3, total: 5 },
  ])('pays $pays', ({ award, count, total }) => {
    expect(awardTotal(award, count)).toBe(total)
  })
})

describe('how a card pays', () => {
  const tier = (group: string | null, each: string | null = null) => ({ group, per: each })

  it.each([
    { payouts: 'payouts the card grouped together', one: tier('centre-hold'), other: tier('centre-hold'), tiers: true },
    { payouts: 'payouts it never grouped', one: tier(null), other: tier(null), tiers: false },
    { payouts: 'payouts in different groups', one: tier('fronts-fixed'), other: tier('fronts-tactical'), tiers: false },
  ])('treats $payouts as tiers of one thing: $tiers', ({ one, other, tiers }) => {
    expect(alternatives(one, other)).toBe(tiers)
  })

  it('counts a payout per something the card left ungrouped', () => {
    expect(counted(tier(null, 'controlled-objective'))).toBe(true)
  })

  it('asks which tier rather than how many when the card grouped them', () => {
    expect(counted(tier('beacon-position', 'beacon-unit-on-battlefield-not-in-own-territory'))).toBe(false)
  })

  it('labels grouped payouts as alternatives and an independent one as additional', () => {
    expect([payoutJoin(tier('centre-hold'), tier('centre-hold')), payoutJoin(tier(null), tier('centre-hold'))]).toEqual(['or', 'plus'])
  })
})
