import { describe, expect, it } from 'vitest'
import type { MissionAward } from './missionText'
import {
  type AwardTrigger,
  capRoom,
  cardsDue,
  cardsDueFromTheirTurn,
  dueNow,
  finishesOnScore,
  momentsPassed,
  nextDraw,
  settleAgainstCaps,
  turnPrompt,
} from './scoring'

const ANY: AwardTrigger = { timing: null, phase: null, playerTurn: null, roundMin: null, roundMax: null }
const trigger = (overrides: Partial<AwardTrigger>): AwardTrigger => ({ ...ANY, ...overrides })
const payout = (vp: number, on: Partial<AwardTrigger>): MissionAward => ({
  vp,
  per: null,
  mode: null,
  max: null,
  group: null,
  criteria: null,
  trigger: trigger(on),
})
const card = (key: string, category: 'primary' | 'secondary', ...awards: MissionAward[]) => ({ key, name: key, category, awards })
const at = (phase: string, round = 1, rounds = 5) => ({ phase, round, rounds })

describe('when a mission is asked about', () => {
  it('settles only the phase when a turn still has phases left', () => {
    expect(momentsPassed(at('command'))).toEqual(['end-of-phase'])
  })

  it('settles the turn as well when the last phase of it ends', () => {
    expect(momentsPassed(at('end'))).toContain('end-of-turn')
  })

  it('settles the battle when the last round ends', () => {
    expect(momentsPassed({ ...at('end', 5), endOfBattle: true })).toContain('end-of-battle')
  })

  it('leaves the battle unsettled before the last round', () => {
    expect(momentsPassed(at('end', 4))).not.toContain('end-of-battle')
  })

  it.each<{ asks: string; on: Partial<AwardTrigger>; when: ReturnType<typeof at>; own: boolean; due?: true }>([
    { asks: 'about an end-of-turn card as the turn is passed', on: { timing: 'end-of-turn' }, when: at('end'), own: true, due: true },
    { asks: 'nothing of an end-of-turn card partway through the turn', on: { timing: 'end-of-turn' }, when: at('shooting'), own: true },
    {
      asks: 'about a command-phase card as the command phase ends',
      on: { timing: 'end-of-phase', phase: 'command' },
      when: at('command'),
      own: true,
      due: true,
    },
    {
      asks: 'nothing of a command-phase card at the end of another phase',
      on: { timing: 'end-of-phase', phase: 'command' },
      when: at('fight'),
      own: true,
    },
    {
      asks: 'nothing of a card that only pays on your own turn during theirs',
      on: { timing: 'end-of-turn', playerTurn: 'your-turn' },
      when: at('end'),
      own: false,
    },
    {
      asks: 'about an opponent-turn card during their turn',
      on: { timing: 'end-of-turn', playerTurn: 'opponent-turn' },
      when: at('end'),
      own: false,
      due: true,
    },
    { asks: 'nothing before the round a card starts paying in', on: { timing: 'end-of-turn', roundMin: 2 }, when: at('end', 1), own: true },
    { asks: 'nothing after the round a card stops paying in', on: { timing: 'end-of-turn', roundMax: 1 }, when: at('end', 2), own: true },
    { asks: 'nothing of a payout the source gave no timing for', on: {}, when: at('end'), own: true },
  ])('asks $asks', ({ on, when, own, due = false }) => {
    expect(dueNow(trigger(on), when, own)).toBe(due)
  })

  it('drops a card whose payouts are all for another moment', () => {
    const cards = [card('later', 'secondary', payout(3, { timing: 'end-of-turn' }))]
    expect(cardsDue(at('command'), true, cards)).toEqual([])
  })

  it('keeps only the payouts that are due on a card that has several', () => {
    const cards = [card('mixed', 'primary', payout(2, { timing: 'end-of-turn' }), payout(3, { timing: 'end-of-phase', phase: 'command' }))]
    expect(cardsDue(at('command'), true, cards)[0]?.awards.map((award) => award.vp)).toEqual([3])
  })

  it('keeps primary scoring in the command phase through round 4', () => {
    const cards = [card('primary', 'primary', payout(5, { timing: 'end-of-phase', phase: 'command', playerTurn: 'your-turn' }))]
    expect(cardsDue(at('command', 4), true, cards)).toHaveLength(1)
    expect(cardsDue(at('end', 4), true, cards)).toEqual([])
  })

  it('moves primary scoring to the end of your turn in round 5', () => {
    const cards = [card('primary', 'primary', payout(5, { timing: 'end-of-phase', phase: 'command', playerTurn: 'your-turn' }))]
    expect(cardsDue(at('command', 5), true, cards)).toEqual([])
    expect(cardsDue(at('end', 5), true, cards)).toHaveLength(1)
    expect(cardsDue(at('end', 5), false, cards)).toEqual([])
  })

  it('offers the fifth-round fallback only for a card drawn after the opponent’s final turn', () => {
    const cards = [card('beacon', 'secondary', payout(5, { timing: 'end-of-turn-or-final-round', playerTurn: 'opponent-turn' }))]
    expect(cardsDue(at('end', 5), true, cards, [])).toEqual([])
    expect(cardsDue(at('end', 5), true, cards, ['beacon'])).toHaveLength(1)
    expect(cardsDue(at('end', 4), true, cards, ['beacon'])).toEqual([])
    expect(cardsDueFromTheirTurn(5, 5, cards, ['beacon'])).toHaveLength(1)
  })

  it('settles an opponent-turn card from the final turn before the battle ends', () => {
    const cards = [card('vigil', 'secondary', payout(5, { timing: 'end-of-turn', playerTurn: 'opponent-turn' }))]
    expect(cardsDueFromTheirTurn(5, 5, cards, ['vigil'], true)).toHaveLength(1)
  })

  it('settles an either-turn card from their turn as well as your own', () => {
    const cards = [card('kills', 'secondary', payout(2, { timing: 'end-of-turn', playerTurn: 'either' }))]
    expect(cardsDueFromTheirTurn(1, 5, cards, ['kills'])).toHaveLength(1)
  })

  it('asks nothing of Punishment for a turn played before its side had condemned a unit', () => {
    const punishment = {
      ...card('punishment', 'primary', payout(5, { timing: 'end-of-turn', playerTurn: 'either' })),
      selection: 'punishment' as const,
    }
    expect(cardsDueFromTheirTurn(1, 5, [punishment], [], false, undefined, false)).toEqual([])
    expect(cardsDueFromTheirTurn(1, 5, [punishment], [], false, undefined, true)).toHaveLength(1)
  })

  it('leaves your own-turn cards to your own turn', () => {
    const cards = [card('mine', 'secondary', payout(3, { timing: 'end-of-turn', playerTurn: 'your-turn' }))]
    expect(cardsDueFromTheirTurn(1, 5, cards, ['mine'])).toEqual([])
  })

  it('judges their turn against the round it was played in', () => {
    const cards = [card('late', 'secondary', payout(3, { timing: 'end-of-turn', playerTurn: 'opponent-turn', roundMin: 2 }))]
    expect(cardsDueFromTheirTurn(1, 5, cards, ['late'])).toEqual([])
    expect(cardsDueFromTheirTurn(2, 5, cards, ['late'])).toHaveLength(1)
  })

  it('never asks about a card dealt after that turn had already ended', () => {
    const cards = [card('fresh', 'secondary', payout(2, { timing: 'end-of-turn', playerTurn: 'either' }))]
    expect(cardsDueFromTheirTurn(1, 5, cards, [])).toEqual([])
  })

  it('settles a final-round primary once at the end of its owner’s turn', () => {
    const cards = [card('primary', 'primary', payout(5, { timing: 'end-of-turn', playerTurn: 'opponent-turn' }))]

    expect(cardsDue(at('end', 5), true, cards)).toHaveLength(1)
    expect(cardsDueFromTheirTurn(5, 5, cards, [])).toEqual([])
  })
})

