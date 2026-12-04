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

/** Alice's army fielded, Bob's, the battle begun, then whatever `later` holds; each command's `at` is its index. */
function fixture(...later: [string, Command][]) {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log([ALICE, fielded('Alice army')], [BOB, fielded('Bob army')], [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }], ...later),
  }
  const repository = {
    battleHistoryByToken: vi.fn().mockResolvedValue(history),
  } as unknown as RepositoryPort
  return {
    repository,
    service: new PraetoriumService(
      repository,
      () => 10,
      () => 0,
    ),
  }
}
const frozenName = (answer: Awaited<ReturnType<PraetoriumService['fieldedCombat']>>) =>
  answer && (JSON.parse(answer.frozen.table[0]!) as { name: string }).name

it('answers what a battle froze of an army to whoever reads the battle', async () => {
  const { service } = fixture()
  expect(await service.fieldedCombat('token', ALICE, BOB, 1)).toEqual({ frozen: frozenOf('Bob army'), picks: [{ entryId: 'immortals' }] })
  expect(await service.fieldedCombat('token', null, ALICE, 0)).toEqual({
    frozen: frozenOf('Alice army'),
    picks: [{ entryId: 'immortals' }],
  })
})

it('answers the attachment a frame shows, through a corrected list and its undo, rereading the log only for one it has not indexed', async () => {
  // Alice corrects her list at seq 4, fielded at 3, and undoes the correction at seq 5: a frame before the correction or
  // after its undo shows the list fielded at 0, one between them the list fielded at 3.
  const { service, repository } = fixture([ALICE, fielded('Corrected army')], [ALICE, { kind: 'undo', target: 4 }])
  const read = async (fieldedAt: number) => frozenName(await service.fieldedCombat('token', BOB, ALICE, fieldedAt))
  expect([await read(0), await read(3), await read(0), await read(7)]).toEqual(['Alice army', 'Corrected army', 'Alice army', null])
  expect(vi.mocked(repository.battleHistoryByToken)).toHaveBeenCalledTimes(2)
})

it('keeps what a battle froze for the simulator off every screen and device', async () => {
  const { service } = fixture()
  const { workspace, screen } = await service.battleWorkspace('token', ALICE)
  const spectator = await service.screen('token', null)
  const sent = JSON.stringify([workspace.log, screen.view.players, 'view' in spectator ? spectator.view.players : null])
  expect(sent).toContain('Bob army')
  expect(sent).not.toContain('frozenCombat')
})
