import { describe, expect, it } from 'vitest'
import { SECONDARIES_MAX, SETUP_STEP_MAX } from './battleLimits'
import { FIXED_SECONDARIES } from './battleFormat'
import { ARMY_CHOICE_ALONGSIDE_MAX, commandSchema, missionAwardSchema } from './commands'
import { rosterPickSchema } from './pickSchemas'
import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from './unitNotes'

/** What a command or pick holds after it was stored as JSON and read back. */
const stored = (schema: typeof commandSchema | typeof rosterPickSchema, value: unknown) => schema.parse(JSON.parse(JSON.stringify(value)))
const attached = (built: object) => ({
  kind: 'attach-roster',
  roster: {
    name: 'Army',
    text: 'Army',
    built: { catalogueId: 'marines', revision: 'revision', limit: 2_000, detachment: null, disposition: null, units: [], ...built },
  },
})

describe('roster pick schema', () => {
  it.each([
    ['nickname', UNIT_NICKNAME_MAX_LENGTH],
    ['note', UNIT_NOTE_MAX_LENGTH],
  ])('holds a %s up to its length limit', (field, limit) => {
    const accepts = (length: number) => rosterPickSchema.safeParse({ entryId: 'intercessors', [field]: 'n'.repeat(length) }).success
    expect([accepts(limit), accepts(limit + 1)]).toEqual([true, false])
  })

  it.each([
    [
      'a unit fielded by VS Data IDs',
      {
        vs: {
          models: { 'host.squad.trooper': 9 },
          options: { 'host.squad.heavy': { 'host.squad.cannon': 1 } },
          warlord: 'host.squad.leader',
        },
      },
    ],
    ['the transport it starts in', { embarkedIn: 1 }],
    ['the reserves it starts in', { startsIn: 'deep-strike' }],
    ['a nickname and note', { nickname: 'Alpha', note: 'Hold home.' }],
  ])('keeps %s', (_, kept) => {
    const pick = { entryId: 'intercessors', ...kept }
    expect(stored(rosterPickSchema, pick)).toEqual(pick)
  })
})

