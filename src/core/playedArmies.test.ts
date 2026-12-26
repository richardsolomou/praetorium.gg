import { describe, expect, it } from 'vitest'
import { type Command, reduceBattle } from './battle'
import { ALICE, BOB, builtRoster, log, PLAYERS } from './battle.fixtures'
import { matchesPlayedArmy, playedArmies, playedPriceable } from './playedArmies'
import { copiedArmy } from './rosterCopies'
import { battleDigest, type DigestSeat } from './battleDigest'
import type { StandingBattle } from './standings'

const built = {
  catalogueId: 'necrons',
  limit: 2_000,
  detachment: 'Awakened Dynasty',
  detachmentIds: ['awakened'],
  disposition: 'Purge the Foe',
  waivedRules: [],
}
const picks = [{ entryId: 'immortals', models: 10, note: 'Hold the left objective' }]
type SeatBuilt = DigestSeat['built']
const seat = (id: string, fielded: SeatBuilt = built, automated = false): DigestSeat => ({
  id,
  side: id === 'kieran' ? 0 : 1,
  automated,
  army: `${id} army`,
  built: fielded,
  copied: fielded && { catalogueId: fielded.catalogueId, detachmentIds: fielded.detachmentIds ?? [] },
  fielded: fielded ? ['immortals'] : [],
  unitCount: fielded ? 1 : 0,
  primary: 0,
  secondary: 0,
  score: 0,
  cpSpent: 0,
  matchup: { own: null, opposing: null },
  stratagems: [],
  cards: [],
  primaryCard: null,
})
const orks = { slug: 'orks', displayName: 'Orks', icon: null }
const necrons = { slug: 'necrons', displayName: 'Necrons', icon: null }
const summary = (scores = [85, 60], result: StandingBattle['result'] = null): StandingBattle => ({
  status: 'finished',
  playerIds: ['kieran', 'sam'],
  players: ['Kieran', 'Sam'],
  sides: [0, 1],
  scores,
  factions: [necrons, orks],
  result,
  lastActivity: 900,
})
const battle = (status: 'setup' | 'playing' | 'finished', players = [seat('kieran'), seat('sam')], summarized = summary()) =>
  playedArmies(
    {
      battle: { token: 'duel', createdAt: 100 },
      players: [
        { id: 'kieran', name: 'Kieran' },
        { id: 'sam', name: 'Sam' },
      ],
    },
    { status, lastCommandAt: 900, seats: players },
    summarized,
  )

describe('playedArmies', () => {
  it('records the card a side picked at setup for a list that names none', () => {
    const open = { ...seat('kieran', { ...built, disposition: null }), matchup: { own: 'Reconnaissance', opposing: null } }
    expect(battle('finished', [open, seat('sam')])[0]?.disposition).toBe('Reconnaissance')
  })

  it('lists every catalogue army a finished battle fielded', () => {
    expect(battle('finished').map((army) => army.player.name)).toEqual(['Kieran', 'Sam'])
  })

  it('lists nothing of a battle still being played', () => {
    expect(battle('playing')).toEqual([])
  })

  it('dates an army by when the battle ended', () => {
    expect(battle('finished')[0]?.playedAt).toBe(900)
  })

  it('leaves out a pasted list, which names no catalogue army', () => {
    expect(battle('finished', [seat('kieran', null), seat('sam')]).map((army) => army.player.id)).toEqual(['sam'])
  })

  it('leaves out a practice opponent', () => {
    expect(battle('finished', [seat('kieran'), seat('sam', built, true)]).map((army) => army.player.id)).toEqual(['kieran'])
  })

  it('leaves out an army that fielded a custom unit, as its list froze it', () => {
    const custom = builtRoster('House rules', ['Squad', 'Captain']) as Extract<Command, { kind: 'attach-roster' }>
    custom.roster.built!.units[1]!.custom = true
    const logged = log([ALICE, custom], [BOB, builtRoster('Plain', ['Squad'])])
    const [alice, bob] = battleDigest(reduceBattle(PLAYERS, logged), logged).seats
    expect([alice?.custom, bob?.custom]).toEqual([true, undefined])
    const seats = [
      { ...seat('kieran'), custom: alice?.custom },
      { ...seat('sam'), custom: bob?.custom },
    ]
    expect(battle('finished', seats).map((army) => army.player.id)).toEqual(['sam'])
  })

  it('keeps the rules version the army was fielded under', () => {
    expect(battle('finished', [seat('kieran', { ...built, catalogueId: 'mfm-14~necrons' })])[0]?.catalogueId).toBe('mfm-14~necrons')
  })
})

describe('playedArmies opponents', () => {
  it('names the opposing family whichever rules version it fielded', () => {
    const older = { ...built, catalogueId: 'mfm-14~orks' }
    expect(battle('finished', [seat('kieran'), seat('sam', older)])[0]?.against).toEqual(['orks'])
  })
})

