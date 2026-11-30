import { expect, it } from 'vitest'
import { type Command, reduceBattle } from '../core/battle'
import { battleFoldArgs } from '../core/offlineBattle'
import { builtRoster, roster } from '../core/battle.fixtures'
import { ANNA, BEN, REFEREE, groupTable, refereed } from './referee.fixtures'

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

it('stops treating a referee who no longer organizes the group as one', async () => {
  const { service, organizers, token } = await refereed()
  organizers.delete(REFEREE)
  const screen = await service.screen(token, REFEREE)
  await expect(
    service.submit(token, REFEREE, screen.kind === 'unavailable' ? -1 : screen.view.seq, roster('Ultramarines')),
  ).rejects.toMatchObject({ status: 403 })
  expect(screen.kind).toBe('spectator')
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

it('gives the referee the mission of the side they act from, so setup can finish', async () => {
  const { service, token } = await refereed()
  const opened = await service.screen(token, REFEREE)
  const seq = opened.kind === 'battle' ? opened.view.seq : -1
  await service.submit(token, REFEREE, seq, builtRoster('Ultramarines', ['Intercessors']))
  await service.submit(token, REFEREE, seq + 1, { ...builtRoster('Death Guard', ['Plague Marines']), playerId: BEN } as Command)
  const mission = { id: 'take-and-hold', name: 'Take and Hold', packId: null }
  const rules = { missions: new Map([['reconnaissance|reconnaissance', mission]]) } as never
  const screen = await service.screen(token, REFEREE, rules)
  expect(screen.kind === 'battle' && screen.mission?.id).toBe('take-and-hold')
})

it('lets the referee begin the battle', async () => {
  const { service, token } = await refereed()
  const opened = await service.screen(token, REFEREE)
  const seq = opened.kind === 'battle' ? opened.view.seq : -1
  await service.submit(token, REFEREE, seq, builtRoster('Ultramarines', ['Intercessors']))
  await service.submit(token, REFEREE, seq + 1, { ...builtRoster('Death Guard', ['Plague Marines']), playerId: BEN } as Command)
  const { result } = await service.submit(token, REFEREE, seq + 2, { kind: 'begin-battle', firstPlayerId: BEN })
  expect(result.outcome).toBe('appended')
})
