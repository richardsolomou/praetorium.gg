import { expect, it } from 'vitest'
import { type Command, reduceBattle, sideDisposition, validate } from '../core/battle'
import { terrainMatchupIds } from '../contracts/terrainReference'
import { ALICE, BOB, NAMES, PLAYERS, builtRoster, factionOnly, log } from '../core/battle.fixtures'
import type { MissionAward } from '../core/scoring'
import {
  hydrateAuthoritativeAwards,
  resolvedMissionForSide,
  scoringCapError,
  battleRulesRefusal,
  setupReferenceError,
  withAuthoritativeAwards,
} from './battleRules'
import type { LoadedRules } from './rules'
import { appendWithRules, workspaceScreen } from './workspaceBattle'
import type { PrimaryReplacement } from '../contracts/missions'

const award: MissionAward = {
  vp: 10,
  per: null,
  max: null,
  mode: null,
  group: null,
  criteria: 'Final condition.',
  trigger: { timing: 'end-of-battle', phase: null, playerTurn: null, roundMin: null, roundMax: null },
}
const rules = {
  missions: new Map([
    [
      'reconnaissance|reconnaissance',
      {
        id: 'mission',
        name: 'Mission',
        roundCap: 15,
        gameCap: 45,
        secondaryRoundCap: 15,
        secondaryGameCap: 45,
        source: 'Test',
        packId: null,
        deploymentIds: [],
      },
    ],
  ]),
  fixedSecondaryCaps: new Map<string, number>(),
}
const state = () => {
  const value = reduceBattle(
    PLAYERS,
    log([ALICE, builtRoster('First', [])], [BOB, builtRoster('Second', [])], [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]),
  )
  value.round = 5
  value.phase = 'end'
  value.activePlayerId = BOB
  value.players[1]!.primaryCard = { key: 'mission', name: 'Mission', awards: [award] }
  value.players[1]!.primary = 15
  value.players[1]!.primaryByRound[4] = 15
  return value
}
const finalScore: Command = {
  kind: 'score-settlement',
  playerId: BOB,
  scores: [{ category: 'primary', delta: 10, final: { claims: [1], delta: 10 } }],
}

it('exempts a validated final award from the round ceiling', () => {
  expect(scoringCapError(state(), ALICE, finalScore, rules)).toBeNull()
})

it('retains the whole-battle ceiling on final awards', () => {
  const value = state()
  value.players[1]!.primary = 40
  expect(scoringCapError(value, ALICE, finalScore, rules)?.code).toBe('score-cap-battle')
})

it('allows a reduction while a total is already past its ceilings', () => {
  const value = state()
  value.players[1]!.primary = 50
  value.players[1]!.primaryByRound[4] = 20
  expect(scoringCapError(value, ALICE, { kind: 'score', playerId: BOB, category: 'primary', delta: -1 }, rules)).toBeNull()
})

it('caps the ordinary portion of a combined settlement', () => {
  expect(
    scoringCapError(
      state(),
      ALICE,
      { ...finalScore, scores: [{ category: 'primary', delta: 15, final: { claims: [1], delta: 10 } }] },
      rules,
    )?.code,
  ).toBe('score-cap-round')
})

it('refuses a caller-supplied final exemption before both final turns end', () => {
  const value = state()
  value.activePlayerId = ALICE
  expect(scoringCapError(value, ALICE, finalScore, rules)?.code).toBe('invalid-settlement')
})

it('does not count banked final awards toward later ordinary corrections', () => {
  const value = state()
  value.players[1]!.primary = 25
  value.players[1]!.primaryByRound[4] = 25
  value.players[1]!.finalPrimary = 10
  expect(scoringCapError(value, ALICE, { kind: 'score', playerId: BOB, category: 'primary', delta: 1 }, rules)?.code).toBe(
    'score-cap-round',
  )
})

it('does not subtract later final awards from an earlier round settlement', () => {
  const value = state()
  value.players[1]!.finalPrimary = 10
  value.players[1]!.primaryByRound[0] = 15
  expect(
    scoringCapError(value, ALICE, { kind: 'score-settlement', playerId: BOB, round: 1, scores: [{ category: 'primary', delta: 1 }] }, rules)
      ?.code,
  ).toBe('score-cap-round')
})

