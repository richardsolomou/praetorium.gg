import { expect, it, vi } from 'vitest'
import { ALICE, builtRoster, log, NAMES } from '../core/battle.fixtures'
import type { Command } from '../core/battle'
import type { RosterPick } from '../core/roster'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { app } from './app'
import { battleCombatants } from './battleCombatants'
import { withFrozenCombat } from './rosterUsage'
import { PraetoriumService } from './service'
import { gravisCaptain, intercessorSquad, ledSquadReleases, spaceMarines } from './vsOnly.fixtures'

vi.mock('./app', () => ({ app: vi.fn() }))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

// A led squad whose battle has a transport that splits it, read through the service once the catalogue renamed its guns.
it.each(['the command', 'the freeze cache'])('reads the half of a split squad its Leader isn’t with as %s froze it', async (from) => {
  const { fielded: fieldedBook, later } = ledSquadReleases()
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }
  const pickOf = (entryId: string): RosterPick => ({ entryId, vs: vsFirstPickOf(fieldedBook, list, entryId)! })
  const [squad, captain] = [pickOf(intercessorSquad.entryId), pickOf(gravisCaptain.entryId)]
  const command = builtRoster('Split army', ['Squad', 'Captain', 'Transport']) as Extract<Command, { kind: 'attach-roster' }>
  const [first, second, transport] = command.roster.built!.units
  const units = [
    { ...first!, key: `0-${squad.entryId}`, entryId: squad.entryId, keywords: ['BATTLELINE'] },
    { ...second!, key: `1-${captain.entryId}`, entryId: captain.entryId, attachedTo: `0-${squad.entryId}` },
    { ...transport!, transport: true, splitsUnit: { selectors: ['BATTLELINE'] } },
  ]
  const picks = [squad, { ...captain, attachedTo: 0 }]
  const built = { ...command.roster.built!, ...list, revision: fieldedBook.revision, printedDefaults: true as const, picks, units }
  const { frozenCombat, ...roster } = await withFrozenCombat({ ...command.roster, built }, fieldedBook, null)
  const own = from === 'the command'
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(
      [ALICE, { ...command, roster: own ? { ...roster, frozenCombat } : roster }],
      [ALICE, { kind: 'split-unit', unitKey: units[0]!.key, split: { transportKey: transport!.key, models: [3], joined: [] } }],
    ),
  }
  const service = new PraetoriumService(
    { battleHistoryByToken: async () => history, combatFreeze: async () => ({ status: 'stored', frozen: frozenCombat }) } as never,
    () => 10,
    () => 0,
  )
  vi.mocked(app).mockReturnValue({ service, catalogueFor: async () => later, rulesFor: async () => null } as never)

  const read = async (asked: RosterPick[]) => {
    const { combatants } = await battleCombatants(ALICE, {
      ...list,
      picks: asked,
      pickIndices: [0],
      inactivePicks: [],
      battle: { token: 'token', playerId: ALICE, rosterSeq: 1 },
    } as never)
    return [
      combatants[0]?.companions.length,
      combatants[0]?.carriers.some((carrier) => carrier.weapons.some((weapon) => weapon.name === 'Bolt Rifle Mk II')),
    ]
  }
  expect([await read(picks), await read([squad, captain])]).toEqual([
    [1, false],
    [0, false],
  ])
})
