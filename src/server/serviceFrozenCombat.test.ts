import { expect, it, vi } from 'vitest'
import { ALICE, BOB, NAMES, builtRoster, log } from '../core/battle.fixtures'
import type { Command } from '../core/battle'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

// What a battle froze for the simulator, as the server writes it into the fielding command.
const frozenOf = (name: string) => ({ table: [JSON.stringify({ name })], units: { '0:0': '{"$":0}' } })
const fielded = (name: string): Command => {
  const command = builtRoster(name, ['Immortals']) as Extract<Command, { kind: 'attach-roster' }>
  return {
    ...command,
    roster: {
      ...command.roster,
      frozenCombat: frozenOf(name),
      // As every list fielded since choices start on their printed default, which the fold reads as it was fielded.
      built: { ...command.roster.built!, printedDefaults: true, picks: [{ entryId: 'immortals' }] },
    },
  }
}

/** Alice's army fielded, Bob's, the battle begun, then whatever `later` holds, every command at the same moment. */
function fixture(...later: [string, Command][]) {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(
      [ALICE, fielded('Alice army')],
      [BOB, fielded('Bob army')],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      ...later,
    ).map((entry) => ({ ...entry, at: 0 })),
  }
  const repository = {
    battleHistoryByToken: vi.fn().mockResolvedValue(history),
  } as unknown as RepositoryPort
  return {
    history,
    repository,
    service: new PraetoriumService(
      repository,
      () => 10,
      () => 0,
    ),
  }
}
const frozenName = (answer: Awaited<ReturnType<PraetoriumService['fieldedCombat']>>) =>
  answer && ('pending' in answer ? 'pending' : (JSON.parse(answer.frozen.table[0]!) as { name: string }).name)

it('answers what a battle froze of an army to whoever reads the battle', async () => {
  const { service } = fixture()
  expect(await service.fieldedCombat('token', ALICE, BOB, 2)).toEqual({ frozen: frozenOf('Bob army'), picks: [{ entryId: 'immortals' }] })
  expect(await service.fieldedCombat('token', null, ALICE, 1)).toEqual({
    frozen: frozenOf('Alice army'),
    picks: [{ entryId: 'immortals' }],
  })
})

it('answers the attachment a frame shows by the seq that fielded it, through a correction at the same moment and its undo', async () => {
  // Alice corrects her list at seq 4 and undoes the correction at seq 5, every command at the same moment.
  const { service } = fixture([ALICE, fielded('Corrected army')], [ALICE, { kind: 'undo', target: 4 }])
  const screen = await service.screen('token', BOB)
  const shown = 'view' in screen ? screen.view.players.find((player) => player.id === ALICE)?.rosterSeq : undefined
  const read = async (rosterSeq: number) => frozenName(await service.fieldedCombat('token', BOB, ALICE, rosterSeq))
  expect([shown, await read(shown!), await read(4), await read(2), await read(3)]).toEqual([1, 'Alice army', 'Corrected army', null, null])
})

it('answers nothing once the battle is gone or the reader may no longer read it', async () => {
  const gone = fixture()
  vi.mocked(gone.repository.battleHistoryByToken).mockResolvedValue(undefined)
  const closed = fixture()
  // A battle nobody sits at any longer may not be watched.
  closed.history.players = []
  expect([await gone.service.fieldedCombat('token', BOB, ALICE, 1), await closed.service.fieldedCombat('token', BOB, ALICE, 1)]).toEqual([
    null,
    null,
  ])
})

it('keeps what a battle froze for the simulator off every screen and device', async () => {
  const { service } = fixture()
  const { workspace, screen } = await service.battleWorkspace('token', ALICE)
  const spectator = await service.screen('token', null)
  const sent = JSON.stringify([workspace.log, screen.view.players, 'view' in spectator ? spectator.view.players : null])
  expect(sent).toContain('Bob army')
  expect(sent).not.toContain('frozenCombat')
})

/** `fielded`, as a list past fielding's limits is fielded: without a freeze. */
const unfrozen = (name: string): Command => {
  const command = fielded(name) as Extract<Command, { kind: 'attach-roster' }>
  const { frozenCombat: _none, ...roster } = command.roster
  return { ...command, roster }
}

it('answers a list fielded without a freeze from the battle’s freeze cache, pending until it lands, and a list’s own freeze over it', async () => {
  const { history, repository, service } = fixture()
  history.log[1] = { ...history.log[1]!, command: unfrozen('Bob army') }
  repository.combatFreeze = vi
    .fn()
    .mockResolvedValueOnce({ status: 'pending', frozen: null })
    .mockResolvedValueOnce({ status: 'stored', frozen: frozenOf('cached') })
    .mockResolvedValueOnce({ status: 'refused', frozen: null })
    .mockResolvedValue({ status: 'stored', frozen: frozenOf('cached') })
  const read = async (playerId: string, rosterSeq: number) => frozenName(await service.fieldedCombat('token', ALICE, playerId, rosterSeq))
  expect([await read(BOB, 2), await read(BOB, 2), await read(BOB, 2), await read(ALICE, 1)]).toEqual([
    'pending',
    'cached',
    null,
    'Alice army',
  ])
})

it('queues the freeze of a list the append stored without one, off the click, and of no other', async () => {
  const { history, repository } = fixture()
  const seq = history.log.length + 1
  // The append marks a list it stored without a freeze (`freezePending`), from the command it stored.
  const appended = (command: Command, freezePending: boolean) => ({
    result: { outcome: 'appended', seq },
    log: [...history.log, { seq, by: ALICE, at: 0, command }],
    ...(freezePending ? { freezePending: true } : {}),
  })
  Object.assign(repository, {
    battleByToken: vi.fn().mockResolvedValue(history),
    submit: vi
      .fn()
      .mockResolvedValueOnce(appended(fielded('Frozen army'), false))
      .mockResolvedValueOnce(appended(unfrozen('Late army'), true)),
  })
  const freezeLater = vi.fn()
  const service = new PraetoriumService(
    repository,
    () => 10,
    () => 0,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    freezeLater,
  )
  await service.submit('token', ALICE, history.log.length, fielded('Frozen army'))
  await service.submit('token', ALICE, history.log.length, unfrozen('Late army'))
  expect(freezeLater.mock.calls).toEqual([['battle', seq]])
})
