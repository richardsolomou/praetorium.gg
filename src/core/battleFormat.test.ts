import { describe, expect, it } from 'vitest'
import {
  battleSizeText,
  detachmentPointBudget,
  detachmentPointsError,
  factionOnlyFormat,
  fitsBattleSize,
  formatRules,
  rosterBattleFormat,
} from './battleFormat'

const recorded = [{ points: 2_000, detachmentPoints: 1, enhancements: 4 }]

describe('battle sizes', () => {
  it("allows the Detachment points the rules version's record states", () => {
    expect(detachmentPointBudget(2_000, recorded)).toBe(1)
  })

  it("says the recorded allowance in the battle size's Detachment points rule", () => {
    expect(formatRules(2_000, null, recorded).find((rule) => rule.id === 'detachment-points')?.hint).toBe(
      'Take one detachment at any cost, or multiple for up to 1 DP total',
    )
  })
})

describe('Combat Patrol battles', () => {
  const patrol = { limit: 0, detachmentIds: ['combat-patrol:necrons.amonhotekhs-guard'] }
  const points = { limit: 2_000, detachmentIds: ['necrons.awakened-dynasty'] }
  // As every battle created today is set up.
  const sized = { limit: null, teamBattle: false, sizeFromRosters: true, sizeFromSides: true }

  it('takes a patrol only at the size patrols make, where no other list fits, and never in a team battle', () => {
    const fits = (settings: Partial<Parameters<typeof fitsBattleSize>[0]>, built = patrol) =>
      fitsBattleSize({ ...sized, ...settings }, built)
    expect([fits({}), fits({ limit: 0 }), fits({ limit: 2_000 }), fits({ teamBattle: true }), fits({ limit: 0 }, points)]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ])
  })

  it.each([true, false])('plays patrols only against each other, one against one (sized by sides: %s)', (sizeFromSides) => {
    const table = (settings: { teamBattle?: boolean }, ...lists: { limit: number; detachmentIds: string[] }[]) =>
      ({
        settings: { ...sized, sizeFromSides, playerCount: 2, ...settings },
        players: lists.map((built, side) => ({ side, roster: { built } })),
      }) as unknown as Parameters<typeof rosterBattleFormat>[0]
    expect([
      rosterBattleFormat(table({}, patrol, patrol)),
      rosterBattleFormat(table({}, patrol, points)),
      rosterBattleFormat(table({ teamBattle: true }, patrol, patrol)),
    ]).toEqual([
      { limit: 0, problem: null },
      { limit: null, problem: 'mismatch' },
      { limit: null, problem: 'mismatch' },
    ])
    const sizeOf = (limit: number | null, other: typeof points) => {
      const state = table({}, patrol, other)
      return battleSizeText({ ...state, settings: { ...state.settings, limit } })
    }
    expect([sizeOf(0, patrol), sizeOf(null, points)]).toEqual(['Combat Patrol', null])
  })
})

describe('faction-only army size', () => {
  it('takes a battle sized by its lists from either side’s list with its budget, and has none before one', () => {
    const table = (opponent: { limit: number; pointsBudget: number } | null) => ({
      settings: { limit: null, sizeFromRosters: true },
      players: [
        { id: 'creator', roster: null },
        { id: 'opponent', roster: opponent && { built: opponent } },
      ],
    })
    expect([factionOnlyFormat(table(null)), factionOnlyFormat(table({ limit: 2000, pointsBudget: 1750 }))]).toEqual([
      null,
      { limit: 2000, pointsBudget: 1750 },
    ])
  })

  it('keeps the custom budget of the list already fielded at a battle of fixed size', () => {
    const table = {
      settings: { limit: 2000, sizeFromRosters: false },
      players: [{ roster: { built: { limit: 2000, pointsBudget: 1750 } } }, { roster: null }],
    }
    expect(factionOnlyFormat(table)).toEqual({ limit: 2000, pointsBudget: 1750 })
  })
})

describe('Incursion detachment points', () => {
  it.each([
    { points: [1], legal: true },
    { points: [2], legal: true },
    { points: [1, 1], legal: true },
    { points: [3], legal: true },
    { points: [2, 1], legal: false },
    { points: [3, 1], legal: false },
  ])('checks $points against the detachment allowance', ({ points, legal }) => {
    expect(
      detachmentPointsError(
        points.map((cost) => ({ points: cost })),
        detachmentPointBudget(1_000),
      ) === null,
    ).toBe(legal)
  })
})
