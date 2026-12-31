import { describe, expect, it } from 'vitest'
import { type CpGainTerms, cpGainTermsWords, type FrozenClaimCpGain, type FrozenCpGain, mergedClaims } from './abilityCp'
import { type BattleState, type Command, type PlayerId, reduceBattle, type SubmittedUnit, validate } from './battle'
import { claimAbilityCpGains, dueAbilityCpGains, eventAbilityCpGains, exemptAbilityCpGains } from './battleCp'
import { ALICE, BOB, CAROL, log, NAMES, PLAYERS, turns } from './battle.fixtures'
import { battleReport } from './battleReport'
import { commandSchema } from './commands'
import { sameLoggedCommand } from './offlineBattle'

const strategist: FrozenCpGain = {
  ability: 'Grand Strategist',
  timing: { moment: 'phase-start', phase: 'command', turn: 'your-turn' },
  condition: 'on-battlefield',
}
const warlordRule: FrozenCpGain = {
  ability: 'Transhuman Strategist',
  timing: { moment: 'round-start', phase: null, turn: 'either' },
  condition: 'warlord',
}
const atTurnEnd: FrozenCpGain = { ability: 'Diviner of Futures', timing: { moment: 'turn-end', phase: null, turn: 'your-turn' } }
const CAP = 'a side can gain at most 1 additional command point per battle round'

const fielding = (name: string, units: Partial<SubmittedUnit>[] = [{}]): Command => ({
  kind: 'attach-roster',
  roster: {
    name,
    text: name,
    built: {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: null,
      disposition: null,
      units: units.map((unit, index) => ({ key: `u${index}`, name: `Unit ${index}`, points: 100, models: 1, ...unit })),
    },
  },
})
const begin = (firstPlayerId: PlayerId): Command => ({ kind: 'begin-battle', firstPlayerId })
const claim = (ability: string, playerId?: PlayerId): Command => ({
  kind: 'adjust-cp',
  delta: 1,
  ability,
  ...(playerId ? { playerId } : {}),
})
const cp = (state: BattleState, id: PlayerId) => state.players.find((player) => player.id === id)!.cp
/** The first ability each side is offered, lowest side first. */
const offers = (state: BattleState) => [dueAbilityCpGains(state, 0)[0]?.ability ?? null, dueAbilityCpGains(state, 1)[0]?.ability ?? null]
const destroy: [string, Command] = [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }]

it('credits a held exempt rule at either listed amount, independently of the round’s capped CP', () => {
  const { roster } = fielding('Knights') as Extract<Command, { kind: 'attach-roster' }>
  const code = { ability: 'Code Chivalric', rule: 'ability:imperial-knights.code-chivalric' }
  const oath = { ability: 'Heroes of Legend', rule: 'ability:imperial-knights.questoris-companions.heroes-of-legend' }
  const fielded: Command = {
    kind: 'attach-roster',
    roster: {
      ...roster,
      built: { ...roster.built!, eventCpGains: [{ ...oath, event: 'oath-deed-completed' }], exemptCpGains: [{ ...code, cpInstead: 2 }] },
    },
  }
  const before: [string, Command][] = [
    [ALICE, commandSchema.parse(fielded)],
    [BOB, fielding('Marines')],
    [ALICE, begin(ALICE)],
  ]
  const base = reduceBattle(PLAYERS, log(...before))
  const parsed = commandSchema.parse({ kind: 'adjust-cp', delta: 2, exempt: true, exemptClaim: code })
  expect(parsed).toEqual({ kind: 'adjust-cp', delta: 2, exempt: true, exemptClaim: code })
  const gain = parsed as Extract<Command, { kind: 'adjust-cp' }>
  const capped: Command = { kind: 'adjust-cp', delta: 1, ability: oath.ability, rule: oath.rule }
  expect(validate(base, ALICE, gain)).toBeNull()
  expect(validate(base, BOB, gain)).toBe('that ability gains no command point now')
  expect(validate(base, ALICE, { ...gain, exemptClaim: { ...code, rule: oath.rule } })).toBe('that ability gains no command point now')
  expect(validate(base, ALICE, { ...gain, exemptClaim: { ...code, ability: oath.ability } })).toBe(
    'that ability gains no command point now',
  )
  expect(validate(base, ALICE, { ...gain, delta: 3 })).toBe('that ability does not gain that many command points')
  const afterExempt = reduceBattle(PLAYERS, log(...before, [ALICE, gain]))
  expect(validate(afterExempt, ALICE, capped)).toBeNull()
  const afterCap = reduceBattle(PLAYERS, log(...before, [ALICE, capped]))
  expect(validate(afterCap, ALICE, capped)).toBe(CAP)
  expect(exemptAbilityCpGains(afterCap, 0)).toEqual([{ ...code, amounts: [1, 2] }])
  expect(validate(afterCap, ALICE, { ...gain, delta: 1 })).toBeNull()
  const entries = log(...before, [ALICE, capped], [ALICE, gain])
  expect(cp(reduceBattle(PLAYERS, entries), ALICE)).toBe(cp(base, ALICE) + 3)
  expect(battleReport(NAMES, entries).at(-1)?.text).toBe('Alice gains 2 CP from Code Chivalric')
  expect(sameLoggedCommand({ kind: 'adjust-cp', delta: 2, exempt: true }, gain)).toBe(true)
})

