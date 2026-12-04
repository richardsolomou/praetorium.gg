import { expect, it, vi } from 'vitest'
import { ALICE, BOB, NAMES, builtRoster, log } from '../core/battle.fixtures'
import type { Command } from '../core/battle'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

// What a battle froze for the simulator, as the server writes it into the fielding command.
const frozenCombat = { table: ['{"name":"Immortals"}'], units: { '0:0': '{"$":0}' } }
const fielded = (name: string): Command => {
  const command = builtRoster(name, ['Immortals']) as Extract<Command, { kind: 'attach-roster' }>
  return {
    ...command,
    roster: {
      ...command.roster,
      frozenCombat,
      // As every list fielded since choices start on their printed default, which the fold reads as it was fielded.
      built: { ...command.roster.built!, printedDefaults: true, picks: [{ entryId: 'immortals' }] },
    },
  } as Command
}

function fixture() {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log([ALICE, fielded('Alice army')], [BOB, fielded('Bob army')], [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]),
  }
  const repository = {
    battleHistoryByToken: vi.fn().mockResolvedValue(history),
  } as unknown as RepositoryPort
  return new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
}

it('answers what a battle froze of an army to whoever reads the battle', async () => {
  const service = fixture()
  expect(await service.fieldedCombat('token', ALICE, BOB)).toEqual({ frozen: frozenCombat, picks: [{ entryId: 'immortals' }] })
  expect(await service.fieldedCombat('token', null, ALICE)).toEqual({ frozen: frozenCombat, picks: [{ entryId: 'immortals' }] })
})

it('keeps what a battle froze for the simulator off every screen and device', async () => {
  const service = fixture()
  const { workspace, screen } = await service.battleWorkspace('token', ALICE)
  const spectator = await service.screen('token', null)
  const sent = JSON.stringify([workspace.log, screen.view.players, 'view' in spectator ? spectator.view.players : null])
  expect(sent).toContain('Bob army')
  expect(sent).not.toContain('frozenCombat')
})
