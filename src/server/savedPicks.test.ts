import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { saveRosterSchema } from '../contracts/schemas'
import type { LoggedCommand, Roster } from '../core/battle'
import type { RosterPick } from '../core/roster'
import { lockedRosterRefusal, storedRosterContent } from '../core/rosterLock'
import { SAVED_DATASHEET_UNAVAILABLE } from '../shared/pricing'
import { app } from './app'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { gladiusTaskForce } from './vsOnly.fixtures'
import { rosterFromRow, rosterRow } from './rosterPersistence'
import { rosterForUse } from './rosterUsage'
import {
  battlePicksPin,
  savedPicks,
  servedBattleLog,
  servedLoadout,
  servedRoster,
  servedSealedRoster,
  storedWithTranslations,
} from './savedPicks'
import { RosterService } from './services/rosterService'
import { SealedEventService } from './services/sealedEventService'
import type { RepositoryPort } from './productRepository'

const fixture = vi.hoisted(() => ({
  // The sealed-event fixture's Space Marines book in the `codex` rules version, and the saved entry it reads as its
  // Captain in Gravis Armour, whose VS pick the translation is.
  catalogueId: 'codex~e0af-67df-9d63-8fb7',
  copiedAt: '2026-11-20T00:00:00.000Z',
  pick: { entryId: '152d-fdb1-dfcd-2251', toggles: { warlord: 1 } } as RosterPick,
  vs: { models: { 'space-marines.captain-in-gravis-armour.captain': 1 }, options: {} },
  // What the battle gate kept for the same pick in one battle's army, apart from the saved lists' translation.
  battleVs: { models: { 'host.captain': 1 }, options: { 'host.captain.relic': { 'host.relic-blade': 1 } } },
  // A Marine codex datasheet ID retired-ids.json replaces, and the replacement a saved roster would read it as.
  retired: { entryId: 'profile-unit-4eef-e313-1eea-94a6-d358-df4a-1c2f-4bff' } as RosterPick,
  replacement: { entryId: '287a-5c60-5a7e-80a8' } as RosterPick,
  text: '',
  battleText: '',
  // Whether the composition a snapshot ships is read, as the sealed-event fixture's loader reads its own, or this file's.
  shippedComposition: false,
}))

vi.mock('../shared/savedPicks.pin.json', async () => {
  const { hash } = await import('node:crypto')
  const { savedPickKey } = await import('../core/savedPicks')
  const key = savedPickKey({ rulesVersion: 'codex', catalogueId: fixture.catalogueId, detachmentIds: [] }, fixture.pick)
  // A plain book ID keys in the base the translator ran on, which a newer base has since replaced.
  const replaced = savedPickKey({ rulesVersion: 'older', catalogueId: 'cat', detachmentIds: [] }, fixture.replacement)
  fixture.text = JSON.stringify({ format: 'praetorium.saved-picks.v1', picks: { [key]: fixture.vs, [replaced]: fixture.vs } })
  return {
    default: {
      format: 'praetorium.saved-picks-pin.v1',
      sha256: hash('sha256', fixture.text),
      copiedAt: fixture.copiedAt,
      rulesVersion: 'older',
    },
  }
})
// A battle's translations hold one army, `battle-1`'s at seq 1, as the gate read it.
vi.mock('../shared/battlePicks.pin.json', async () => {
  const { hash } = await import('node:crypto')
  const { historyList } = await import('../core/historyIds')
  const { canonicalJson } = await import('../core/text')
  const read = historyList({ catalogueId: fixture.catalogueId, detachmentIds: [] as string[], picks: [fixture.pick] })
  const of = hash('sha256', canonicalJson({ catalogueId: read.catalogueId, detachmentIds: read.detachmentIds, picks: read.picks }))
  const armies = { 'battle-1/1': { of, picks: { 0: fixture.battleVs } } }
  fixture.battleText = JSON.stringify({ format: 'praetorium.battle-picks.v1', armies })
  const pin = { format: 'praetorium.saved-picks-pin.v1', copiedAt: '2026-11-10T00:00:00.000Z', rulesVersion: 'codex' }
  return { default: { ...pin, sha256: hash('sha256', fixture.battleText) } }
})
vi.mock('./app', () => ({ app: vi.fn() }))
// A plain book ID reads on the base rules version, which these tests name `codex`, while its translations key in `older`.
vi.mock('./catalogueComposition', async (original) => {
  const actual = await original<typeof import('./catalogueComposition')>()
  return {
    ...actual,
    readCatalogueComposition: (directory: string) =>
      fixture.shippedComposition ? actual.readCatalogueComposition(directory) : { editions: [{ base: true, edition: { id: 'codex' } }] },
  }
})