describe("drawing a turn's tactical cards", () => {
  const held = (...keys: string[]) => keys.map((key) => ({ key }))
  const deck = [{ key: 'a' }, { key: 'b' }, { key: 'c' }]

  it.each([
    { draws: 'a card when nothing has been drawn this turn', drawn: 0, allowed: 2, flying: [], hand: [], card: 'a' },
    { draws: 'another than the one already in flight', drawn: 0, allowed: 2, flying: ['a'], hand: [], card: 'b' },
    { draws: 'nothing once enough are in flight to cover the turn’s two', drawn: 0, allowed: 2, flying: ['a', 'b'], hand: [] },
    {
      draws: 'nothing once the turn has drawn its two, however large the kept hand is',
      drawn: 2,
      allowed: 2,
      flying: [],
      hand: ['a', 'b'],
    },
    { draws: 'an owed New Orders replacement beyond the usual two', drawn: 2, allowed: 3, flying: [], hand: ['a', 'b'], card: 'c' },
    { draws: 'another than a card held from an earlier turn', drawn: 0, allowed: 2, flying: [], hand: ['a'], card: 'b' },
  ])('asks for $draws', ({ drawn, allowed, flying, hand, card: next }) => {
    expect(nextDraw(drawn, allowed, new Set<string>(flying), held(...hand), deck)?.key).toBe(next)
  })

  it('asks for nothing once the deck is empty', () => {
    expect(nextDraw(0, 2, new Set(), [], [])).toBeNull()
  })
})