it('caps a missed score against the round it belongs to', () => {
  const value = state()
  value.players[1]!.primaryByRound[3] = 15
  expect(
    scoringCapError(
      value,
      ALICE,
      {
        kind: 'score-settlement',
        playerId: BOB,
        scores: [{ category: 'primary', delta: 1 }],
        missed: { round: 4, phase: 'end', turn: BOB },
      },
      rules,
    )?.message,
  ).toBe('that would score past battle round 4’s 15 VP cap for primary mission')
})

it('does not cap a missed score by the round being played', () => {
  expect(
    scoringCapError(
      state(),
      ALICE,
      {
        kind: 'score-settlement',
        playerId: BOB,
        scores: [{ category: 'primary', delta: 1 }],
        missed: { round: 4, phase: 'end', turn: BOB },
      },
      rules,
    ),
  ).toBeNull()
})

const selectionRules = {
  ...rules,
  missions: new Map(),
  primaries: [{ key: 'mission', name: 'Verified mission', awards: [award], selection: 'punishment' }],
  secondaries: [],
} as unknown as LoadedRules
const prepared = { primary: { key: 'mission', name: 'Caller name', selection: 'beacon' as const }, secondaries: [], secondaryDeck: [] }

it('takes nomination capability from the authoritative card rather than the caller', () => {
  expect(withAuthoritativeAwards(prepared, selectionRules).primary).toEqual({
    key: 'mission',
    name: 'Verified mission',
    awards: [award],
    selection: 'punishment',
  })
})

it('strips invented nomination metadata from an unknown card', () => {
  expect(withAuthoritativeAwards({ ...prepared, primary: { ...prepared.primary, key: 'invented' } }, selectionRules).primary).toEqual({
    key: 'invented',
    name: 'Caller name',
  })
})

it('does not opt an old battle into new compulsory choices during in-play preparation repair', () => {
  const battle = state()
  expect(withAuthoritativeAwards(prepared, selectionRules, battle.players[1]).primary?.selection).toBeUndefined()
})

it('preserves already frozen nomination capability during in-play preparation repair', () => {
  const battle = state()
  battle.players[1]!.primaryCard!.selection = 'punishment'
  expect(withAuthoritativeAwards(prepared, selectionRules, battle.players[1]).primary?.selection).toBe('punishment')
})

it('hydrates old awards without silently adding selection capability', () => {
  const battle = state()
  battle.players[1]!.primaryCard = { key: 'mission', name: 'Old mission' }
  hydrateAuthoritativeAwards(battle, selectionRules)
  expect(battle.players[1]!.primaryCard).toEqual({ key: 'mission', name: 'Verified mission', awards: [award], selection: undefined })
})

const manualBattle = (started = true) =>
  reduceBattle(
    PLAYERS,
    log(
      [
        ALICE,
        {
          kind: 'configure-battle',
          limit: 2000,
          missionPackId: null,
          terrainLayoutId: null,
          twistId: null,
          clockLimitMinutes: null,
          manual: true,
        },
      ],
      [ALICE, builtRoster('First', [])],
      [BOB, builtRoster('Second', [])],
      ...(started ? [[ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }] as [string, Command]] : []),
    ),
  )

it('does not cap points in a manually tracked battle', () => {
  const value = manualBattle()
  value.players[0]!.primaryByRound[0] = 15
  expect(scoringCapError(value, ALICE, { kind: 'score', category: 'primary', delta: 5 }, rules)).toBeNull()
})

it('caps the same points in a guided battle', () => {
  const value = state()
  value.round = 1
  value.players[1]!.primaryByRound[0] = 15
  expect(scoringCapError(value, BOB, { kind: 'score', category: 'primary', delta: 5 }, rules)?.code).toBe('score-cap-round')
})

it('resolves no primary mission for a manually tracked battle', () => {
  expect(resolvedMissionForSide(manualBattle(), rules as unknown as LoadedRules, 0)).toBeNull()
})