const copiedAt = Date.parse(fixture.copiedAt)
const before = copiedAt - 1
const after = copiedAt + 1
const row = (updatedAt: number) => ({
  id: 'roster-1',
  userId: 'user-1',
  name: 'Army',
  automaticName: false,
  catalogueId: fixture.catalogueId,
  detachmentId: '[]',
  disposition: null,
  limit: 1000,
  pointsBudget: null,
  picks: JSON.stringify([fixture.pick]),
  prep: null,
  tags: '[]',
  waivedRules: '[]',
  optionalRules: '[]',
  borrowedDetachmentId: null,
  baseRosterId: null,
  locked: true,
  archived: false,
  sharingDeclined: false,
  printedDefaults: true,
  copiedFromRosterId: null,
  visibility: 'private' as const,
  source: 'editable' as const,
  createdAt: updatedAt,
  updatedAt,
})
const roster = (updatedAt: number) => ({ catalogueId: fixture.catalogueId, detachmentIds: [], picks: [fixture.pick], updatedAt })
const sealed = {
  name: 'Army',
  text: '',
  built: {
    catalogueId: fixture.catalogueId,
    revision: 'r',
    limit: 1000,
    detachment: null,
    disposition: null,
    picks: [fixture.pick],
    units: [],
  },
} as Roster
/** A log of one army at seq 1, its picks as `sealed` holds them, fielded on their printed defaults, with `detachmentIds`. */
const battleLog = (detachmentIds: string[] = []) => {
  const fielded = { ...sealed, built: { ...sealed.built!, printedDefaults: true, detachmentIds } }
  return [{ seq: 1, by: 'player-1', at: after, command: { kind: 'attach-roster', roster: fielded } }] as LoggedCommand[]
}
const fieldedVs = (log: readonly LoggedCommand[]) => {
  const command = log[0]!.command
  return command.kind === 'attach-roster' ? command.roster.built?.picks?.[0]?.vs : undefined
}
const service = (updatedAt: number) =>
  new RosterService(
    {
      roster: vi.fn().mockResolvedValue(row(updatedAt)),
      usableRoster: vi.fn().mockResolvedValue({ roster: row(updatedAt), lentBy: null }),
    } as unknown as RepositoryPort,
    () => 0,
  )
/** The app fielding `roster-1` as stored, its picks `picks`, through the roster service, on the sealed-event fixture's rules. */
let sealedEvent: ReturnType<typeof sealedEventRosterFixture> | undefined
/** The sealed-event fixture, whose snapshot its loader reads on the composition it ships rather than this file's. */
const sealedEventRules = () => {
  if (sealedEvent) return sealedEvent
  fixture.shippedComposition = true
  try {
    return (sealedEvent = sealedEventRosterFixture('released'))
  } finally {
    fixture.shippedComposition = false
  }
}
const fielding = (picks: RosterPick[]) => {
  const { catalogue, rules } = sealedEventRules()
  // It buys the Detachment VS Data's checker asks every army but King of the Colosseum's for.
  const stored = {
    ...row(before),
    detachmentId: JSON.stringify([gladiusTaskForce.detachmentId]),
    picks: JSON.stringify(picks),
    waivedRules: JSON.stringify(['warlord']),
  }
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: {
      rosterService: new RosterService(
        { usableRoster: vi.fn().mockResolvedValue({ roster: stored, lentBy: null }) } as unknown as RepositoryPort,
        () => 0,
      ),
    },
    catalogueFor: async () => catalogue,
    rulesFor: async () => rules,
  } as never)
}
/** What fielding, or sealing, the list answers: its picks' VS builds, or why it can't be used. */
const used = (options?: { sealing: true }) =>
  rosterForUse('user-1', 'roster-1', options).then(
    ({ snapshot }) => snapshot.built?.picks?.map((pick) => pick.translatedVs ?? pick.vs),
    (response: Response) => response.text(),
  )

beforeAll(async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-picks-'))
  fs.mkdirSync(path.join(directory, 'saved-picks'))
  const { savedPicksPin } = await import('./savedPicks')
  fs.writeFileSync(path.join(directory, 'saved-picks', `${savedPicksPin.sha256}.json`), fixture.text)
  fs.mkdirSync(path.join(directory, 'battle-picks'))
  fs.writeFileSync(path.join(directory, 'battle-picks', `${battlePicksPin!.sha256}.json`), fixture.battleText)
  vi.stubEnv('DATA_DIR', directory)
  await vi.waitFor(() => {
    if (!savedPicks() || !fieldedVs(servedBattleLog('battle-1', battleLog()))) throw new Error('the translations are still loading')
  })
})