/** Alice and Bob fielding these units, Alice going first, then whatever follows. */
const duel = (alice: Partial<SubmittedUnit>[], bob: Partial<SubmittedUnit>[] = [{}], ...after: [string, Command][]) =>
  log([ALICE, fielding('Necrons', alice)], [BOB, fielding('Marines', bob)], [ALICE, begin(ALICE)], ...after)

/** Alice's first turn, Bob settling it, and Bob's turn, which starts the second battle round. */
const roundOne: [string, Command][] = [...turns(6, ALICE), [BOB, { kind: 'settle-opponent-turn' }], ...turns(6, BOB)]

/** Alice alone on one side, Bob and Carol as allies on the other, Bob going first. */
const team = (bob: Partial<SubmittedUnit>[], carol: Partial<SubmittedUnit>[], ...after: [string, Command][]) =>
  log(
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        teamBattle: true,
        clockLimitMinutes: null,
      },
    ],
    [ALICE, fielding('Knights')],
    [BOB, fielding('Marines', bob)],
    [CAROL, fielding('Guard', carol)],
    ...after,
    [BOB, begin(BOB)],
  )
const teamState = (entries: ReturnType<typeof team>) => reduceBattle([ALICE, BOB, CAROL], entries, [0, 1, 1])

/** Alice's strategist starting the battle in reserves, then whatever follows. */
const inReserves = (...after: [string, Command][]) =>
  offers(
    reduceBattle(
      PLAYERS,
      log(
        [ALICE, fielding('Necrons', [{ cpGains: [strategist], formationOptions: ['strategic-reserves'] }])],
        [BOB, fielding('Marines')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, begin(ALICE)],
        ...after,
      ),
    ),
  )

