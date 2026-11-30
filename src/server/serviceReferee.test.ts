import { expect, it } from 'vitest'
import { type Command, type LoggedCommand, reduceBattle, validate } from '../core/battle'
import { battleFoldArgs } from '../core/offlineBattle'
import { builtRoster, roster } from '../core/battle.fixtures'
import type { RepositoryPort } from './spacetimeRepository'
import { PraetoriumService } from './service'

const REFEREE = 'referee'
const ANNA = 'anna'
const BEN = 'ben'
const NAMED = new Map([REFEREE, ANNA, BEN, 'member', 'stranger'].map((id) => [id, { id, name: id.toUpperCase(), image: null }]))

/**
 * A product database for one group, which validates and appends commands as the module does: by the sender the service
 * names, refusing anything `validate` refuses for that sender.
 */
function groupTable({ admins = [REFEREE], members = [REFEREE, ANNA, BEN, 'member'] } = {}) {
  const battles = new Map<string, { battle: { id: string; token: string; createdAt: number }; players: object[]; log: LoggedCommand[] }>()
  const append = (token: string, by: string, command: Command) => {
    const history = battles.get(token)!
    const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
    const refusal = validate(state, by, command)
    if (refusal) return refusal
    history.log.push({ seq: state.seq + 1, by, at: history.log.length, command })
    return null
  }
  const repository = {
    namesByIds: async (ids: readonly string[]) => new Map(ids.flatMap((id) => (NAMED.has(id) ? [[id, NAMED.get(id)!]] : []))),
    relationships: async () => [],
    groupByToken: async () => ({
      id: 'group-id',
      token: 'group',
      ownerId: 'owner',
      members: members.map((userId) => ({
        userId,
        status: 'accepted',
        role: admins.includes(userId) ? 'admin' : 'member',
        name: userId,
        image: null,
      })),
    }),
    createBattle: async (input: { id: string; token: string; userId: string; opponentIds: string[]; initialCommands: Command[] }) => {
      const seats = [{ id: input.userId, side: 0 }, ...input.opponentIds.map((id) => ({ id, side: 1 }))].map((seat) => ({
        ...seat,
        name: NAMED.get(seat.id)!.name,
        image: null,
        colour: null,
        automated: false,
      }))
      battles.set(input.token, { battle: { id: input.id, token: input.token, createdAt: 0 }, players: seats, log: [] })
      for (const command of input.initialCommands) {
        const refusal = append(input.token, input.userId, command)
        if (refusal) throw new Error(refusal)
      }
      return battles.get(input.token)!.battle
    },
    battleHistoryByToken: async (token: string) => structuredClone(battles.get(token)),
    battleByToken: async (token: string) => structuredClone(battles.get(token)),
    submit: async (
      input: { battleId: string; userId: string; expectedSeq: number; command: Command },
      _external: unknown,
      resolve: (state: ReturnType<typeof reduceBattle>, command: Command) => Command = (_, command) => command,
    ) => {
      const [token, history] = [...battles].find(([, candidate]) => candidate.battle.id === input.battleId)!
      const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
      if (input.expectedSeq !== state.seq) return { result: { outcome: 'stale', seq: state.seq }, log: history.log }
      const reason = append(token, input.userId, resolve(state, input.command))
      return {
        result: reason ? { outcome: 'refused', code: 'unclassified', reason } : { outcome: 'appended', seq: state.seq + 1 },
        log: structuredClone(history.log),
      }
    },
  } as unknown as RepositoryPort
  const notices: unknown[] = []
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
    { notify: (sent: unknown[]) => void notices.push(...sent) } as never,
  )
  return { service, battles, notices }
}

async function refereed() {
  const table = groupTable()
  const { token } = await table.service.refereeBattle(REFEREE, { groupToken: 'group', playerIds: [ANNA, BEN], missionPackId: null })
  return { ...table, token }
}

it('seats exactly the two players, counted for the group', async () => {
  const { battles, token } = await refereed()
  const history = battles.get(token)!
  const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
  expect([state.players.map((player) => [player.id, player.side]), state.groupId, state.refereeId]).toEqual([
    [
      [ANNA, 0],
      [BEN, 1],
    ],
    'group-id',
    REFEREE,
  ])
})

it('tells both players who referees their game', async () => {
  const { notices } = await refereed()
  expect(notices).toMatchObject([{ kind: 'battle-created', actorId: REFEREE, recipientIds: [ANNA, BEN], refereed: true }])
})

it.each([
  ['a member who is not an organizer', 'member', [ANNA, BEN]],
  ['an organizer playing in the game', REFEREE, [REFEREE, BEN]],
  ['a game with someone outside the group', REFEREE, [ANNA, 'stranger']],
])('refuses %s', async (_, refereeId, playerIds) => {
  const { service } = groupTable()
  await expect(
    service.refereeBattle(refereeId, { groupToken: 'group', playerIds: playerIds as [string, string], missionPackId: null }),
  ).rejects.toMatchObject({ status: 403 })
})

it('records the referee’s commands for both armies', async () => {
  const { service, token } = await refereed()
  const opened = await service.screen(token, REFEREE)
  const seq = opened.kind === 'battle' ? opened.view.seq : -1
  await service.submit(token, REFEREE, seq, roster('Ultramarines'))
  await service.submit(token, REFEREE, seq + 1, { ...roster('Death Guard'), playerId: BEN } as Command)
  const screen = await service.screen(token, REFEREE)
  expect(screen.kind === 'battle' && screen.view.players.map((player) => [player.id, player.roster?.name])).toEqual([
    [ANNA, 'Ultramarines'],
    [BEN, 'Death Guard'],
  ])
})

it('shows the referee the battle as the one refereeing it', async () => {
  const { service, token } = await refereed()
  const screen = await service.screen(token, REFEREE)
  expect([screen.kind, screen.kind === 'battle' && screen.view.refereeing, screen.kind === 'battle' && screen.view.referee]).toEqual([
    'battle',
    true,
    { id: REFEREE, name: 'REFEREE' },
  ])
})

it('refuses a command from someone who neither plays nor referees', async () => {
  const { service, token } = await refereed()
  await expect(service.submit(token, 'member', 2, roster('Ultramarines'))).rejects.toMatchObject({ status: 403 })
})

it('refuses a second referee sent from a page', async () => {
  const { service, token } = await refereed()
  await expect(service.submit(token, ANNA, 2, { kind: 'appoint-referee', refereeId: 'member' })).rejects.toMatchObject({ status: 403 })
})

it('keeps every player’s alerts and unit notes from the referee', async () => {
  const { service, battles, token } = await refereed()
  const annotated = (by: string) => {
    const command = builtRoster(`${by} list`, ['Intercessors'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster command')
    command.roster.built.units[0]!.note = `${by} secret note`
    command.roster.reminders = [{ key: `faction:${by}`, ability: `${by} secret alert`, description: '', timings: [] }]
    command.roster.remindersEnabled = true
    return { ...command, ...(by === BEN ? { playerId: BEN } : {}) }
  }
  const { log } = battles.get(token)!
  log.push({ seq: log.length + 1, by: ANNA, at: 0, command: annotated(ANNA) })
  log.push({ seq: log.length + 1, by: ANNA, at: 0, command: annotated(BEN) })
  const [screen, { workspace }] = await Promise.all([service.screen(token, REFEREE), service.battleWorkspace(token, REFEREE)])
  expect(JSON.stringify([screen, workspace])).not.toMatch(/secret/)
})