it('starts a manually tracked battle without a battlefield or mission cards', () => {
  const loaded = { ...rules, deployments: [], terrainLayouts: [], primaries: [], secondaries: [] } as unknown as LoadedRules
  expect(setupReferenceError(manualBattle(false), loaded)).toBeNull()
})

it('still asks a guided battle for its battlefield', () => {
  const loaded = { ...rules, deployments: [], terrainLayouts: [], primaries: [], secondaries: [] } as unknown as LoadedRules
  const guided = reduceBattle(PLAYERS, log([ALICE, builtRoster('First', [])], [BOB, builtRoster('Second', [])]))
  expect(setupReferenceError(guided, loaded)?.code).toBe('missing-deployment')
})

it('starts a practice battle whose every army is a faction and Detachment alone without a battlefield, but checks one it chose', () => {
  const loaded = { ...rules, deployments: [], terrainLayouts: [], primaries: [], secondaries: [] } as unknown as LoadedRules
  const armies: [string, Command][] = [
    [ALICE, factionOnly('First')],
    [ALICE, { ...factionOnly('Second'), playerId: BOB }],
  ]
  const rosterless = (...after: [string, Command][]) => reduceBattle(PLAYERS, log(...armies, ...after), undefined, [BOB])
  expect([
    validate(rosterless(), ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }),
    setupReferenceError(rosterless(), loaded)?.code ?? null,
    setupReferenceError(rosterless([ALICE, { kind: 'set-deployment', patternId: 'nowhere' }]), loaded)?.code,
  ]).toEqual([null, null, 'unknown-deployment'])
})

it('meets the current pack with the Game Datacards IDs a battle saved its battlefield by', () => {
  const saved = reduceBattle(PLAYERS, log([ALICE, builtRoster('First', [])], [BOB, builtRoster('Second', [])]))
  const dispositions = [0, 1].flatMap((side) => sideDisposition(saved, side) ?? [])
  const loaded = {
    ...rules,
    deployments: [{ id: 'chapter-approved-2026-2027.tipping-point', name: 'Tipping Point' }],
    terrainLayouts: [
      {
        id: 'chapter-approved-2026-2027.disruption-disruption-layout-b',
        matchupId: terrainMatchupIds(dispositions)[0],
        deploymentId: 'chapter-approved-2026-2027.tipping-point',
        geometry: { board: { width: 60, height: 44 }, areas: [] },
      },
    ],
    primaries: [],
    secondaries: [],
  } as unknown as LoadedRules
  saved.deploymentId = 'd1c7a63c-ff7f-4fc3-a998-a4e4dca7ce5d'
  saved.settings.terrainLayoutId = '95b63f18-2696-4d37-96a5-6ed2aedf3937'
  expect(setupReferenceError(saved, loaded)).toBeNull()
})

it('hydrates a card a battle saved by its Game Datacards ID from the current pack', () => {
  const battle = state()
  battle.players[1]!.secondaries = [{ key: 'b50dc2df-5fc8-419d-a15a-449879497fc7', name: 'Cleanse' }]
  const current = { ...selectionRules, secondaries: [{ key: 'chapter-approved-2026-2027.cleanse', name: 'Cleanse', awards: [award] }] }
  hydrateAuthoritativeAwards(battle, current as unknown as LoadedRules)
  expect(battle.players[1]!.secondaries[0]?.awards).toEqual([award])
})

