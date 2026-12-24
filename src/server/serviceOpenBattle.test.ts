import { expect, it } from 'vitest'
import type { Command, LoggedCommand, Refusal } from '../core/battle'
import { reduceBattle } from '../core/battle'
import { ALICE, BOB, NAMES, builtRoster } from '../core/battle.fixtures'
import type { LoadedRules } from '../shared/rules'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

const award = {
  vp: 5,
  per: null,
  max: null,
  mode: null,
  group: null,
  criteria: 'Held.',
  trigger: { timing: 'end-of-turn', phase: null, playerTurn: null, roundMin: null, roundMax: null },
}
const rules = {
  missions: new Map([
    [
      'pack|reconnaissance|reconnaissance',
      {
        id: 'mission',
        name: 'Mission',
        roundCap: 15,
        gameCap: 45,
        secondaryRoundCap: 15,
        secondaryGameCap: 45,
        packId: 'pack',
        deploymentIds: [],
      },
    ],
  ]),
  fixedSecondaryCaps: new Map(),
  primaries: [{ key: 'mission', name: 'Mission', awards: [award] }],
  secondaries: [{ key: 'a', name: 'A', awards: [award] }],
  deployments: [],
  terrainLayouts: [],
  missionTwists: new Map(),
} as unknown as LoadedRules

/** A service over one battle held in memory, which appends as the store does: what the rules refuse, then what they fill in. */
function openBattle(automated: string[] = []) {
  const players = NAMES.map((player, side) => ({ ...player, side, automated: automated.includes(player.id) }))
  const history = { battle: { id: 'battle', token: 'token', createdAt: 0 }, players, log: [] as LoggedCommand[] }
  const fold = () =>
    reduceBattle(
      players.map(({ id }) => id),
      history.log,
      players.map(({ side }) => side),
      automated,
    )
  type State = ReturnType<typeof fold>
  const append = (by: string, command: Command) => {
    history.log = [...history.log, { seq: history.log.length + 1, by, at: 0, command }]
  }
  const repository = {
    battleHistoryByToken: async () => history,
    submit: async (
      { userId, command }: { userId: string; command: Command },
      refused: (state: State) => Refusal | null,
      prepared: (state: State, command: Command) => Command,
    ) => {
      const refusal = refused(fold())
      if (refusal) return { result: { outcome: 'refused', code: refusal.code, reason: refusal.message }, log: history.log }
      append(userId, prepared(fold(), command))
      return { result: { outcome: 'appended', seq: history.log.length }, log: history.log }
    },
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
  )
  append(ALICE, {
    kind: 'configure-battle',
    limit: null,
    missionPackId: 'pack',
    terrainLayoutId: null,
    twistId: null,
    sizeFromSides: true,
    clockLimitMinutes: null,
  })
  append(ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' })
  return { service, history, append, send: (command: Command) => service.submit('token', ALICE, history.log.length, command, rules) }
}

it('deals the missions the rules give a battle begun without them, and says so once', async () => {
  const { append, history, send } = openBattle()
  append(ALICE, builtRoster('Ours', ['Intercessors']))
  append(BOB, builtRoster('Theirs', ['Intercessors']))
  const cards = (primary: string) => ({
    stratagems: [],
    secondaries: [],
    secondaryDeck: [{ key: 'a', name: 'A' }],
    primary: { key: primary, name: primary },
    secondaryMode: 'tactical' as const,
  })
  const deal = (other: string): Command => ({ kind: 'set-prep', ...cards('mission'), deals: { ...cards(other), playerId: BOB } })
  const refused = await send(deal('other'))
  expect(refused.result).toMatchObject({ outcome: 'refused', code: 'mission-cards-mismatch' })
  expect(refused.screen.view.setup?.sides.map((side) => side.mission?.id)).toEqual(['mission', 'mission'])

  const dealt = await send(deal('mission'))
  const scored = await send({ kind: 'score', category: 'primary', delta: 1 })
  expect([dealt.dealt, dealt.screen.view.setup?.scoring, scored.dealt]).toEqual([true, 'dealt', undefined])
  // Each side's cards are the rules', whatever the sender said of them.
  expect(history.log[4]!.command).toMatchObject({ primary: { awards: [award] }, deals: { primary: { awards: [award] } } })
})

it('fields an army from its faction alone in a battle its creator already plays by hand', async () => {
  const { service, history } = openBattle([BOB])
  expect(await service.factionOnlyArmyFormat('token', ALICE, BOB, history.log.length, 2000)).toEqual({ limit: 2000, pointsBudget: null })
})
