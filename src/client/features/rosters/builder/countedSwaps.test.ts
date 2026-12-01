import { describe, expect, it } from 'vitest'
import type { LoadoutChoice, LoadoutModel } from './loadoutModel'
import { countedCard, oneMore } from './countedSwaps'

const SPECIALS = ['Flamer', 'Grenade Launcher', 'Meltagun']

/** Ten troopers whose Lasguns give way to one of each special weapon, two in all for every ten models, as VS Data caps them. */
const squad = (taken: Record<string, number> = {}) => {
  const choice: LoadoutChoice = {
    key: 'specials',
    name: 'Trooper Lasgun',
    chosen: '',
    optional: true,
    carried: false,
    room: 2,
    ownSlot: true,
    uniform: false,
    owner: null,
    replaces: [{ name: 'Lasgun', count: 1, points: 0 }],
    caps: [
      ...SPECIALS.map((id) => ({ choices: [id], max: 1, each: 1, perModels: 10 })),
      { choices: SPECIALS, max: 2, each: 2, perModels: 10 },
    ],
    options: SPECIALS.map((name) => ({ id: name, name, points: 0, count: taken[name] ?? 0, min: 0, max: 1 })),
  }
  const model: LoadoutModel = {
    name: 'Trooper',
    fixed: [{ name: 'Lasgun', count: 10 }],
    members: [{ id: 'trooper', choiceKey: null, baseCount: 10 }],
    rows: choice.options.map((option) => ({ choiceKey: choice.key, optionId: option.id, name: option.name })),
  }
  return { choice, model }
}

describe('counted swaps', () => {
  it('says a squad’s caps once, before the first press', () => {
    const { choice, model } = squad()
    const group = countedCard(model, [choice], [])
      .flatMap(({ entries }) => entries)
      .find((entry) => entry.kind === 'group')
    expect(group?.kind === 'group' && group.group.line?.text).toBe('In place of Lasgun · 1 of each, 2 in all per 10 models')
  })

  it('takes no more once the group is full, rather than trading one away', () => {
    const taken = { Flamer: 1, 'Grenade Launcher': 1, Meltagun: 0 }
    expect(oneMore(squad(taken).choice, squad(taken).choice.options[2]!)(taken)).toBeNull()
  })
})