const twisted = (replacesPrimary: PrimaryReplacement, twistPrimaryId?: string, twistPrimaries = true) => {
  const attach = (name: string, disposition: string): Command => {
    const command = builtRoster(name, []) as Extract<Command, { kind: 'attach-roster' }>
    return { ...command, roster: { ...command.roster, built: { ...command.roster.built!, disposition } } }
  }
  const battle = reduceBattle(
    PLAYERS,
    log(
      [
        ALICE,
        {
          kind: 'configure-battle',
          limit: 2000,
          missionPackId: 'pack',
          terrainLayoutId: null,
          twistId: 'twist',
          ...(twistPrimaries ? { twistPrimaries } : {}),
          ...(twistPrimaryId ? { twistPrimaryId } : {}),
          clockLimitMinutes: null,
        },
      ],
      [ALICE, attach('First', 'reconnaissance')],
      [BOB, attach('Second', 'purge')],
    ),
  )
  const mission = (id: string) => ({ ...rules.missions.get('reconnaissance|reconnaissance')!, id, name: id, packId: 'pack' })
  const loaded = {
    ...rules,
    missions: new Map([
      ['pack|reconnaissance|purge', mission('scout')],
      ['pack|purge|reconnaissance', mission('hunt')],
    ]),
    missionTwists: new Map([['pack', [{ id: 'twist', name: 'Twist', changesPrimary: true, replacesPrimary }]]]),
    primaries: [{ key: 'shared', name: 'Shared', awards: [] }],
    deployments: [],
    terrainLayouts: [],
    secondaries: [],
  } as unknown as LoadedRules
  return { battle, loaded }
}
const shared: PrimaryReplacement = {
  with: 'shared',
  candidates: ['shared'],
  agreement: true,
  roll: { die: 'D3', results: [{ roll: 1, primary: 'shared' }], reroll: [2, 3] },
}

it('gives each side its opponent’s primary under a twist that swaps them', () => {
  const { battle, loaded } = twisted({ with: 'opponents' })
  expect([0, 1].map((side) => resolvedMissionForSide(battle, loaded, side)?.id)).toEqual(['hunt', 'scout'])
})

it('keeps each side’s own primary in a battle set up before the twist was applied', () => {
  const { battle, loaded } = twisted({ with: 'opponents' }, undefined, false)
  expect([0, 1].map((side) => resolvedMissionForSide(battle, loaded, side)?.id)).toEqual(['scout', 'hunt'])
})

it('gives both sides the primary the table chose under a twist that shares one', () => {
  const { battle, loaded } = twisted(shared, 'shared')
  expect([0, 1].map((side) => resolvedMissionForSide(battle, loaded, side)?.name)).toEqual(['Shared', 'Shared'])
})

it('refuses to start until the table chooses the shared primary', () => {
  const { battle, loaded } = twisted(shared)
  expect(setupReferenceError(battle, loaded)?.code).toBe('twist-primary-unchosen')
})

// Combat Patrol pairs no Force Dispositions: each side plays the primary it picked by its Detachment, to the pack's caps (#3686).
it('gives each side of a Combat Patrol battle the primary it picked, and holds the battle until both have', () => {
  const pick = (key: string): Command => ({
    kind: 'set-prep',
    stratagems: [],
    secondaries: [],
    secondaryDeck: [],
    primary: { key, name: key, awards: [] },
    secondaryMode: 'fixed',
  })
  const patrol = (...picks: [string, Command][]) => onPatrol(2000, ...picks)
  const onPatrol = (limit: number, ...picks: [string, Command][]) =>
    reduceBattle(
      PLAYERS,
      log(
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit,
            missionPackId: 'combat-patrol',
            terrainLayoutId: null,
            twistId: null,
            clockLimitMinutes: null,
          },
        ],
        [ALICE, builtRoster('First', [])],
        [BOB, builtRoster('Second', [])],
        ...picks,
      ),
    )
  const primary = (key: string) => ({
    key,
    name: key,
    awards: [],
    detachment: { id: `necrons.${key}`, name: null, page: null },
    faction: null,
  })
  const loaded = {
    ...rules,
    missions: new Map(),
    detachmentPacks: [
      {
        id: 'combat-patrol',
        name: 'Combat Patrol',
        roundCap: 15,
        gameCap: 45,
        deploymentIds: ['combat-patrol.a'],
        primaries: [primary('strike'), primary('hold')],
      },
    ],
    deployments: [],
    terrainLayouts: [],
    primaries: [],
    secondaries: [],
  } as unknown as LoadedRules
  const picked = patrol([ALICE, pick('strike')], [BOB, pick('hold')])
  expect([
    setupReferenceError(patrol([ALICE, pick('strike')]), loaded)?.code,
    [0, 1].map((side) => {
      const mission = resolvedMissionForSide(picked, loaded, side)
      return mission && [mission.id, mission.roundCap, mission.gameCap, mission.deploymentIds]
    }),
    setupReferenceError(picked, loaded)?.code,
    // King of the Colosseum is played on its own primaries, never the pack's.
    setupReferenceError(onPatrol(600, [ALICE, pick('strike')], [BOB, pick('hold')]), loaded)?.code,
    // A build from before the pack deals no secondaries sends its deck, or another pack's primary, which would erase the pick.
    [pick('strike'), { ...pick('strike'), secondaryDeck: [{ key: 'card', name: 'Card', awards: [] }] }, pick('scout')].map(
      (command) => battleRulesRefusal(picked, ALICE, command, loaded)?.code ?? null,
    ),
  ]).toEqual([
    'mission-cards-unprepared',
    [
      ['strike', 15, 45, ['combat-patrol.a']],
      ['hold', 15, 45, ['combat-patrol.a']],
    ],
    'missing-deployment',
    'pack-format',
    [null, 'pack-format', 'pack-format'],
  ])
})

