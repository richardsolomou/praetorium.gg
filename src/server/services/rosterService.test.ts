import { describe, expect, it, vi } from 'vitest'
import type { RepositoryPort } from '../productRepository'
import { RosterService } from './rosterService'
import { type FrozenPick, frozenPickKey } from '../../core/frozenPicks'
import { LOCKED_ROSTER_MESSAGE } from '../../core/rosterLock'

const row = {
  id: 'roster-1',
  userId: 'user-1',
  name: 'Army',
  automaticName: true,
  catalogueId: 'faction',
  detachmentId: '[]',
  disposition: null,
  limit: 2000,
  picks: '[]',
  prep: 'unused preparation data',
  tags: '[]',
  waivedRules: '[]',
  optionalRules: '[]',
  borrowedDetachmentId: null,
  visibility: 'private',
  source: 'editable',
  createdAt: 1,
  updatedAt: 2,
} as const

it('builds a library summary from compact data without reading full rosters', async () => {
  const rostersByUser = vi.fn()
  const { picks: _picks, prep: _prep, tags: _tags, userId: _userId, ...fields } = row
  const rosterSummariesByUser = vi.fn().mockResolvedValue([{ ...fields, unitCount: 2 }])
  const service = new RosterService({ rostersByUser, rosterSummariesByUser } as unknown as RepositoryPort, () => 0)
  expect(await service.savedRosterSummaries('user-1')).toMatchObject([{ id: 'roster-1', unitCount: 2, name: 'Army' }])
  expect(rostersByUser).not.toHaveBeenCalled()
})

it('loads a bounded roster page without reading the full library', async () => {
  const rostersByUser = vi.fn()
  const rostersByIds = vi.fn().mockResolvedValue([row])
  const service = new RosterService({ rostersByUser, rostersByIds } as unknown as RepositoryPort, () => 0)
  expect(await service.savedRostersByIds('user-1', ['roster-1'])).toMatchObject([{ id: 'roster-1', prep: null }])
  expect(rostersByIds).toHaveBeenCalledWith('user-1', ['roster-1'])
  expect(rostersByUser).not.toHaveBeenCalled()
})

it('reports the persisted version when the database advances it beyond the clock', async () => {
  const saveRoster = vi.fn().mockResolvedValue('updated')
  const service = new RosterService(
    { saveRoster, roster: vi.fn().mockResolvedValue({ ...row, updatedAt: 1_235 }) } as unknown as RepositoryPort,
    () => 1_234,
  )
  const roster = {
    id: 'roster-1',
    name: 'Army',
    catalogueId: 'faction',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    picks: [],
    prep: null,
    visibility: 'private',
    source: 'editable',
  } as const

  const { updatedAt } = await service.saveRoster('user-1', roster)

  expect(updatedAt).toBe(1_235)
})