describe('CP an ability gains at a fixed moment', () => {
  it('is offered from its holder’s own Command phase, not the opponent’s, and never added on its own', () => {
    const aliceTurn = reduceBattle(PLAYERS, duel([{}], [{ cpGains: [strategist] }]))
    const bobTurn = reduceBattle(PLAYERS, duel([{}], [{ cpGains: [strategist] }], ...turns(6, ALICE)))

    expect([offers(aliceTurn), offers(bobTurn)]).toEqual([
      [null, null],
      [null, 'Grand Strategist'],
    ])
    expect([cp(bobTurn, ALICE), cp(bobTurn, BOB)]).toEqual([2, 2])
  })

  it('names the holder as the table does, with its condition when it has one', () => {
    const state = reduceBattle(
      PLAYERS,
      duel(
        [{ nickname: 'The Stormlord', cpGains: [strategist] }],
        [{ cpGains: [atTurnEnd] }],
        ...turns(6, ALICE),
        [BOB, { kind: 'settle-opponent-turn' }],
        ...turns(5, BOB),
      ),
    )

    expect([dueAbilityCpGains(state, 0), dueAbilityCpGains(state, 1)]).toEqual([
      [{ ability: 'Grand Strategist', unit: 'The Stormlord · Unit 0', condition: 'on-battlefield' }],
      [{ ability: 'Diviner of Futures', unit: 'Unit 0' }],
    ])
  })

  it('stays offered through the battle round until a claim names it, which adds 1 CP and spends the round’s extra CP', () => {
    const later = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], ...turns(3, ALICE)))
    const claimed = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], ...turns(3, ALICE), [ALICE, claim('Grand Strategist')]))

    expect(offers(later)).toEqual(['Grand Strategist', null])
    expect([offers(claimed), cp(claimed, ALICE), validate(claimed, ALICE, { kind: 'adjust-cp', delta: 1 })]).toEqual([[null, null], 2, CAP])
  })

  it('is withdrawn once a plain +1 CP has spent the round’s extra CP', () => {
    const state = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], [ALICE, { kind: 'adjust-cp', delta: 1 }]))

    expect(offers(state)).toEqual([null, null])
  })

  it('stays claimable after an exempt gain, and an exempt gain stays open after the claim', () => {
    const exempt: [string, Command] = [ALICE, { kind: 'adjust-cp', delta: 2, exempt: true }]
    const first = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], exempt))
    const after = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], [ALICE, claim('Grand Strategist')]))

    expect([offers(first), validate(first, ALICE, claim('Grand Strategist'))]).toEqual([['Grand Strategist', null], null])
    expect(validate(after, ALICE, exempt[1])).toBeNull()
  })

  it('comes at the end of a turn from its End phase, the second turn of a round included, and ends with the round', () => {
    const at = (...after: [string, Command][]) =>
      offers(reduceBattle(PLAYERS, duel([{ cpGains: [atTurnEnd] }], [{ cpGains: [atTurnEnd] }], ...after)))
    const bobTurn: [string, Command][] = [...turns(6, ALICE), [BOB, { kind: 'settle-opponent-turn' }]]

    expect(at(...turns(4, ALICE))).toEqual([null, null])
    expect(at(...turns(5, ALICE))).toEqual(['Diviner of Futures', null])
    expect(at(...bobTurn, ...turns(4, BOB))).toEqual(['Diviner of Futures', null])
    expect(at(...bobTurn, ...turns(5, BOB))).toEqual(['Diviner of Futures', 'Diviner of Futures'])
    expect(at(...roundOne)).toEqual([null, null])
  })

  it('is offered to an ally’s side and claimed by either ally, within the side’s one cap', () => {
    const offered = team([{}], [{ cpGains: [strategist] }])
    const claimed = teamState([...offered, { seq: offered.length + 1, by: CAROL, at: 0, command: claim('Grand Strategist') }])

    expect(offers(teamState(offered))).toEqual([null, 'Grand Strategist'])
    expect([offers(claimed), cp(claimed, BOB), validate(claimed, BOB, { kind: 'adjust-cp', delta: 1 })]).toEqual([[null, null], 2, CAP])
  })

  it('is not offered for a holder in reserves, and is withdrawn once its holder is destroyed', () => {
    const destroyed = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], destroy))

    expect([inReserves(), offers(destroyed)]).toEqual([
      [null, null],
      [null, null],
    ])
  })

  it('is not offered for a moment its holder spent in reserves, though it arrives later that battle round', () => {
    const arrives: [string, Command] = [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'battlefield' }]

    // Arriving in the second round's Movement phase, after its Command phase began without him.
    expect(inReserves(...roundOne, ...turns(1, ALICE), arrives)).toEqual([null, null])
    // Arriving in the first round, so he is on the battlefield as the second round's Command phase begins.
    expect(inReserves(...turns(6, ALICE), arrives, [BOB, { kind: 'settle-opponent-turn' }], ...turns(6, BOB))).toEqual([
      'Grand Strategist',
      null,
    ])
  })

  it('offers each ability due on a side, once each, so skipping one leaves the next', () => {
    const lord = { warlord: true, cpGains: [warlordRule] }
    const entries = team(
      [{ cpGains: [strategist] }, { cpGains: [strategist] }],
      [lord],
      [BOB, { kind: 'set-side-warlord', side: 1, playerId: CAROL }],
    )
    const state = teamState(entries)

    expect(dueAbilityCpGains(state, 1).map((gain) => gain.ability)).toEqual(['Transhuman Strategist', 'Grand Strategist'])
    expect(validate(state, BOB, claim('Grand Strategist'))).toBeNull()
  })

  it('refuses a claim that is not the 1 CP of an ability due now', () => {
    const due = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }]))
    const fallen = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], destroy))
    const manual = reduceBattle(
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
        [ALICE, fielding('Necrons', [{ cpGains: [strategist] }])],
        [BOB, fielding('Marines')],
        [ALICE, begin(ALICE)],
      ),
    )
    const missed = { round: 1, phase: 'command' as const, turn: ALICE }

    expect([
      validate(due, ALICE, { ...claim('Grand Strategist'), delta: 2 } as Command),
      validate(due, ALICE, { ...claim('Grand Strategist'), missed } as Command),
      validate(due, ALICE, claim('Diviner of Futures')),
      validate(due, BOB, claim('Grand Strategist')),
      validate(fallen, ALICE, claim('Grand Strategist')),
      validate(manual, ALICE, claim('Grand Strategist')),
      validate(due, ALICE, claim('Grand Strategist')),
    ]).toEqual([
      'an ability gains 1 command point',
      'an ability’s command point is claimed in the battle round it comes',
      'that ability gains no command point now',
      'that ability gains no command point now',
      'that ability gains no command point now',
      'a manually tracked battle records command points as they change',
      null,
    ])
  })

  it('offers two rules of one name apart by record, and reads a claim without one by name', () => {
    const [own, other] = ['ability:a.grand-strategist', 'ability:b.grand-strategist'].map((rule) => ({ ...strategist, rule }))
    const both = reduceBattle(PLAYERS, duel([{ cpGains: [own!] }, { cpGains: [other!] }]))
    const left = reduceBattle(PLAYERS, duel([{ cpGains: [own!] }, { cpGains: [other!] }], [{}], destroy))
    const named = (rule?: string): Command => ({ ...claim('Grand Strategist'), ...(rule ? { rule } : {}) })

    expect(dueAbilityCpGains(both, 0).map((gain) => gain.rule)).toEqual([own!.rule, other!.rule])
    expect([named(own!.rule), named(other!.rule), named()].map((command) => validate(left, ALICE, command))).toEqual([
      'that ability gains no command point now',
      null,
      null,
    ])
  })

  it('is withdrawn once a list replaced mid-battle leaves its holder without the ability', () => {
    const state = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], [ALICE, fielding('Necrons', [{}])]))

    expect([offers(state), validate(state, ALICE, claim('Grand Strategist'))]).toEqual([
      [null, null],
      'that ability gains no command point now',
    ])
  })

  it('offers a Warlord’s rule as each battle round starts, only for the side’s Warlord', () => {
    const lord = { warlord: true, cpGains: [warlordRule] }
    const chosen = (playerId: PlayerId): [string, Command] => [BOB, { kind: 'set-side-warlord', side: 1, playerId }]

    expect(offers(reduceBattle(PLAYERS, duel([lord], [{}], ...roundOne)))).toEqual(['Transhuman Strategist', null])
    expect(offers(teamState(team([{ warlord: true }], [lord], chosen(BOB))))).toEqual([null, null])
    expect(offers(teamState(team([{ warlord: true }], [lord], chosen(CAROL))))).toEqual([null, 'Transhuman Strategist'])
    expect(offers(reduceBattle(PLAYERS, duel([{ cpGains: [warlordRule] }])))).toEqual([null, null])
  })

  it('names the ability in the report, and refuses one named on a spend', () => {
    const claimedBy = (by: PlayerId) =>
      battleReport(NAMES, duel([{ cpGains: [strategist] }], [{}], [by, claim('Grand Strategist', ALICE)])).at(-1)?.text
    const spend: Command = { kind: 'adjust-cp', delta: -1, ability: 'Grand Strategist' }

    expect([claimedBy(ALICE), claimedBy(BOB)]).toEqual([
      'Alice gains 1 CP from Grand Strategist',
      'Bob adds 1 CP for Alice from Grand Strategist',
    ])
    expect(validate(reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }])), ALICE, spend)).toBe('an ability gains 1 command point')
  })
})