it('shows the caps of the pack a battle is played under beside its totals, and the conventional guides under none', () => {
  // A side whose dispositions meet in no mission of the pack reads these, so they come from the pack and not the side.
  const loaded = {
    ...rules,
    missions: new Map([
      ['pack|purge|purge', { ...rules.missions.get('reconnaissance|reconnaissance')!, gameCap: 40, secondaryGameCap: 35, packId: 'pack' }],
    ]),
    // A pack VS Data leaves a cap of `unresolved` compiles it to null, as a download from before the field omits it.
    detachmentPacks: [
      { id: 'patrol', name: 'Patrol', roundCap: 15, gameCap: 30, secondaryGameCap: 25, primaries: [] },
      { id: 'unstated', name: 'Unstated', roundCap: null, gameCap: 30, primaries: [] },
    ],
    primaries: [],
    secondaries: [],
  } as unknown as LoadedRules
  const guides = (missionPackId: string | null, manual = false) => {
    const history = log(
      [
        ALICE,
        { kind: 'configure-battle', limit: 2000, missionPackId, terrainLayoutId: null, twistId: null, clockLimitMinutes: null, manual },
      ],
      [ALICE, builtRoster('First', [])],
      [BOB, builtRoster('Second', [])],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    )
    const players = NAMES.map((player, side) => ({ ...player, side, automated: false }))
    return workspaceScreen({ battle: { id: 'battle', token: 'token', createdAt: 0 }, players, log: history }, ALICE, loaded).view.guides
  }
  expect([guides('pack'), guides('patrol'), guides('unstated'), guides(null), guides('pack', true)]).toEqual([
    { primary: 40, secondary: 35 },
    { primary: 30, secondary: 25 },
    { primary: 30, secondary: 40 },
    { primary: 50, secondary: 40 },
    { primary: 50, secondary: 40 },
  ])
})

it('begins a battle with its missions only on the primary each side’s matchup deals it', () => {
  const card = (key: string) => ({ key, name: key, awards: [] })
  const loaded = {
    ...rules,
    primaries: [card('mission'), card('other')],
    secondaries: [card('a')],
    deployments: [],
    terrainLayouts: [],
    missionTwists: new Map(),
  } as unknown as LoadedRules
  const refusal = (theirs: string) => {
    const cards = (playerId: string, primary: string): Command => ({
      kind: 'set-prep',
      playerId,
      stratagems: [],
      secondaries: [],
      secondaryDeck: [card('a')],
      primary: card(primary),
      secondaryMode: 'tactical',
    })
    const armies: [string, Command][] = [
      [ALICE, builtRoster('First', [])],
      [BOB, builtRoster('Second', [])],
    ]
    const table = reduceBattle(PLAYERS, log(...armies, [ALICE, cards(ALICE, 'mission')], [BOB, cards(BOB, theirs)]))
    return setupReferenceError(table, loaded, 'dealt')?.code ?? null
  }
  expect([refusal('mission'), refusal('other')]).toEqual([null, 'mission-cards-unprepared'])
})