describe('command schema', () => {
  it('fields and deploys a unit whose VS Data ID is longer than a catalogue ID', () => {
    const entryId = 'vs:adeptus-custodes.custodian-guard-sodality-with-pyrithite-spears'
    const unitKey = `12-${entryId}`
    const unit = { key: unitKey, entryId, name: 'Custodian Guard Sodality', points: 215, models: 3 }
    expect(commandSchema.parse(attached({ units: [unit] }))).toMatchObject({ roster: { built: { units: [{ key: unitKey, entryId }] } } })
    expect(commandSchema.safeParse({ kind: 'deploy-unit', unitKey, deployed: true }).success).toBe(true)
  })

  it('reads an army waiving a rule only a later version knows, without that waiver', () => {
    expect(commandSchema.parse(attached({ waivedRules: ['later-rule', 'warlord'] }))).toMatchObject({
      roster: { built: { waivedRules: ['warlord'] } },
    })
  })

  const configured = {
    kind: 'configure-battle',
    limit: 2_000,
    missionPackId: null,
    terrainLayoutId: null,
    twistId: null,
    clockLimitMinutes: null,
  }
  const cards = { stratagems: [], secondaries: [], secondaryDeck: [{ key: 'a', name: 'A' }], primary: null, secondaryMode: 'tactical' }

  it.each<[string, object]>([
    [
      'frozen unit nicknames and notes',
      attached({
        units: [{ key: '0-intercessors', name: 'Intercessor Squad', nickname: 'Alpha', note: 'Hold home.', points: 80, models: 5 }],
      }),
    ],
    [
      'the transport a frozen unit starts in',
      attached({
        units: [
          { key: '0-intercessors', name: 'Intercessor Squad', points: 80, models: 5, startsEmbarkedIn: '1-rhino' },
          { key: '1-rhino', name: 'Rhino', points: 75, models: 1 },
        ],
      }),
    ],
    [
      'frozen roster-card details',
      attached({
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
            group: 'character',
            wargear: [{ name: "Overlord's blade", count: 1 }],
            enhancements: ['Veil of Darkness'],
            upgrades: [],
            joined: [{ label: 'Leading', name: 'Immortals' }],
            strategicReserveExempt: true,
            arrivesEarly: true,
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
          {
            key: '2-team',
            entryId: 'kill-team',
            name: 'Aquila Kill Team',
            points: 100,
            models: 5,
            embarksWithOwnUnit: { models: ['kill-team.gravis-veteran'], keywords: ['Infantry', 'Kill Team'], space: 2 },
          },
          {
            key: 'cyclops',
            entryId: 'cyclops',
            name: 'Cyclops Demolition Vehicle',
            points: 25,
            models: 1,
            embarksAs: [{ as: ['INFANTRY'], within: ['ASTRA MILITARUM'], space: 7 }],
          },
        ],
      }),
    ],
    ['automatic format configuration', { ...configured, limit: null }],
    ['a team battle logged before seats were counted', { ...configured, teamBattle: true }],
    ['a four-seat team battle', { ...configured, teamBattle: true, playerCount: 4 }],
    [
      'allies sharing their points on a team battle',
      { ...configured, teamBattle: true, playerCount: 4, armyPoints: [1_000, 1_000], sharedArmyPoints: true },
    ],
    [
      'the transport of an embarked formation',
      { kind: 'set-unit-formation', unitKey: 'squad', formation: 'embarked', transportKey: 'rhino' },
    ],
    ['a sealed event roster lock', { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament' }],
    [
      'the event behind a sealed event roster lock',
      { kind: 'lock-sealed-event-rosters', sealedEventToken: 'tournament', eventToken: 'event' },
    ],
    ['the player of an advance', { kind: 'advance', playerId: 'alice' }],
    ['the player of an advance request', { kind: 'request-advance', playerId: 'alice' }],
    ['the player of a cancelled advance request', { kind: 'cancel-advance', playerId: 'alice' }],
    ['the player of acknowledged scoring', { kind: 'acknowledge-scoring', playerId: 'alice' }],
    ['the player of an acknowledged draw', { kind: 'acknowledge-draw', playerId: 'alice' }],
    ['settling the previous turn', { kind: 'settle-opponent-turn' }],
    ['resolving a tactical hand without its CP choice', { kind: 'resolve-tactical-hand' }],
    ['resolving a tactical hand with its CP choice', { kind: 'resolve-tactical-hand', keys: ['beacon'], gainCp: true, playerId: 'alice' }],
    [
      'tactical secondaries selected instead of drawn at random',
      { kind: 'draw-secondaries', secondaries: [{ key: 'beacon', name: 'Establish Locus' }], selected: true },
    ],
    [
      'New Orders as one replacement action',
      {
        kind: 'use-new-orders',
        stratagemKey: 'new-orders',
        secondaryKey: 'beacon',
        secondary: { key: 'area-denial', name: 'Area Denial' },
        playerId: 'alice',
      },
    ],
    [
      'every active mission in one scoring settlement',
      {
        kind: 'score-settlement',
        scores: [
          { category: 'primary', delta: 5 },
          { category: 'secondary', key: 'behind-enemy-lines', delta: 3 },
          { category: 'secondary', key: 'engage-on-all-fronts', delta: 3 },
          { category: 'secondary', key: 'area-denial', delta: 2 },
        ],
      },
    ],
    ['how a battle began', { kind: 'begin-battle', firstPlayerId: 'alice', missions: 'later' }],
    ['the other side’s cards that deal its missions', { kind: 'set-prep', ...cards, deals: { ...cards, playerId: 'bob' } }],
  ])('keeps %s', (_, command) => {
    expect(stored(commandSchema, command)).toEqual(command)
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
    expect(stored(commandSchema, command)).toMatchObject(command)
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

  it('only lets scoring settlements complete a secondary', () => {
    expect(
      commandSchema.safeParse({
        kind: 'score-settlement',
        scores: [{ category: 'secondary', key: 'beacon', delta: 4, status: 'discarded' }],
      }).success,
    ).toBe(false)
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