describe('matchesPlayedArmy search', () => {
  const [army] = battle('finished')

  it('finds an army by its own faction', () => {
    expect(matchesPlayedArmy(army!, { q: 'Necrons' }, 0, 'Necrons')).toBe(true)
  })

  it('finds an army by the faction it played against', () => {
    expect(matchesPlayedArmy(army!, { q: 'vs Orks' }, 0)).toBe(true)
  })

  it('reads the faction after vs as the opponent, not the army', () => {
    expect(matchesPlayedArmy(army!, { q: 'vs Necrons' }, 0, 'Necrons')).toBe(false)
  })
})

describe('playedArmies outcome', () => {
  it('says the army that scored more won', () => {
    expect(battle('finished')[0]?.outcome.result).toBe('won')
  })

  it('says the army that scored less lost', () => {
    expect(battle('finished')[1]?.outcome.result).toBe('lost')
  })

  it('says an army level on points drew', () => {
    expect(battle('finished', undefined, summary([70, 70]))[0]?.outcome.result).toBe('drawn')
  })

  it('gives the army’s score before its opponent’s', () => {
    expect(battle('finished')[1]?.outcome).toMatchObject({ score: 60, opponentScore: 85 })
  })

  it('names the factions it played against', () => {
    expect(battle('finished')[0]?.outcome.opponents).toEqual([orks])
  })

  it('says an army whose player conceded lost, whatever the score', () => {
    expect(battle('finished', undefined, summary([85, 60], { concededBy: 'kieran' }))[0]?.outcome).toMatchObject({
      result: 'lost',
      conceded: true,
    })
  })
})

describe('copiedArmy', () => {
  const [army] = battle('finished')

  it('copies the army without its player’s notes', () => {
    expect(copiedArmy({ ...army!, picks }).picks).toEqual([{ entryId: 'immortals', models: 10 }])
  })

  it('copies the army without where its player planned to start its units', () => {
    const planned = [
      { entryId: 'immortals', embarkedIn: 1 },
      { entryId: 'ark', startsIn: 'strategic-reserves' as const },
    ]
    expect(copiedArmy({ ...army!, picks: planned }).picks).toEqual([{ entryId: 'immortals' }, { entryId: 'ark' }])
  })

  it('keeps the detachments and battle size it was fielded with', () => {
    expect(copiedArmy({ ...army!, picks })).toMatchObject({ detachmentIds: ['awakened'], limit: 2_000, disposition: 'Purge the Foe' })
  })
})

describe('playedPriceable', () => {
  it('prices an army on the catalogue, detachments and revision of the log its picks were read from', () => {
    const [army] = battle('finished')
    const fielded = { ...built, catalogueId: 'aeldari', detachmentIds: ['later'], pointsBudget: null, picks, playedAt: 5, revision: 9 }
    expect(playedPriceable(army!, fielded)).toMatchObject({
      catalogueId: 'aeldari',
      detachmentIds: ['later'],
      updatedAt: 9,
    })
  })
})

describe('playedArmies on a retired book', () => {
  // A Marine codex book ID retired-ids.json replaces, and its replacement; battle logs keep the ID they were fielded with.
  const retired = { ...built, catalogueId: '4eef-e313-1eea-94a6', detachmentIds: [] }
  const current = '2261-79a5-19d9-1668'
  const fielded = { ...seat('sam', retired), copied: copiedArmy({ ...retired, picks: [], playedAt: 900 }) }

  it('reads a copy a digest stored before a fold under the current faction, for the army and its opponents', () => {
    // A copy a digest stored when this early MFM 1.5 snapshot was still offered; edition-migrations.json folds it since.
    const stored = { ...seat('sam', retired), copied: { catalogueId: 'legacy-profiles~4eef-e313-1eea-94a6', detachmentIds: [] } }
    const [kieran, sam] = battle('finished', [seat('kieran'), stored])
    expect({ against: kieran?.against, copied: sam?.copied.catalogueId }).toEqual({ against: [current], copied: current })
  })

  it('reads a copy on a frozen book no fold covers under the current faction, keeping its book as stored', () => {
    // The early 11th edition Salamanders book, which book-names.json names and no fold covers.
    const stored = { ...seat('sam', retired), copied: { catalogueId: 'legacy-marine-old~4eef-e313-1eea-94a6', detachmentIds: [] } }
    const [kieran, sam] = battle('finished', [seat('kieran'), stored])
    expect({ against: kieran?.against, copied: sam?.copied }).toEqual({
      against: [current],
      copied: { catalogueId: 'legacy-marine-old~4eef-e313-1eea-94a6', detachmentIds: [], familyId: current },
    })
  })

  it('files the army and its opponents’ Against facet under its current faction, as its digest’s copy reads it', () => {
    const [kieran, sam] = battle('finished', [seat('kieran'), fielded])
    expect({ against: kieran?.against, copied: sam?.copied.catalogueId }).toEqual({ against: [current], copied: current })
  })
})