it('deals a battle scored by hand only the primary its matchup sets, on a device as in the service', () => {
  const card = (key: string) => ({ key, name: key, awards: [] })
  const loaded = {
    ...rules,
    missions: new Map([
      ['pack|reconnaissance|reconnaissance', { ...rules.missions.get('reconnaissance|reconnaissance')!, packId: 'pack' }],
    ]),
    primaries: [card('mission'), card('other')],
    secondaries: [card('a'), card('b')],
    deployments: [{ id: 'dawn' }],
    terrainLayouts: [],
    missionTwists: new Map(),
  } as unknown as LoadedRules
  const players = NAMES.map((player, side) => ({ ...player, side, automated: false }))
  const cards = (playerId: string, primary: string, deck = ['a', 'b']) => ({
    playerId,
    stratagems: [],
    secondaries: [],
    secondaryDeck: deck.map(card),
    primary: card(primary),
    secondaryMode: 'tactical' as const,
  })
  const deal = (own: string, other: string, deck?: string[]): Command => ({
    kind: 'set-prep',
    ...cards(ALICE, own),
    deals: cards(BOB, other, deck),
  })
  let history = log(
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: null,
        missionPackId: 'pack',
        terrainLayoutId: null,
        twistId: null,
        sizeFromSides: true,
        clockLimitMinutes: null,
      },
    ],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' }],
  )
  const send = (command: Command) => {
    const answer = appendWithRules({ players, log: history }, ALICE, command, loaded, 1, () => 0)
    if (answer.refused) return answer.refused.code
    history = answer.log
    return workspaceScreen({ battle: { id: 'battle', token: 'token', createdAt: 0 }, players, log: history }, ALICE, loaded).view
  }
  const list = (name: string, playerId: string): Command => ({
    ...(builtRoster(name, ['Intercessors']) as Extract<Command, { kind: 'attach-roster' }>),
    playerId,
  })
  send(list('First', ALICE))
  expect(() => send(deal('mission', 'mission'))).toThrow('both armies need a list')
  expect(send(list('Second', BOB))).toMatchObject({
    settings: { manual: true },
    setup: { mayDeal: true, sides: [{ mission: { id: 'mission' } }, { mission: { id: 'mission' } }] },
  })
  expect([send(deal('other', 'mission')), send(deal('mission', 'other')), send(deal('mission', 'mission', ['a']))]).toEqual(
    Array(3).fill('mission-cards-mismatch'),
  )
  expect(send({ kind: 'set-battlefield', patternId: 'dusk', terrainLayoutId: 'layout' })).toBe('unknown-deployment')
  const dealt = send(deal('mission', 'mission'))
  expect(dealt).toMatchObject({ setup: { scoring: 'dealt', dealtFrom: { round: 1, phase: 'command', turn: ALICE } } })
  expect(dealt).not.toHaveProperty('settings.manual')
})

it('fills in mission cards without writing to the saved history it reads, which a page starts its next answer from', () => {
  const frozen = <T>(value: T): T => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) Object.values(Object.freeze(value)).forEach(frozen)
    return value
  }
  const cards = [{ key: 'deck-card', name: 'Deck card' }]
  const held = frozen({
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(
      [ALICE, builtRoster('First', [])],
      [BOB, builtRoster('Second', [])],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [],
          primary: { key: 'mission', name: 'Mission' },
          secondaryMode: 'tactical',
          secondaries: [],
          secondaryDeck: cards,
        },
      ],
    ),
  })
  const loaded = {
    ...rules,
    deployments: [],
    terrainLayouts: [],
    secondaries: [{ ...cards[0], awards: [award] }],
  } as unknown as LoadedRules
  const appended = appendWithRules(held, ALICE, { kind: 'adjust-cp', delta: 1 }, loaded, 1, () => 0)
  if (!('log' in appended) || !appended.log) throw new Error('The command was refused.')
  expect(workspaceScreen({ ...held, log: appended.log }, ALICE, loaded).view.seq).toBe(held.log.length + 1)
})
