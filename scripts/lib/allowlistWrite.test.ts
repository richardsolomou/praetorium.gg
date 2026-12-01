import { describe, expect, it } from 'vitest'
import { allowlisted } from './allowlistWrite'

const dominion = '1695-8d01-1159-9a13'
// The Dominion's flamer key, a hand correction the freezer keeps but refuses to derive: a fresh run lists it unmatched.
const flamer = 'f4c7-9742-3061-53a2/4230-7ed8-fd90-b9b6/277d-c75c-b09c-4dec|f7e0-497c-c3-ca00'
const handSet = {
  options: {
    'adepta-sororitas.dominion-squad.dominion-loadout': {
      'adepta-sororitas.dominion-squad.artificer-crafted-storm-bolter': -1,
      'adepta-sororitas.dominion-squad.ministorum-flamer': 1,
    },
  },
}
const banner = 'f4c7-9742-3061-53a2|f0bc-a7dc-a866-a19c'
const bannerValue = {
  options: { 'adepta-sororitas.dominion-squad.dominion-wargear': { 'adepta-sororitas.dominion-squad.simulacrum-imperialis': 1 } },
}
const unit = 'adepta-sororitas.dominion-squad'

const frozen = { [dominion]: { unit, choices: { [flamer]: handSet }, unmatched: [banner] } }
const derived = { [dominion]: { unit, choices: { [banner]: bannerValue }, unmatched: [flamer] } }

describe('an allowlisted freeze', () => {
  it('writes a key the allowlist names', () => {
    expect(allowlisted(frozen, derived, { [dominion]: [banner] }).units[dominion]!.choices[banner]).toEqual(bannerValue)
  })

  it('leaves a derived key the allowlist does not name unwritten and reports it pending', () => {
    const { units, pending } = allowlisted(frozen, derived, {})
    expect([banner in units[dominion]!.choices, pending]).toEqual([false, [`${dominion}\t${unit}\tkey added\t${banner}`]])
  })

  it('keeps a hand-set value the fresh run cannot derive, listed or not', () => {
    for (const allowlist of [{}, { [dominion]: [flamer] }] as Record<string, string[]>[]) {
      const written = allowlisted(frozen, derived, allowlist).units[dominion]!
      expect([written.choices[flamer], written.unmatched.includes(flamer)]).toEqual([handSet, false])
    }
  })

  it('writes a base only where the allowlist names it', () => {
    const opened = { [dominion]: { ...derived[dominion], base: { options: {} } } }
    const unmatchedBase = { [dominion]: { ...frozen[dominion], base: 'unmatched' as const } }
    expect([
      allowlisted(unmatchedBase, opened, {}).units[dominion]!.base,
      allowlisted(unmatchedBase, opened, { [dominion]: ['base'] }).units[dominion]!.base,
    ]).toEqual(['unmatched', { options: {} }])
  })
})