// Alice rolls it herself, so the offer carries what to roll and check rather than taking the CP as gained.
it('offers a gain that needs a roll or a further condition with what the player settles', () => {
  const rolled: FrozenCpGain = { ...strategist, roll: { min: 4, bonus: 1 }, conditional: true }
  expect(dueAbilityCpGains(reduceBattle(PLAYERS, duel([{ cpGains: [rolled] }])), 0)).toEqual([
    { ability: 'Grand Strategist', unit: 'Unit 0', condition: 'on-battlefield', roll: { min: 4, bonus: 1 }, conditional: true },
  ])
})

it('says when a claimed gain comes and what it needs', () => {
  const words: [CpGainTerms, string][] = [
    [
      { event: 'stratagem-target', subject: 'unit', roll: { min: 5, bonus: 1 } },
      'A Stratagem targets its unit · roll 5+, sometimes with +1',
    ],
    [
      { event: 'stratagem-target', subject: 'friendly', withinInches: 6, recipients: ['ADEPTUS ASTARTES'], roll: { min: 5 } },
      'A Stratagem targets an ADEPTUS ASTARTES unit within 6" · roll 5+',
    ],
    [{ event: 'enemy-model-destroyed', subject: 'bearer', targets: ['CHARACTER'] }, 'This model destroys a CHARACTER model'],
    [{ event: 'enemy-unit-destroyed', subject: 'unit', conditional: true }, 'Its unit destroys an enemy unit · check its condition'],
    [
      { during: { phase: 'command', turn: 'your-turn' }, condition: 'on-battlefield', roll: { min: 7, dice: 2 } },
      'In your Command phase · while on the battlefield · roll 7+ on 2D6',
    ],
    [{ timing: { moment: 'phase-end', phase: 'command', turn: 'your-turn' }, roll: { min: 4 } }, 'End of your Command phase · roll 4+'],
  ]
  expect(words.map(([terms]) => cpGainTermsWords(terms))).toEqual(words.map(([, said]) => said))
})