describe('served saved records', () => {
  it('give a roster last saved before the copy its translation', () => {
    expect(servedRoster(roster(before)).picks[0]?.translatedVs).toEqual(fixture.vs)
  })

  it('give a roster last saved as the copy was taken its translation', () => {
    expect(servedRoster(roster(copiedAt)).picks[0]?.translatedVs).toEqual(fixture.vs)
  })

  it('give a roster saved since the copy none', () => {
    expect(servedRoster(roster(after)).picks[0]?.translatedVs).toBeUndefined()
  })

  it('keep a translation out of the pick’s own vs', () => {
    expect(servedRoster(roster(before)).picks[0]?.vs).toBeUndefined()
  })

  it('give a loadout created before the copy its translation', () => {
    expect(servedLoadout({ catalogueId: fixture.catalogueId, pick: fixture.pick, createdAt: before }).pick.translatedVs).toEqual(fixture.vs)
  })

  it('give a loadout on a plain book ID, holding a retired ID, the translation of the current ID it reads as', () => {
    // An old client can still save a retired datasheet ID under a current book, and translations key the current one.
    expect(servedLoadout({ catalogueId: 'cat', pick: fixture.retired, createdAt: before }).pick).toEqual({
      ...fixture.retired,
      translatedVs: fixture.vs,
    })
  })

  it('give a loadout created since the copy none', () => {
    expect(servedLoadout({ catalogueId: fixture.catalogueId, pick: fixture.pick, createdAt: after }).pick.translatedVs).toBeUndefined()
  })

  it('give a list sealed before the copy its translation', () => {
    expect(servedSealedRoster(sealed, before).built?.picks?.[0]?.translatedVs).toEqual(fixture.vs)
  })

  it('give a list sealed since the copy none', () => {
    expect(servedSealedRoster(sealed, after).built?.picks?.[0]?.translatedVs).toBeUndefined()
  })

  it('give a list with no submission time none', () => {
    expect(servedSealedRoster(sealed, null).built?.picks?.[0]?.translatedVs).toBeUndefined()
  })

  it('give the owner’s roster its translation', async () => {
    const translatedOf = (picks: readonly RosterPick[]) => picks[0]?.translatedVs
    expect(translatedOf((await service(before).rosterAccess('roster-1', 'user-1'))?.roster.picks ?? [])).toEqual(fixture.vs)
  })
})

it('serves no unrevealed sealed list to a reader who may not see it', async () => {
  const sealedEventRoster = vi.fn().mockResolvedValue({
    snapshot: JSON.stringify(sealed),
    submittedAt: before,
    format: 'tournament',
    revealedAt: null,
    sealed: { userId: 'ada', status: 'accepted', teamId: null },
    reader: null,
  })
  const events = new SealedEventService({ sealedEventRoster } as Partial<RepositoryPort> as RepositoryPort, () => 0, { notify: vi.fn() })
  expect(await events.sealedEventRoster('tournament', 'ada', undefined, 'grace')).toBeNull()
})

it('lets a locked roster saved back as it was served through the lock', async () => {
  const served = (await service(before).rosterAccess('roster-1', 'user-1'))!.roster
  // As a sync stores it: parsed as a save, then written as a row.
  const saved = storedRosterContent({ ...rosterRow(saveRosterSchema.parse(served)), automaticName: served.automaticName })
  expect(lockedRosterRefusal({ ...storedRosterContent(row(before)), locked: true }, saved)).toBeNull()
})

it('fields and seals a saved roster as it is stored, never by the translation it would be served', async () => {
  // The translation builds the Captain, as his own VS pick would.
  fielding([{ ...fixture.pick, vs: fixture.vs }])
  const built = [expect.objectContaining(fixture.vs)]
  expect([await used(), await used({ sealing: true })]).toEqual([built, built])
  // Stored without one, he is a datasheet VS Data can't build.
  fielding([fixture.pick])
  const answers = [await used(), await used({ sealing: true })]
  expect(answers.map((answer) => typeof answer === 'string' && answer.includes(SAVED_DATASHEET_UNAVAILABLE))).toEqual([true, true])
})

