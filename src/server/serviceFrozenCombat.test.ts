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
  return new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
}
const frozenName = (answer: Awaited<ReturnType<PraetoriumService['fieldedCombat']>>) =>
  answer && (JSON.parse(answer.frozen.table[0]!) as { name: string }).name

it('answers what a battle froze of an army to whoever reads the battle', async () => {
  const service = fixture()
  expect(await service.fieldedCombat('token', ALICE, BOB)).toEqual({ frozen: frozenOf('Bob army'), picks: [{ entryId: 'immortals' }] })
  expect(await service.fieldedCombat('token', null, ALICE)).toEqual({ frozen: frozenOf('Alice army'), picks: [{ entryId: 'immortals' }] })
})

it('answers a frame as the log stood then, through a corrected list and its undo', async () => {
  // Alice corrects her list at seq 4, fielded at 3, and undoes the correction at seq 5.
  const service = fixture([ALICE, fielded('Corrected army')], [ALICE, { kind: 'undo', target: 4 }])
  const read = async (frame: { seq?: number; fieldedAt?: number }) => frozenName(await service.fieldedCombat('token', BOB, ALICE, frame))
  expect([
    await read({ seq: 3, fieldedAt: 0 }),
    await read({ seq: 4, fieldedAt: 3 }),
    await read({ seq: 4, fieldedAt: 0 }),
    await read({ seq: 5, fieldedAt: 0 }),
    await read({ fieldedAt: 3 }),
    await read({ seq: 9 }),
  ]).toEqual(['Alice army', 'Corrected army', null, 'Alice army', null, null])
})

it('weighs every other seat’s frozen army against a list fielded for one', async () => {
  const service = fixture()
  const bytes = (name: string) => new TextEncoder().encode(JSON.stringify(frozenOf(name))).length
  expect(await service.frozenCombatBytesBeside('token', ALICE)).toBe(bytes('Bob army'))
})

it('keeps what a battle froze for the simulator off every screen and device', async () => {
  const service = fixture()
  const { workspace, screen } = await service.battleWorkspace('token', ALICE)
  const spectator = await service.screen('token', null)
  const sent = JSON.stringify([workspace.log, screen.view.players, 'view' in spectator ? spectator.view.players : null])
  expect(sent).toContain('Bob army')
  expect(sent).not.toContain('frozenCombat')
})