it('claims one name once where frozen before records, saying nothing of when where two rules of that name differ', () => {
  const kill = { event: 'enemy-unit-destroyed', subject: 'unit' } as const
  expect(
    mergedClaims([{ ability: 'A', terms: kill }, { ability: 'B', terms: kill }, { ability: 'A' }, { ability: 'B', terms: kill }]),
  ).toEqual([{ ability: 'A' }, { ability: 'B', terms: kill }])
})

// Allies' lists come in seat order, so either order shows the same rows.
it('keeps two records of one name apart where their terms differ, and shows those alike as one, in either order', () => {
  const kill = { event: 'enemy-model-destroyed', subject: 'bearer' } as const
  const near = { event: 'enemy-model-destroyed', subject: 'unit', conditional: true } as const
  const claims: FrozenClaimCpGain[] = [
    { ability: 'A', rule: 'ability:x.a', terms: kill },
    { ability: 'A', rule: 'ability:y.a', terms: near },
    { ability: 'A', rule: 'ability:z.a', terms: kill },
  ]
  const rows = [
    { ability: 'A', rule: 'ability:x.a', terms: kill },
    { ability: 'A', rule: 'ability:y.a', terms: near },
  ]
  expect([mergedClaims(claims), mergedClaims(claims.toReversed())]).toEqual([rows, rows])
})

// An ally's list frozen before records can't say which of the two it holds, so the name is one row, claimed by name.
it('reads a name by name where any list holds it without a record, in either order', () => {
  const kill = { event: 'enemy-model-destroyed', subject: 'bearer' } as const
  const near = { event: 'enemy-model-destroyed', subject: 'unit', conditional: true } as const
  const claims: FrozenClaimCpGain[] = [
    { ability: 'A', rule: 'ability:x.a', terms: kill },
    { ability: 'A', rule: 'ability:y.a', terms: near },
    { ability: 'A', terms: near },
  ]
  expect([mergedClaims(claims), mergedClaims(claims.toReversed())]).toEqual([[{ ability: 'A' }], [{ ability: 'A' }]])
})