describe('a record as last built that a save sends', () => {
  const pick = { entryId: 'captain-entry', choices: { 'wargear-choice': 'relic-blade' } }
  const frozen: FrozenPick = {
    key: frozenPickKey(pick),
    rulesVersion: 'mfm-1-7',
    capturedAt: 1,
    name: 'Captain',
    points: 80,
    models: 1,
    wargear: [{ name: 'Relic blade', count: 1 }],
    enhancements: [],
    upgrades: [],
    errors: [],
    combat: null,
  }
  const storing = (picks: unknown[]) =>
    new RosterService({ roster: vi.fn().mockResolvedValue({ ...row, picks: JSON.stringify(picks) }) } as unknown as RepositoryPort, () => 0)

  it('is the one the roster stores for the pick, whatever the client sends or leaves out', async () => {
    const service = storing([{ ...pick, frozen }])
    const forged = { ...pick, frozen: { ...frozen, points: 5 } }
    expect(await service.withIssuedRecords('user-1', [forged, pick], { id: 'roster-1' })).toEqual([
      { ...pick, frozen },
      { ...pick, frozen },
    ])
  })

  it('is dropped where the roster stores none for that build', async () => {
    const edited = { ...pick, choices: { 'wargear-choice': 'power-fist' } }
    expect(await storing([{ ...pick, frozen }]).withIssuedRecords('user-1', [{ ...edited, frozen }], { id: 'roster-1' })).toEqual([edited])
  })

  it('comes from the variant group a new variant joins, read as rostersByIds takes it', async () => {
    const group = Array.from({ length: 25 }, (_, at) => ({ id: `roster-${at}`, name: 'List', automaticName: false }))
    const rostersByIds = vi.fn(async (_userId: string, ids: string[]) => {
      if (new Set(ids).size !== ids.length || ids.length > 20) throw new Error('Invalid roster query')
      return ids.map((id) => ({ ...row, id, picks: JSON.stringify(id === 'roster-24' ? [{ ...pick, frozen }] : []) }))
    })
    const service = new RosterService(
      { rosterGroupByUser: vi.fn().mockResolvedValue(group), rostersByIds } as unknown as RepositoryPort,
      () => 0,
    )
    const copied = { ...pick, frozen: { ...frozen, points: 5 } }
    expect(await service.withIssuedRecords('user-1', [copied], { baseRosterId: 'roster-0' })).toEqual([{ ...pick, frozen }])
  })

  it('is not looked for in the variant group when the list the variant copies holds none', async () => {
    const unread = () => Promise.reject(new Error('the variant group was read'))
    const service = new RosterService({ rosterGroupByUser: unread, rostersByIds: unread } as unknown as RepositoryPort, () => 0)
    expect(await service.withIssuedRecords('user-1', [pick], { baseRosterId: 'roster-0' })).toEqual([pick])
  })

  it('is never read from a roster somebody else owns', async () => {
    expect(await storing([{ ...pick, frozen }]).withIssuedRecords('user-2', [{ ...pick, frozen }], { id: 'roster-1' })).toEqual([pick])
  })
})

