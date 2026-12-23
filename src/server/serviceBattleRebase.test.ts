import { expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import { ALICE, BOB, NAMES, advance, builtRoster, log, roster, started } from '../core/battle.fixtures'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

const cards = [
  { key: 'a', name: 'Behind Enemy Lines' },
  { key: 'b', name: 'Bring It Down' },
  { key: 'c', name: 'Area Denial' },
  { key: 'd', name: 'Storm Hostile Objective' },
]
const tactical: [string, Command] = [
  ALICE,
  { kind: 'set-prep', stratagems: [], primary: null, secondaryMode: 'tactical', secondaries: [], secondaryDeck: cards },
]
const draw: Command = { kind: 'draw-secondaries', secondaries: cards.slice(0, 2) }
const setup: [string, Command][] = [
  [ALICE, roster('Ultramarines')],
  [BOB, roster('Death Guard')],
]
const changed = roster('Dark Angels')

/** The sequence the product database is asked to append Alice's `command` at, when she worked it out before `since`. */
async function appendedAt(seen: [string, Command][], since: [string, Command][], command: Command, rebase = true) {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(...seen, ...since),
  }
  const repository = {
    battleHistoryByToken: vi.fn().mockResolvedValue(history),
    battleByToken: vi.fn().mockResolvedValue(history),
    submit: vi.fn().mockResolvedValue({ result: { outcome: 'stale', seq: history.log.length }, log: history.log }),
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 10,
    () => 0,
  )
  await service.submit('token', ALICE, seen.length, command, undefined, undefined, rebase)
  return vi.mocked(repository.submit).mock.calls[0]![0].expectedSeq
}

it('draws against the newer history when the opponent acted without touching the hand', async () => {
  const seen = [...started(), tactical]
  const since: [string, Command][] = [[BOB, { kind: 'adjust-cp', delta: 1 }]]
  expect(await appendedAt(seen, since, draw)).toBe(seen.length + since.length)
})

it('stays stale when the hand was drawn from another device meanwhile', async () => {
  const seen = [...started(), tactical]
  expect(await appendedAt(seen, [[ALICE, draw]], draw)).toBe(seen.length)
})

it('attaches a roster against the newer history when the opponent only ticked their own setup', async () => {
  const since: [string, Command][] = [
    [BOB, { kind: 'set-painted', painted: false }],
    [BOB, { kind: 'set-setup-checked', step: 1, checked: true }],
  ]
  expect(await appendedAt(setup, since, changed)).toBe(setup.length + since.length)
})

it('keeps a roster checked at the sender’s sequence there, though the opponent only ticked their setup', async () => {
  const since: [string, Command][] = [[BOB, { kind: 'set-painted', painted: false }]]
  expect(await appendedAt(setup, since, changed, false)).toBe(setup.length)
})

it('stays stale when the same seat changed its roster meanwhile', async () => {
  expect(await appendedAt(setup, [[ALICE, roster('Blood Angels')]], changed)).toBe(setup.length)
})

it('stays stale when the opponent changed their list or set the first turn meanwhile', async () => {
  expect(await appendedAt(setup, [[BOB, roster('Necrons')]], changed)).toBe(setup.length)
  expect(await appendedAt(setup, [[BOB, { kind: 'set-first-turn', firstPlayerId: BOB }]], changed)).toBe(setup.length)
})

it('stays stale when the side chose its Force Disposition meanwhile', async () => {
  const seen: [string, Command][] = [
    [ALICE, builtRoster('Death Guard', ['Plague Marines'])],
    [BOB, roster('Ultramarines')],
  ]
  const since: [string, Command][] = [[ALICE, { kind: 'set-side-disposition', side: 0, disposition: 'reconnaissance' }]]
  expect(await appendedAt(seen, since, changed)).toBe(seen.length)
})

it('stays stale when a list is corrected mid-battle while the opponent acts', async () => {
  const seen = started()
  expect(await appendedAt(seen, [[BOB, { kind: 'adjust-cp', delta: 1 }]], changed)).toBe(seen.length)
})

// A correction that swaps two picks sends its steps one after another; the opponent's write between them mustn't cut it short.
it('records an army pick against the newer history when the opponent acted without touching the army or the moment', async () => {
  const seen = started()
  const pick: Command = { kind: 'use-army-choice', rule: 'Combat Doctrines', option: 'Assault Doctrine' }
  expect(await appendedAt(seen, [[BOB, { kind: 'adjust-cp', delta: 1 }]], pick)).toBe(seen.length + 1)
  expect(await appendedAt(seen, [[ALICE, advance()]], pick)).toBe(seen.length)
  expect(await appendedAt(seen, [[ALICE, pick]], { ...pick, option: 'Tactical Doctrine' })).toBe(seen.length)
})