it.each([
  { scored: 'a tactical secondary that paid out', category: 'secondary', mode: 'tactical', points: 3, finished: true },
  { scored: 'a tactical secondary that paid nothing', category: 'secondary', mode: 'tactical', points: 0, finished: false },
  { scored: 'a fixed secondary', category: 'secondary', mode: 'fixed', points: 3, finished: false },
  { scored: 'the primary, which is played all battle', category: 'primary', mode: 'tactical', points: 5, finished: false },
] as const)('finishes $scored once scored: $finished', ({ category, mode, points, finished }) => {
  expect(finishesOnScore(category, mode, points)).toBe(finished)
})

describe('what a turn opens with', () => {
  it('deals the hand when their turn owed nothing', () => {
    expect(turnPrompt(0, true)).toBe('draw')
  })

  it('settles what their turn owed before dealing anything over it', () => {
    expect(turnPrompt(1, true)).toBe('owed')
  })

  it('opens with nothing when neither is waiting', () => {
    expect(turnPrompt(0, false)).toBeNull()
  })
})

describe('capRoom', () => {
  it('leaves a category alone when the mission states no ceiling', () => {
    expect(capRoom({ round: null, game: null }, { round: 4, game: 20 })).toBeNull()
  })

  it.each([
    { reports: 'the round ceiling and what is left of it', game: 50, scored: { round: 4, game: 20 }, room: ['round', 15, 11] },
    { reports: 'the battle ceiling when that is the tighter one', game: 50, scored: { round: 0, game: 45 }, room: ['battle', 50, 5] },
    // Next round frees the round's ceiling again.
    { reports: 'the round when both are equally tight', game: 50, scored: { round: 10, game: 45 }, room: ['round', 15, 5] },
    { reports: 'no negative room for a ceiling already passed', game: null, scored: { round: 18, game: 0 }, room: ['round', 15, 0] },
  ])('reports $reports', ({ game, scored, room: [scope, cap, room] }) => {
    expect(capRoom({ round: 15, game }, scored)).toEqual({ scope, cap, room })
  })
})

describe('settleAgainstCaps', () => {
  type Card = { key: string; category: 'primary' | 'secondary' }
  const primary: Card = { key: 'p', category: 'primary' }
  const first: Card = { key: 'a', category: 'secondary' }
  const second: Card = { key: 'b', category: 'secondary' }

  it.each([
    { banks: 'final awards beyond the ordinary round allowance', claimed: 15, final: 10, round: 0, battle: 20, scoring: [10, 10] },
    { banks: 'final awards within the remaining whole-battle allowance', claimed: 15, final: 10, round: 5, battle: 8, scoring: [8, 3] },
    { banks: 'no final points when the battle allowance is full', claimed: 10, final: 10, round: 0, battle: 0, scoring: [0, 0] },
  ])('banks $banks', ({ claimed, final, round, battle, scoring: [scoring, finalScoring] }) => {
    const settled = settleAgainstCaps(
      [{ card: primary, claimed, finalClaimed: final }],
      { primary: round, secondary: 15 },
      undefined,
      battle,
    )
    expect(settled).toEqual([{ card: primary, claimed, scoring, finalScoring }])
  })

  it.each([
    { banks: 'everything claimed when there is room for it', claimed: 10, room: 15, scoring: 10 },
    { banks: 'only what fits of what the board paid', claimed: 13, room: 11, scoring: 11 },
  ])('banks $banks', ({ claimed, room, scoring }) => {
    expect(settleAgainstCaps([{ card: primary, claimed }], { primary: room, secondary: 15 })).toEqual([{ card: primary, claimed, scoring }])
  })

  it('draws both cards of a category from the one shared pool', () => {
    expect(
      settleAgainstCaps(
        [
          { card: first, claimed: 8 },
          { card: second, claimed: 8 },
        ],
        { primary: 15, secondary: 10 },
      ),
    ).toEqual([
      { card: first, claimed: 8, scoring: 8 },
      { card: second, claimed: 8, scoring: 2 },
    ])
  })

  it('keeps one category out of the other’s pool', () => {
    expect(
      settleAgainstCaps(
        [
          { card: primary, claimed: 5 },
          { card: first, claimed: 5 },
        ],
        { primary: 0, secondary: 15 },
      ),
    ).toEqual([
      { card: primary, claimed: 5, scoring: 0 },
      { card: first, claimed: 5, scoring: 5 },
    ])
  })
})