it('takes a claim by the record and the name it sends, never a record alone', () => {
  const kill = { event: 'enemy-model-destroyed', subject: 'bearer' } as const
  const fielded = fielding('Necrons') as Extract<Command, { kind: 'attach-roster' }>
  const claimCpGains: FrozenClaimCpGain[] = [{ ability: 'Feeder Tendrils', rule: 'ability:x.feeder-tendrils', terms: kill }]
  const listed: Command = { ...fielded, roster: { ...fielded.roster, built: { ...fielded.roster.built!, claimCpGains } } }
  const state = reduceBattle(PLAYERS, log([ALICE, listed], [BOB, fielding('Marines')], [ALICE, begin(ALICE)]))
  const sent = (fields: Partial<Extract<Command, { kind: 'adjust-cp' }>>): Command => ({ kind: 'adjust-cp', delta: 1, ...fields })

  expect(
    [
      sent({ claim: 'Feeder Tendrils', rule: 'ability:x.feeder-tendrils' }),
      sent({ claim: 'Feeder Tendrils' }),
      sent({ claim: 'Feeder Tendrils', rule: 'ability:y.feeder-tendrils' }),
      sent({ claim: 'Grand Strategist', rule: 'ability:x.feeder-tendrils' }),
      sent({ rule: 'ability:x.feeder-tendrils' }),
    ].map((command) => validate(state, ALICE, command)),
  ).toEqual([
    null,
    null,
    'that ability gains no command point now',
    'that ability gains no command point now',
    'a command point is claimed from a named ability',
  ])
})

// A server older than `rule` strips it from a claim before logging it; when the device's retry reaches a newer server, the
// replay must still match the command that landed, or the device's queue stalls on an action already applied.
it('matches a retry with a record to the claim an older server logged without it, and a list to its older freeze', () => {
  const named: Extract<Command, { kind: 'adjust-cp' }> = { kind: 'adjust-cp', delta: 1, claim: 'Feeder Tendrils' }
  const withRule = { ...named, rule: 'ability:x.feeder-tendrils' }
  const fielded = fielding('Necrons') as Extract<Command, { kind: 'attach-roster' }>
  const frozen = (claimCpGains: FrozenClaimCpGain[]): Command => ({
    ...fielded,
    roster: { ...fielded.roster, built: { ...fielded.roster.built!, claimCpGains } },
  })

  expect([
    sameLoggedCommand(named, withRule),
    sameLoggedCommand(withRule, withRule),
    sameLoggedCommand(withRule, { ...named, rule: 'ability:y.feeder-tendrils' }),
    sameLoggedCommand(named, { ...withRule, claim: 'Grand Strategist' }),
    sameLoggedCommand(
      frozen([{ ability: 'Feeder Tendrils' }]),
      frozen([{ ability: 'Feeder Tendrils', rule: 'ability:x.feeder-tendrils' }]),
    ),
  ]).toEqual([true, true, false, false, true])
  // This server's schema keeps the record, so it logs what the device sent.
  expect(commandSchema.parse(withRule)).toEqual(withRule)
})

// A side's lists can hold one rule twice, as allies' both do or a list freezes it again, and a unit can hold two at one moment.
it('lists a side’s gains once per rule and each a unit holds, and its claims in the order they first name them', () => {
  const kill = { event: 'enemy-model-destroyed', subject: 'bearer' } as const
  const near = { ...kill, conditional: true } as const
  const oath = { ability: 'Oath', rule: 'ability:x.oath', event: 'oath-deed-completed' } as const
  const claims: FrozenClaimCpGain[] = [
    { ability: 'A', rule: 'ability:x.a', terms: kill },
    { ability: 'B', rule: 'ability:x.b', terms: kill },
    { ability: 'A', rule: 'ability:z.a', terms: near },
    { ability: 'B', rule: 'ability:y.b', terms: kill },
  ]
  const fielded = fielding('Necrons', [{ cpGains: [strategist, { ...strategist, ability: 'Grand Tactician' }] }]) as Extract<
    Command,
    { kind: 'attach-roster' }
  >
  const built = { ...fielded.roster.built!, claimCpGains: claims, eventCpGains: [oath, oath] }
  const state = reduceBattle(
    PLAYERS,
    log([ALICE, { ...fielded, roster: { ...fielded.roster, built } }], [BOB, fielding('Marines')], [ALICE, begin(ALICE)]),
  )

  expect({
    due: dueAbilityCpGains(state, 0).map((gain) => gain.ability),
    events: eventAbilityCpGains(state, 0),
    claims: claimAbilityCpGains(state, 0),
  }).toEqual({
    due: ['Grand Strategist', 'Grand Tactician'],
    events: [{ ability: 'Oath', rule: 'ability:x.oath' }],
    claims: [claims[0], claims[1], claims[2]],
  })
})