describe('unit notes on a shared roster', () => {
  const picks = JSON.stringify([
    { entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' },
    { entryId: 'intercessors', nickname: 'Bravo', note: 'Push midfield.' },
  ])
  const prep = (shareNotes?: boolean) =>
    JSON.stringify({ stratagems: [], secondaries: [], ...(shareNotes === undefined ? {} : { shareNotes }) })
  const read = async (saved: { picks: string; prep: string | null; visibility: 'private' | 'unlisted' | 'public' }, readerId: string) => {
    const service = new RosterService({ roster: vi.fn().mockResolvedValue({ ...row, ...saved }) } as unknown as RepositoryPort, () => 0)
    return (await service.rosterAccess('roster-1', readerId))?.roster.picks
  }

  it('keeps notes from another reader of a public roster', async () => {
    expect((await read({ picks, prep: prep(), visibility: 'public' }, 'user-2'))?.map((pick) => pick.note)).toEqual([undefined, undefined])
  })

  it('keeps notes from another reader of an unlisted roster with no preparation saved', async () => {
    expect((await read({ picks, prep: null, visibility: 'unlisted' }, 'user-2'))?.map((pick) => pick.note)).toEqual([undefined, undefined])
  })

  it('keeps notes from another reader of a roster saved while its notes were shared', async () => {
    expect((await read({ picks, prep: prep(true), visibility: 'unlisted' }, 'user-2'))?.map((pick) => pick.note)).toEqual([
      undefined,
      undefined,
    ])
  })

  it('shows the owner their notes on a private roster', async () => {
    expect((await read({ picks, prep: prep(), visibility: 'private' }, 'user-1'))?.map((pick) => pick.note)).toEqual([
      'Hold home.',
      'Push midfield.',
    ])
  })

  it('shows another reader of a public roster the nicknames', async () => {
    expect((await read({ picks, prep: prep(), visibility: 'public' }, 'user-2'))?.map((pick) => pick.nickname)).toEqual(['Alpha', 'Bravo'])
  })
})
const edit = {
  id: 'roster-1',
  name: 'Army',
  catalogueId: 'faction',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  picks: [],
  prep: null,
  visibility: 'private',
  source: 'editable',
} as const

it('explains that a locked roster refused a save', async () => {
  const service = new RosterService(
    { roster: vi.fn(), saveRoster: vi.fn().mockResolvedValue('locked') } as unknown as RepositoryPort,
    () => 0,
  )
  const refusal = await service.saveRoster('user-1', edit).catch((error: unknown) => error)
  expect(refusal instanceof Response && { status: refusal.status, message: await refusal.text() }).toEqual({
    status: 409,
    message: LOCKED_ROSTER_MESSAGE,
  })
})

it('reports the version a lock change wrote', async () => {
  const setRosterLocked = vi.fn().mockResolvedValue(true)
  const service = new RosterService(
    { setRosterLocked, roster: vi.fn().mockResolvedValue({ ...row, locked: true, updatedAt: 9 }) } as unknown as RepositoryPort,
    () => 8,
  )
  expect(await service.setRosterLocked('user-1', 'roster-1', true)).toEqual({ updatedAt: 9 })
  expect(setRosterLocked).toHaveBeenCalledWith('roster-1', 'user-1', true, 8)
})

it('refuses to lock a roster somebody else owns', async () => {
  const service = new RosterService(
    { roster: vi.fn(), setRosterLocked: vi.fn().mockResolvedValue(false) } as unknown as RepositoryPort,
    () => 0,
  )
  const refusal = await service.setRosterLocked('user-2', 'roster-1', true).catch((error: unknown) => error)
  expect(refusal instanceof Response && refusal.status).toBe(403)
})

it('reports the version an archive change wrote', async () => {
  const setRosterArchived = vi.fn().mockResolvedValue(true)
  const service = new RosterService(
    { setRosterArchived, roster: vi.fn().mockResolvedValue({ ...row, archived: true, updatedAt: 9 }) } as unknown as RepositoryPort,
    () => 8,
  )
  expect(await service.setRosterArchived('user-1', 'roster-1', true)).toEqual({ updatedAt: 9 })
  expect(setRosterArchived).toHaveBeenCalledWith('roster-1', 'user-1', true, 8)
})

it('refuses to archive a roster somebody else owns', async () => {
  const service = new RosterService(
    { roster: vi.fn(), setRosterArchived: vi.fn().mockResolvedValue(false) } as unknown as RepositoryPort,
    () => 0,
  )
  const refusal = await service.setRosterArchived('user-2', 'roster-1', true).catch((error: unknown) => error)
  expect(refusal instanceof Response && refusal.status).toBe(403)
})

it("never tells a borrower which list a lent variant was built from, nor the owner's answer to sharing it", async () => {
  const lent = { ...row, baseRosterId: 'base-1', sharingDeclined: true, locked: false, archived: false, ownerId: 'user-1', lentAt: 3 }
  const service = new RosterService(
    {
      rostersLentTo: vi.fn().mockResolvedValue([lent]),
      namesByIds: vi.fn().mockResolvedValue(new Map([['user-1', { id: 'user-1', name: 'Owner' }]])),
    } as unknown as RepositoryPort,
    () => 0,
  )
  expect((await service.rostersLentTo('user-2')).map(({ summary }) => summary)).toMatchObject([
    { id: 'roster-1', baseRosterId: null, sharingDeclined: false },
  ])
})

it('reads a migrated library row as unlocked', async () => {
  const { picks: _picks, prep: _prep, tags: _tags, userId: _userId, ...fields } = row
  const service = new RosterService(
    { rosterSummariesByUser: vi.fn().mockResolvedValue([{ ...fields, locked: false, unitCount: 0 }]) } as unknown as RepositoryPort,
    () => 0,
  )
  expect((await service.savedRosterSummaries('user-1'))[0]?.locked).toBe(false)
})

describe('public roster discovery', () => {
  const picks = JSON.stringify([{ entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' }])
  const prep = JSON.stringify({
    stratagems: [],
    secondaries: [],
    shareNotes: true,
    reminders: [
      {
        key: 'r',
        ability: 'Oath',
        description: 'Pick a target.',
        timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
      },
    ],
  })
  const listed = { ...row, visibility: 'public' as const, picks, prep, baseRosterId: 'unlisted-base' }
  const discover = async (
    rows: (typeof listed)[],
    names = new Map([['user-1', { id: 'user-1', name: 'Owner', image: 'https://example.com/owner.png' }]]),
  ) => {
    const discoverRosters = vi.fn().mockResolvedValue({ rows, nextCursor: { at: 2, id: 'roster-1' } })
    const profilesByIds = vi.fn().mockResolvedValue(names)
    const service = new RosterService({ discoverRosters, profilesByIds } as unknown as RepositoryPort, () => 0)
    return service.discoverRosters({
      audience: 'public',
      viewerId: null,
      sort: 'updated-desc',
      catalogueIds: null,
      detachmentIds: null,
      before: null,
      limit: 24,
    })
  }

  it('names the owner of a discovered roster', async () => {
    expect((await discover([listed])).rosters.map((entry) => entry.owner.name)).toEqual(['Owner'])
  })

  it('shows the owner of a discovered roster by their profile picture', async () => {
    expect((await discover([listed])).rosters.map((entry) => entry.owner.image)).toEqual(['https://example.com/owner.png'])
  })

  it('leaves out a roster whose owner has no account', async () => {
    expect((await discover([listed], new Map())).rosters).toEqual([])
  })

  it('keeps the next page cursor when a roster is left out', async () => {
    expect((await discover([listed], new Map())).nextCursor).toEqual({ at: 2, id: 'roster-1' })
  })

  it('keeps unit notes and reminders out of a discovered roster summary', async () => {
    const [entry] = (await discover([listed])).rosters
    expect(JSON.stringify(entry!.summary)).not.toMatch(/Hold home|Pick a target/)
  })

  it('keeps the variant base out of a discovered roster summary', async () => {
    expect((await discover([listed])).rosters[0]!.summary.baseRosterId).toBeNull()
  })

  it('keeps the variant base out of a public profile roster', async () => {
    const publicRostersByUser = vi.fn().mockResolvedValue([listed])
    const service = new RosterService({ publicRostersByUser } as unknown as RepositoryPort, () => 0)
    expect((await service.publicRosters('user-1')).summaries[0]!.baseRosterId).toBeNull()
  })

  it('keeps the variant base from another reader of a public roster', async () => {
    const service = new RosterService({ roster: vi.fn().mockResolvedValue(listed) } as unknown as RepositoryPort, () => 0)
    expect((await service.rosterAccess('roster-1', 'user-2'))?.roster.baseRosterId).toBeNull()
  })

  it('shows the owner their own variant base', async () => {
    const service = new RosterService({ roster: vi.fn().mockResolvedValue(listed) } as unknown as RepositoryPort, () => 0)
    expect((await service.rosterAccess('roster-1', 'user-1'))?.roster.baseRosterId).toBe('unlisted-base')
  })
})

describe('the roster a copy came from', () => {
  /** `user-3`'s public copy of a list `user-1` owns. */
  const source = (visibility: 'private' | 'unlisted' | 'public', lentBy: string | null = null) => {
    const stored = { ...row, id: 'source', name: 'Original army', prep: null, visibility }
    const copy = { ...row, id: 'copy', userId: 'user-3', prep: null, visibility: 'public', copiedFromRosterId: 'source' }
    const roster = vi.fn(async (id: string) => (id === 'copy' ? copy : stored))
    const usableRoster = vi.fn().mockResolvedValue(lentBy ? { roster: stored, lentBy } : null)
    const namesByIds = vi.fn().mockResolvedValue(new Map([['user-1', { id: 'user-1', name: 'Original owner' }]]))
    return new RosterService({ roster, usableRoster, namesByIds } as unknown as RepositoryPort, () => 0)
  }

  it('opens a private roster read-only to a friend it is lent to, naming the lender', async () => {
    expect(await source('private', 'user-1').rosterAccess('source', 'user-2')).toMatchObject({
      editable: false,
      lentBy: { id: 'user-1', name: 'Original owner' },
    })
  })

  it('keeps the id of the list a roster was copied from away from its readers', async () => {
    expect((await source('public').rosterAccess('copy', 'user-2'))?.roster.copiedFromRosterId).toBeNull()
  })
})

describe('a roster under Saved', () => {
  const saved = (visibility: 'private' | 'unlisted' | 'public') => {
    const picks = JSON.stringify([{ entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' }])
    const roster = vi
      .fn()
      .mockResolvedValue({ ...row, picks, prep: JSON.stringify({ stratagems: [], secondaries: [], shareNotes: true }), visibility })
    const usableRoster = vi.fn().mockResolvedValue(null)
    const profilesByIds = vi.fn().mockResolvedValue(new Map([['user-1', { id: 'user-1', name: 'Owner', image: null }]]))
    return new RosterService({ roster, usableRoster, profilesByIds } as unknown as RepositoryPort, () => 0)
  }

  it('refuses a roster its owner made private', async () => {
    expect(await saved('private').savedRoster('roster-1', 'user-2')).toBeNull()
  })

  it('shows an unlisted roster to the player who saved its link, without its notes or its owner', async () => {
    const found = await saved('unlisted').savedRoster('roster-1', 'user-2')
    expect(found).toMatchObject({ own: false, owner: null })
    expect(JSON.stringify(found!.summary)).not.toMatch(/Hold home/)
    expect((await saved('public').savedRoster('roster-1', 'user-2'))?.owner).toMatchObject({ name: 'Owner' })
  })

  it('tells its owner the roster is their own', async () => {
    expect((await saved('private').savedRoster('roster-1', 'user-1'))?.own).toBe(true)
  })
})

describe('saved unit loadouts', () => {
  const loadout = { id: '00000000-0000-4000-8000-000000000001', name: 'Plasma Captain', catalogueId: 'sm', pick: { entryId: 'captain' } }
  const refusal = async (outcome: string) => {
    const service = new RosterService({ saveUnitLoadout: vi.fn().mockResolvedValue(outcome) } as unknown as RepositoryPort, () => 0)
    const error = await service.saveUnitLoadout('user-1', loadout).catch((caught: unknown) => caught)
    return error instanceof Response && error.status
  }

  it('saves under the signed-in player only', async () => {
    const saveUnitLoadout = vi.fn().mockResolvedValue('saved')
    await new RosterService({ saveUnitLoadout } as unknown as RepositoryPort, () => 5).saveUnitLoadout('user-1', loadout)
    expect(saveUnitLoadout).toHaveBeenCalledWith(
      loadout.id,
      'user-1',
      { name: 'Plasma Captain', catalogueId: 'sm', pick: { entryId: 'captain' } },
      5,
    )
  })

  it('refuses a save once the library is full', async () => {
    expect(await refusal('full')).toBe(409)
  })

  it('refuses a save over another player’s loadout', async () => {
    expect(await refusal('refused')).toBe(403)
  })

  it('renames under the signed-in player only', async () => {
    const renameUnitLoadout = vi.fn().mockResolvedValue(true)
    await new RosterService({ renameUnitLoadout } as unknown as RepositoryPort, () => 0).renameUnitLoadout(
      'user-1',
      loadout.id,
      'Melta Captain',
    )
    expect(renameUnitLoadout).toHaveBeenCalledWith(loadout.id, 'user-1', 'Melta Captain')
  })

  it('refuses a rename of a loadout the player does not keep', async () => {
    const service = new RosterService({ renameUnitLoadout: vi.fn().mockResolvedValue(false) } as unknown as RepositoryPort, () => 0)
    const error = await service.renameUnitLoadout('user-1', loadout.id, 'Melta Captain').catch((caught: unknown) => caught)
    expect(error instanceof Response && error.status).toBe(404)
  })
})

it('refuses to save a unit loadout on an archived rules version', async () => {
  const saveUnitLoadout = vi.fn()
  const service = new RosterService(
    { saveUnitLoadout } as unknown as RepositoryPort,
    () => 0,
    async () => true,
  )
  const loadout = { id: 'loadout-1', name: 'Spear', catalogueId: 'retired~faction', pick: { entryId: 'captain' } }
  await expect(service.saveUnitLoadout('user-1', loadout)).rejects.toMatchObject({ status: 409 })
})

describe('deployment plans', () => {
  const picks = JSON.stringify([{ entryId: 'intercessors' }, { entryId: 'captain' }])
  const plan = {
    id: '00000000-0000-4000-8000-000000000002',
    rosterId: 'roster-1',
    rosterUnits: 'units-1',
    layoutId: 'layout-1',
    layoutFingerprint: 'board-1',
    side: 'attacker',
    name: 'Refused flank',
    placements: { units: [{ pick: 1, models: [{ x: 10, y: 4, base: 'r40' }] }] },
  }
  // `hidden` names rosters that are private to another player; every other roster is unlisted. `served` is the
  // fingerprint of the battlefield each layout key serves now.
  const store = (
    visibility: 'private' | 'unlisted',
    counts: { rosterId: string; plans: number }[] = [],
    hidden: string[] = [],
    served: (layoutKey: string) => string | null = () => 'board-1',
  ) => {
    const saveDeploymentPlan = vi.fn().mockResolvedValue('saved')
    const { rosterUnits: _units, ...stored } = plan
    const deploymentPlan = vi.fn().mockResolvedValue({ ...stored, savedAt: 5, unitsChanged: false })
    const { placements: _placements, rosterId: _rosterId, layoutId: _layoutId, ...summary } = stored
    const deploymentPlansByRoster = vi.fn().mockResolvedValue([{ ...summary, savedAt: 5, unitsChanged: false }])
    const roster = vi.fn(async (id: string) => ({
      ...row,
      id,
      picks,
      // The owner's read parses `prep`, which the shared row fills with text that isn't JSON.
      prep: null,
      visibility: hidden.includes(id) ? 'private' : visibility,
    }))
    const repository = {
      roster,
      usableRoster: vi.fn().mockResolvedValue(null),
      saveDeploymentPlan,
      deploymentPlan,
      deploymentPlansByRoster,
      lastDeploymentPlanLayout: vi.fn().mockResolvedValue('layout-1'),
      deploymentPlanUnits: vi.fn().mockResolvedValue('units-1'),
      deploymentPlanRosterCounts: vi.fn().mockResolvedValue(counts),
    }
    const service = new RosterService(
      repository as unknown as RepositoryPort,
      () => 0,
      async () => false,
      async (layoutKey) => served(layoutKey),
    )
    return { service, saveDeploymentPlan, roster, repository }
  }
  const status = (work: Promise<unknown>) =>
    work.then(
      () => null,
      (caught: unknown) => (caught instanceof Response ? caught.status : caught),
    )

  it('saves a plan of a roster the player can open under the signed-in player', async () => {
    const { service, saveDeploymentPlan } = store('unlisted')
    await service.saveDeploymentPlan('user-2', plan)
    expect(saveDeploymentPlan).toHaveBeenCalledWith('user-2', plan, [])
  })

  it('refuses a plan of a roster the player can’t open, and stores nothing', async () => {
    const { service, saveDeploymentPlan } = store('private')
    expect(await status(service.saveDeploymentPlan('user-2', plan))).toBe(404)
    expect(saveDeploymentPlan).not.toHaveBeenCalled()
  })

  it('refuses a plan that places a unit the roster doesn’t hold', async () => {
    const units = [{ pick: 2, models: [{ x: 10, y: 4, base: 'r32' }] }]
    expect(await status(store('private').service.saveDeploymentPlan('user-1', { ...plan, placements: { units } }))).toBe(400)
  })

  it('tells the player why a checked save was refused', async () => {
    const refusal = async (outcome: 'full' | 'changed' | 'refused') => {
      const { service, saveDeploymentPlan } = store('unlisted')
      saveDeploymentPlan.mockResolvedValue(outcome)
      return service.saveDeploymentPlan('user-2', plan).then(
        () => null,
        async (caught: Response) => [caught.status, await caught.text()],
      )
    }
    expect(await refusal('full')).toEqual([409, 'You can keep up to 200 deployment plans. Delete one first.'])
    expect(await refusal('changed')).toEqual([409, 'This roster changed since the planner opened. Reload it to save this plan.'])
    expect(await refusal('refused')).toEqual([404, 'That plan is no longer available.'])
  })

  it('refuses a plan placed on a battlefield other than the one its layout serves now, and stores nothing', async () => {
    const refusal = async (saved: typeof plan | Omit<typeof plan, 'layoutFingerprint'>, served: string | null) => {
      const { service, saveDeploymentPlan } = store('unlisted', [], [], () => served)
      const outcome = await service.saveDeploymentPlan('user-2', saved).then(
        () => null,
        async (caught: Response) => [caught.status, await caught.text()],
      )
      return { outcome, stored: saveDeploymentPlan.mock.calls.length }
    }
    const { layoutFingerprint: _fingerprint, ...fromOlderTab } = plan
    const refused = { outcome: [409, 'This layout changed since the planner opened. Reload the page to save a plan on it.'], stored: 0 }
    // A board drawn before the layout was revised, or from an older download.
    expect(await refusal(plan, 'board-2')).toEqual(refused)
    // A tab from before boards were fingerprinted.
    expect(await refusal(fromOlderTab, 'board-1')).toEqual(refused)
    // A layout the server no longer serves for this pairing.
    expect(await refusal(plan, null)).toEqual(refused)
    expect(await refusal(plan, 'board-1')).toEqual({ outcome: null, stored: 1 })
  })

  it('reads a plan’s layout as changed once its layout serves another battlefield', async () => {
    const read = async (served: string | null) => {
      const { service } = store('unlisted', [], [], () => served)
      const [listed] = await service.deploymentPlans('user-2', 'roster-1', 'layout-1')
      const opened = await service.deploymentPlan('user-2', plan.id)
      return [listed?.layoutChanged, opened.layoutChanged, opened.layoutFingerprint]
    }
    expect(await read('board-1')).toEqual([false, false, 'board-1'])
    expect(await read('board-2')).toEqual([true, true, 'board-1'])
    expect(await read(null)).toEqual([null, null, 'board-1'])
  })

  it('reads a plan saved before boards were fingerprinted against the battlefield its layout served then', async () => {
    // Disruption / Disruption Layout A as the September 2026 Chapter Approved layouts drew it.
    const september = '-WERTbO9kqbDjpESKOIf1Rkz7c97dbDT_1KBf1rj4UM'
    const layoutKey = (layoutId: string) => `chapter-approved-2026-2027/disruption/disruption/${encodeURIComponent(layoutId)}`
    const read = async (layoutId: string, served: string | null) => {
      const { service, repository } = store('unlisted', [], [], () => served)
      const legacy = { ...plan, layoutId: layoutKey(layoutId), layoutFingerprint: null, savedAt: 5, unitsChanged: false }
      repository.deploymentPlan.mockResolvedValue(legacy)
      repository.deploymentPlansByRoster.mockResolvedValue([legacy])
      const [listed] = await service.deploymentPlans('user-2', 'roster-1', layoutKey(layoutId))
      const opened = await service.deploymentPlan('user-2', plan.id)
      return [listed?.layoutChanged, opened.layoutChanged, opened.layoutFingerprint]
    }
    const disruptionA = 'chapter-approved-2026-2027.disruption-disruption-layout-a'
    expect(await read(disruptionA, september)).toEqual([false, false, september])
    expect(await read(disruptionA, 'revised')).toEqual([true, true, september])
    // A layout the September catalogue didn't serve can't be told.
    expect(await read('chapter-approved-2026-2027.disruption-disruption-layout-d', 'revised')).toEqual([null, null, null])
  })

  it('leaves plans on rosters the player can no longer open out of the plan limit', async () => {
    const atLimit = [
      { rosterId: 'roster-1', plans: 150 },
      { rosterId: 'gone-private', plans: 50 },
    ]
    const full = store('unlisted', atLimit, ['gone-private'])
    await full.service.saveDeploymentPlan('user-2', plan)
    expect(full.saveDeploymentPlan).toHaveBeenCalledWith('user-2', plan, ['gone-private'])
    // Under the limit, no roster's access is read to count it.
    const under = store('unlisted', [{ rosterId: 'gone-private', plans: 199 }], ['gone-private'])
    await under.service.saveDeploymentPlan('user-2', plan)
    expect(under.saveDeploymentPlan).toHaveBeenCalledWith('user-2', plan, [])
    expect(under.roster).toHaveBeenCalledTimes(1)
  })

  it('reads a roster’s units for the planner only while the player can open the roster', async () => {
    expect(await store('unlisted').service.deploymentPlanUnits('user-2', 'roster-1')).toBe('units-1')
    expect(await store('private').service.deploymentPlanUnits('user-2', 'roster-1')).toBeNull()
  })

  it('reads no units for a roster its owner makes private while they are read', async () => {
    const hidden: string[] = []
    const { service, repository } = store('unlisted', [], hidden)
    repository.deploymentPlanUnits.mockImplementation(async () => {
      hidden.push('roster-1')
      return 'units-2'
    })
    expect(await service.deploymentPlanUnits('user-2', 'roster-1')).toBeNull()
  })

  it('opens a plan only while its player can still open its roster', async () => {
    expect(await status(store('unlisted').service.deploymentPlan('user-2', plan.id))).toBeNull()
    expect(await status(store('private').service.deploymentPlan('user-2', plan.id))).toBe(404)
  })

  it('reopens on a roster’s last planned layout only while its player can still open the roster', async () => {
    expect(await store('unlisted').service.lastPlannedLayout('user-2', 'roster-1')).toBe('layout-1')
    expect(await store('private').service.lastPlannedLayout('user-2', 'roster-1')).toBeNull()
  })
})
