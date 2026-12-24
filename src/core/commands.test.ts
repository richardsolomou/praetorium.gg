import { describe, expect, it } from 'vitest'
import { FIXED_SECONDARIES, SECONDARIES_MAX, SETUP_STEP_MAX } from './battle'
import { ARMY_CHOICE_ALONGSIDE_MAX, commandSchema, missionAwardSchema, rosterPickSchema } from './commands'
import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from './unitNotes'

describe('roster pick schema', () => {
  const pick = (fields: { nickname?: string; note?: string }) => rosterPickSchema.safeParse({ entryId: 'intercessors', ...fields }).success

  it('accepts a nickname at its length limit', () => {
    expect(pick({ nickname: 'n'.repeat(UNIT_NICKNAME_MAX_LENGTH) })).toBe(true)
  })

  it('refuses a nickname over its length limit', () => {
    expect(pick({ nickname: 'n'.repeat(UNIT_NICKNAME_MAX_LENGTH + 1) })).toBe(false)
  })

  it('accepts a note at its length limit', () => {
    expect(pick({ note: 'n'.repeat(UNIT_NOTE_MAX_LENGTH) })).toBe(true)
  })

  it('refuses a note over its length limit', () => {
    expect(pick({ note: 'n'.repeat(UNIT_NOTE_MAX_LENGTH + 1) })).toBe(false)
  })

  it('keeps frozen unit nicknames and notes in an attached roster', () => {
    const command = {
      kind: 'attach-roster',
      roster: {
        name: 'Army',
        text: 'Alpha · Intercessor Squad — 80',
        built: {
          catalogueId: 'marines',
          revision: 'revision',
          limit: 2000,
          detachment: null,
          disposition: null,
          units: [{ key: '0-intercessors', name: 'Intercessor Squad', nickname: 'Alpha', note: 'Hold home.', points: 80, models: 5 }],
        },
      },
    }
    expect(commandSchema.parse(JSON.parse(JSON.stringify(command)))).toEqual(command)
  })

  it('reads an army waiving a rule only a later version knows, without that waiver', () => {
    const built = { catalogueId: 'marines', revision: 'revision', limit: 2000, detachment: null, disposition: null, units: [] }
    const command = {
      kind: 'attach-roster',
      roster: { name: 'Army', text: 'Army', built: { ...built, waivedRules: ['later-rule', 'warlord'] } },
    }
    expect(commandSchema.parse(command)).toMatchObject({ roster: { built: { waivedRules: ['warlord'] } } })
  })

  it('keeps the transport a frozen unit starts in', () => {
    const command = {
      kind: 'attach-roster',
      roster: {
        name: 'Army',
        text: 'Intercessor Squad — 80\nRhino — 75',
        built: {
          catalogueId: 'marines',
          revision: 'revision',
          limit: 2000,
          detachment: null,
          disposition: null,
          units: [
            { key: '0-intercessors', name: 'Intercessor Squad', points: 80, models: 5, startsEmbarkedIn: '1-rhino' },
            { key: '1-rhino', name: 'Rhino', points: 75, models: 1 },
          ],
        },
      },
    }
    expect(commandSchema.parse(command)).toEqual(command)
  })

  it('keeps a unit a pick fields by VS Data IDs', () => {
    const vs = {
      models: { 'host.squad.trooper': 9 },
      options: { 'host.squad.heavy': { 'host.squad.cannon': 1 } },
      warlord: 'host.squad.leader',
    }
    expect(rosterPickSchema.parse({ entryId: 'intercessors', vs })).toEqual({ entryId: 'intercessors', vs })
  })

  it('keeps the transport a saved pick starts in', () => {
    expect(rosterPickSchema.parse({ entryId: 'intercessors', embarkedIn: 1 })).toEqual({ entryId: 'intercessors', embarkedIn: 1 })
  })

  it('keeps a nickname and note through stored JSON', () => {
    const annotated = { entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' }
    expect(rosterPickSchema.parse(JSON.parse(JSON.stringify(annotated)))).toEqual(annotated)
  })
})

describe('command schema', () => {
  it('round trips automatic format configuration through stored JSON', () => {
    const command = {
      kind: 'configure-battle',
      limit: null,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      clockLimitMinutes: null,
    }
    expect(commandSchema.parse(JSON.parse(JSON.stringify(command)))).toEqual(command)
  })

  it('accepts a battle-round stratagem limit from a prepared card', () => {
    const command = {
      kind: 'set-prep',
      stratagems: [{ key: 'titan-killer', name: 'Titan Killer', cp: 1, limit: 'battle-round' }],
      secondaries: [],
      primary: null,
      secondaryMode: 'tactical',
    }
    expect(commandSchema.safeParse(command).success).toBe(true)
  })

  it('reads New Orders without a stratagem key, as the mission rule is stored', () => {
    const command = { kind: 'use-new-orders', secondaryKey: 'a', secondary: { key: 'b', name: 'Bring It Down' } }
    expect(commandSchema.parse(JSON.parse(JSON.stringify(command)))).toMatchObject(command)
  })

  it('keeps the transport key on an embarked formation command', () => {
    const command = { kind: 'set-unit-formation', unitKey: 'squad', formation: 'embarked', transportKey: 'rhino' }
    expect(commandSchema.parse(command)).toEqual(command)
  })
  it('keeps old team-battle logs readable and accepts an explicit four-seat battle', () => {
    const legacy = {
      kind: 'configure-battle' as const,
      limit: 2_000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    expect(commandSchema.parse(legacy)).toEqual(legacy)
    expect(commandSchema.parse({ ...legacy, playerCount: 4 })).toEqual({ ...legacy, playerCount: 4 })
  })
  it('keeps allies sharing their points on a team battle', () => {
    const command = {
      kind: 'configure-battle',
      limit: 2_000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      playerCount: 4,
      armyPoints: [1_000, 1_000],
      sharedArmyPoints: true,
      clockLimitMinutes: null,
    }
    expect(commandSchema.parse(command)).toEqual(command)
  })
  it('keeps frozen roster-card details on an attached roster', () => {
    const command = {
      kind: 'attach-roster' as const,
      roster: {
        name: 'Awakened Dynasty',
        text: 'Overlord — 85',
        built: {
          catalogueId: 'necrons',
          revision: 'revision',
          limit: 2_000,
          strategicReserveLimit: 1_000,
          detachment: 'Awakened Dynasty',
          disposition: 'reconnaissance',
          detachmentIds: ['profile-detachment-option-470a-6daa-9014-12df-f261-3980-2765-e3be'],
          picks: [{ entryId: 'overlord', choices: { weapon: 'blade' } }],
          units: [
            {
              key: '0-overlord',
              entryId: 'overlord',
              name: 'Overlord',
              points: 85,
              models: 1,
              group: 'character' as const,
              wargear: [{ name: "Overlord's blade", count: 1 }],
              enhancements: ['Veil of Darkness'],
              upgrades: [],
              joined: [{ label: 'Leading', name: 'Immortals' }],
              strategicReserveExempt: true,
              transportRule: 'This model has a transport capacity of 12 models.',
            },
            {
              key: 'scythe',
              entryId: 'night-scythe',
              name: 'Night Scythe',
              points: 145,
              models: 1,
              keywords: ['Vehicle', 'Transport'],
              transport: true,
              transportAbility: 'necrons.night-scythe.transport',
            },
          ],
        },
      },
    }

    expect(commandSchema.parse(command)).toEqual(command)
  })

  it('does not trust a caller-supplied reserve exemption', () => {
    expect(
      commandSchema.parse({
        kind: 'set-unit-formation',
        unitKey: 'unit',
        formation: 'strategic-reserves',
        reserveExemption: 'redeploy',
      }),
    ).toEqual({ kind: 'set-unit-formation', unitKey: 'unit', formation: 'strategic-reserves' })
  })

  it('accepts a server-created sealed event roster lock', () => {
    expect(commandSchema.parse({ kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament' })).toEqual({
      kind: 'lock-sealed-event-rosters',
      sealedEventToken: 'tournament',
    })
  })

  it('accepts the event behind a sealed event roster lock', () => {
    expect(commandSchema.parse({ kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament', eventToken: 'event' })).toEqual({
      kind: 'lock-sealed-event-rosters',
      sealedEventToken: 'tournament',
      eventToken: 'event',
    })
  })

  it('rejects a setup section outside the wizard', () => {
    // Bound by the constant rather than a number, so adding a section moves both together.
    expect(commandSchema.safeParse({ kind: 'set-setup-step', step: SETUP_STEP_MAX }).success).toBe(true)
    expect(commandSchema.safeParse({ kind: 'set-setup-step', step: SETUP_STEP_MAX + 1 }).success).toBe(false)
  })

  it('rejects an army-wide pick that keeps more options beside it than any rule offers', () => {
    const use = (count: number) =>
      commandSchema.safeParse({
        kind: 'use-army-choice',
        rule: 'Blessings of Khorne',
        option: null,
        alongside: Array.from({ length: count }, (_, at) => `Blessing ${at}`),
      }).success
    expect([use(ARMY_CHOICE_ALONGSIDE_MAX), use(ARMY_CHOICE_ALONGSIDE_MAX + 1)]).toEqual([true, false])
  })

  it('accepts a player target on a live action', () => {
    expect(commandSchema.parse({ kind: 'advance', playerId: 'alice' })).toEqual({ kind: 'advance', playerId: 'alice' })
    expect(commandSchema.parse({ kind: 'request-advance', playerId: 'alice' })).toEqual({ kind: 'request-advance', playerId: 'alice' })
    expect(commandSchema.parse({ kind: 'cancel-advance', playerId: 'alice' })).toEqual({ kind: 'cancel-advance', playerId: 'alice' })
    expect(commandSchema.parse({ kind: 'acknowledge-scoring', playerId: 'alice' })).toEqual({
      kind: 'acknowledge-scoring',
      playerId: 'alice',
    })
  })

  it('accepts settling the previous turn', () => {
    expect(commandSchema.parse({ kind: 'settle-opponent-turn' })).toEqual({ kind: 'settle-opponent-turn' })
  })

  it('accepts resolving a tactical hand with or without its CP choice', () => {
    expect(commandSchema.parse({ kind: 'resolve-tactical-hand' })).toEqual({ kind: 'resolve-tactical-hand' })
    expect(commandSchema.parse({ kind: 'resolve-tactical-hand', keys: ['beacon'], gainCp: true, playerId: 'alice' })).toEqual({
      kind: 'resolve-tactical-hand',
      keys: ['beacon'],
      gainCp: true,
      playerId: 'alice',
    })
  })

  it('records when tactical secondaries were selected instead of drawn at random', () => {
    const command = {
      kind: 'draw-secondaries' as const,
      secondaries: [{ key: 'beacon', name: 'Establish Locus' }],
      selected: true as const,
    }
    expect(commandSchema.parse(command)).toEqual(command)
    expect(commandSchema.parse({ kind: 'acknowledge-draw', playerId: 'alice' })).toEqual({ kind: 'acknowledge-draw', playerId: 'alice' })
  })

  it('records New Orders as one replacement action', () => {
    const command = {
      kind: 'use-new-orders' as const,
      stratagemKey: 'new-orders',
      secondaryKey: 'beacon',
      secondary: { key: 'area-denial', name: 'Area Denial' },
      playerId: 'alice',
    }
    expect(commandSchema.parse(command)).toEqual(command)
  })

  it('only lets scoring settlements complete a secondary', () => {
    expect(
      commandSchema.safeParse({
        kind: 'score-settlement',
        scores: [{ category: 'secondary', key: 'beacon', delta: 4, status: 'discarded' }],
      }).success,
    ).toBe(false)
  })

  it('accepts every active mission in one scoring settlement', () => {
    const command = {
      kind: 'score-settlement' as const,
      scores: [
        { category: 'primary' as const, delta: 5 },
        { category: 'secondary' as const, key: 'behind-enemy-lines', delta: 3 },
        { category: 'secondary' as const, key: 'engage-on-all-fronts', delta: 3 },
        { category: 'secondary' as const, key: 'area-denial', delta: 2 },
      ],
    }

    expect(commandSchema.parse(command)).toEqual(command)
  })
})

describe('the round a settlement names', () => {
  const settlement = (round?: number) => ({
    kind: 'score-settlement' as const,
    scores: [{ category: 'primary' as const, delta: 3 }],
    ...(round === undefined ? {} : { round }),
  })

  it('carries a named battle round across the wire', () => {
    expect(commandSchema.parse(settlement(1))).toMatchObject({ round: 1 })
  })

  it('leaves a settlement that names none without one', () => {
    expect(commandSchema.parse(settlement())).not.toHaveProperty('round')
  })

  it('refuses a round outside the battle', () => {
    expect(commandSchema.safeParse(settlement(0)).success).toBe(false)
    expect(commandSchema.safeParse(settlement(6)).success).toBe(false)
  })

  /**
   * The schema parses stored logs, so it bounds what was ever written — not what the
   * rule allows today. Tightening it to the rule refuses to read battles that were
   * settled under the old one, which is a data-compatibility break, not a fix.
   */
  it('still reads a hand settled when more fixed secondaries were allowed', () => {
    const card = (key: string) => ({ key, name: key })
    const prep = {
      stratagems: [],
      secondaries: Array.from({ length: SECONDARIES_MAX }, (_, at) => card(`card-${at}`)),
      primary: null,
      secondaryMode: 'fixed' as const,
    }

    expect(SECONDARIES_MAX).toBeGreaterThan(FIXED_SECONDARIES)
    expect(commandSchema.safeParse({ kind: 'set-prep', ...prep }).success).toBe(true)
  })
})

it('accepts the longest VS Data layout and Stratagem IDs a battle records', () => {
  expect([
    commandSchema.safeParse({
      kind: 'set-battlefield',
      patternId: 'chapter-approved-2026-2027.tipping-point',
      terrainLayoutId: 'chapter-approved-2026-2027.priority-assets-priority-assets-layout-a',
    }).success,
    commandSchema.safeParse({ kind: 'use-stratagem', key: 'adeptus-custodes.shield-captain-in-allarus-terminator-armour.teleport-strike' })
      .success,
  ]).toEqual([true, true])
})

it('reads an award a battle logged with the cumulative flag it no longer keeps', () => {
  const award = {
    vp: 2,
    per: null,
    mode: null,
    max: null,
    group: null,
    criteria: null,
    cumulative: true,
    trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'your-turn', roundMin: null, roundMax: null },
  }
  expect(missionAwardSchema.safeParse(award).success).toBe(true)
})

it('keeps how a battle began and the other side’s cards that deal its missions, which its log reads back', () => {
  const cards = { stratagems: [], secondaries: [], secondaryDeck: [{ key: 'a', name: 'A' }], primary: null, secondaryMode: 'tactical' }
  const begin = { kind: 'begin-battle', firstPlayerId: 'alice', missions: 'later' }
  const deal = { kind: 'set-prep', ...cards, deals: { ...cards, playerId: 'bob' } }
  expect([commandSchema.parse(begin), commandSchema.parse(deal)]).toEqual([begin, deal])
})