describe('a write to a list saved before the copy', () => {
  const writer = () => {
    const keepRosterTranslations = vi.fn().mockResolvedValue(true)
    const saveRoster = vi.fn().mockResolvedValue('updated')
    const repository = {
      roster: vi.fn().mockResolvedValue(row(before)),
      keepRosterTranslations,
      saveRoster,
      setRosterLocked: vi.fn().mockResolvedValue(true),
      setRosterVisibility: vi.fn().mockResolvedValue(true),
      setRosterArchived: vi.fn().mockResolvedValue(true),
      splitRosterVariant: vi.fn().mockResolvedValue(true),
      rosterGroupByUser: vi.fn().mockResolvedValue([{ id: 'roster-1' }, { id: 'roster-2' }]),
    }
    const kept = () => keepRosterTranslations.mock.calls[0]?.[2]?.[0]?.vs
    return { rosters: new RosterService(repository as unknown as RepositoryPort, () => after), kept, saveRoster, keepRosterTranslations }
  }

  it('keeps its translations as its own when it is locked', async () => {
    const { rosters, kept } = writer()
    await rosters.setRosterLocked('user-1', 'roster-1', true)
    expect(kept()).toEqual(fixture.vs)
  })

  it('keeps its translations as its own when its visibility changes', async () => {
    const { rosters, kept } = writer()
    await rosters.setRosterVisibility('user-1', 'roster-1', 'public')
    expect(kept()).toEqual(fixture.vs)
  })

  it('keeps its translations as its own when it is archived', async () => {
    const { rosters, kept } = writer()
    await rosters.setRosterArchived('user-1', 'roster-1', true)
    expect(kept()).toEqual(fixture.vs)
  })

  it('keeps every variant a split moves on its translations', async () => {
    const { rosters, keepRosterTranslations } = writer()
    await rosters.splitRosterVariant('user-1', 'roster-1')
    expect(keepRosterTranslations.mock.calls.map(([id]) => id)).toEqual(['roster-1', 'roster-2'])
  })

  it('lets a locked list saved back as stored through the lock with them', async () => {
    const { rosters, saveRoster } = writer()
    const stored = rosterFromRow(row(before), true)
    await rosters.saveRoster('user-1', {
      ...saveRosterSchema.parse(stored),
      id: 'roster-1',
      automaticName: stored.automaticName,
      visibility: stored.visibility,
      source: stored.source,
    })
    const written = { ...row(before), picks: JSON.stringify([{ ...fixture.pick, vs: fixture.vs }]) }
    const saved = { ...saveRoster.mock.calls[0]![0], automaticName: stored.automaticName }
    expect(lockedRosterRefusal({ ...storedRosterContent(written), locked: true }, storedRosterContent(saved))).toBeNull()
  })
})

it('keeps what the public maps read out of every write, though the list is served it', async () => {
  // Damned Legionnaires in an Adepta Sororitas list, which `movedUnitVs` reads on every open.
  const moved = { ...row(before), catalogueId: 'b39e-4401-8f3e-fdf7', picks: JSON.stringify([{ entryId: 'de04-7058-de9d-d8b8' }]) }
  const served: readonly RosterPick[] = servedRoster(rosterFromRow(moved)).picks
  expect(served[0]?.translatedVs).toBeDefined()
  expect(await storedWithTranslations(moved)).toBeNull()
})

it('waits for translations still loading before a write moves a list past them', async () => {
  vi.resetModules()
  const { keepServedTranslations } = await import('./services/rosterService')
  const keepRosterTranslations = vi.fn().mockResolvedValue(true)
  const repository = { roster: vi.fn().mockResolvedValue(row(before)), keepRosterTranslations }
  await keepServedTranslations(repository as unknown as RepositoryPort, 'roster-1', 'user-1')
  expect(keepRosterTranslations.mock.calls[0]?.[2]?.[0]?.vs).toEqual(fixture.vs)
})

describe('a served battle log', () => {
  it('gives the army the battle gate read its picks’ translations as their own, whenever it was fielded', () => {
    expect(fieldedVs(servedBattleLog('battle-1', battleLog()))).toEqual(fixture.battleVs)
  })

  it('gives an army at the same place in another battle none', () => {
    expect(fieldedVs(servedBattleLog('battle-2', battleLog()))).toBeUndefined()
  })

  it('gives an army that no longer reads as the gate read it none', () => {
    expect(fieldedVs(servedBattleLog('battle-1', battleLog(['other-detachment'])))).toBeUndefined()
  })
})
