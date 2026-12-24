import { hashKey, QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import * as functions from '../server/functions'
import { PLAYER_SEARCH_MAX_LENGTH } from '../core/playerSearch'
import { PREVIOUS_TERRAIN_GEOMETRY_VERSION } from '../contracts/terrainReference'
import type { RosterPick } from '../core/roster'
import { gameReferencesQuery, loadoutDatasheetsQuery, newestBattleScreen, playerSearchQuery, terrainReferencesQuery } from './queries'
import { savedDownload } from './offline/savedReference.fixtures'

vi.mock('./offline/referenceStore', async () => (await import('./offline/savedReference.fixtures')).storedPartReader)

describe('battle query ordering', () => {
  it('keeps the newer cached battle when an older refetch finishes late', () => {
    const current = { kind: 'battle', view: { seq: 13, cards: ['a', 'b'] } }
    const stale = { kind: 'battle', view: { seq: 12, cards: ['a'] } }

    expect(newestBattleScreen(current, stale)).toBe(current)
  })

  it('accepts a newer battle screen', () => {
    const current = { kind: 'battle', view: { seq: 12, cards: ['a'] } }
    const next = { kind: 'battle', view: { seq: 13, cards: ['a', 'b'] } }

    expect(newestBattleScreen(current, next)).toEqual(next)
  })

  it('keeps spectator refetches monotonic too', () => {
    const current = { kind: 'spectator', view: { seq: 13, cards: ['a', 'b'] } }
    const stale = { kind: 'spectator', view: { seq: 12, cards: ['a'] } }

    expect(newestBattleScreen(current, stale)).toBe(current)
  })
})

describe('roster datasheet queries', () => {
  it('keys a persisted roster by its id and selected pick without including roster contents', () => {
    const picks = [{ entryId: 'unit' }]
    const query = loadoutDatasheetsQuery('catalogue', 'unit', ['detachment'], picks, 0, { id: 'roster' })

    expect(query.queryKey).toEqual(['saved-roster-loadout-datasheets', 'roster', 0])
  })

  describe('a unit of a draft', () => {
    const squad = (count: number) => ({ entryId: 'squad', vs: { models: { trooper: count }, options: {} } })
    const captain = { entryId: 'captain', vs: { models: { captain: 1 }, options: {} } }
    const tank = { entryId: 'tank', vs: { models: { tank: 1 }, options: {} } }
    const key = (picks: RosterPick[], pickIndex: number) =>
      hashKey(loadoutDatasheetsQuery('catalogue', picks[pickIndex]!.entryId, ['detachment'], picks, pickIndex).queryKey)

    it('keeps its answer when another unit changes, arrives or leaves', () => {
      const before = key([squad(5), tank], 1)
      expect(key([squad(10), tank], 1)).toBe(before)
      expect(key([squad(5), tank, captain], 1)).toBe(before)
      expect(key([tank], 0)).toBe(before)
    })

    it('asks again when it, a unit attached with it, or the Warlord changes', () => {
      const attached = (list: RosterPick[]) => list.map((pick, at) => (at === 1 ? { ...pick, attachedTo: 0 } : pick))
      const before = key(attached([squad(5), captain, tank]), 1)
      expect(key([squad(5), captain, tank], 1)).not.toBe(before)
      expect(key(attached([squad(10), captain, tank]), 1)).not.toBe(before)
      expect(key(attached([squad(5), captain]), 1)).not.toBe(before)
      const crowned = { ...tank, vs: { ...tank.vs, warlord: 'tank' } }
      expect(key([squad(5), crowned], 0)).not.toBe(key([squad(5), tank], 0))
    })
  })
})

describe('player search queries', () => {
  it('waits for enough of a name to be worth asking about', () => {
    expect(playerSearchQuery('a').enabled).toBe(false)
    expect(playerSearchQuery('al').enabled).toBe(true)
  })

  it('ignores the spaces around a typed name', () => {
    expect(playerSearchQuery(' a ').enabled).toBe(false)
  })

  it('does not ask about a name longer than the server accepts', () => {
    expect(playerSearchQuery('a'.repeat(PLAYER_SEARCH_MAX_LENGTH)).enabled).toBe(true)
    expect(playerSearchQuery('a'.repeat(PLAYER_SEARCH_MAX_LENGTH + 1)).enabled).toBe(false)
  })
})

describe('game reference queries', () => {
  const matchupIds = ['take-vs-purge']
  const terrain = (id: string) => ({
    layouts: [
      {
        id,
        name: 'Existing layout',
        description: null,
        matchupId: 'take-vs-purge',
        variant: 1,
        deploymentId: 'deployment',
        pieces: [],
        geometry: { board: { width: 60, height: 44 }, areas: [] },
      },
    ],
    templates: [],
  })

  it('retries reference data while startup data is unavailable', () => {
    const refetchInterval = gameReferencesQuery().refetchInterval as (query: { state: { data: unknown } }) => number | false
    expect(refetchInterval({ state: { data: null } })).toBe(1_000)
    expect(refetchInterval({ state: { data: {} } })).toBe(false)
  })

  it('fetches versioned terrain instead of reusing cached geometry without objectives or measurements', async () => {
    const client = new QueryClient()
    const legacy = { layouts: [{ geometry: { areas: [{ objectiveGroup: null }] } }], templates: [] }
    const current = { layouts: [], templates: [] }
    client.setQueryData(['terrain-references', ...matchupIds], legacy)
    const request = vi.spyOn(functions, 'terrainReferences').mockResolvedValue(current)
    try {
      expect(await client.query(terrainReferencesQuery(matchupIds))).toEqual(current)
    } finally {
      request.mockRestore()
      client.clear()
    }
  })

  it('can open previously downloaded terrain while offline', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { networkMode: 'always' } } })
    const previous = terrain('previous-layout')
    vi.stubGlobal('navigator', { onLine: false })
    vi.stubGlobal('window', {
      PraetoriumOffline: savedDownload([{ key: ['terrain-references', PREVIOUS_TERRAIN_GEOMETRY_VERSION, ...matchupIds], data: previous }]),
    })
    try {
      expect(await client.query(terrainReferencesQuery(matchupIds))).toEqual(previous)
    } finally {
      vi.unstubAllGlobals()
      client.clear()
    }
  })

  it('keeps already read terrain when the device goes offline with only a previous download', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { networkMode: 'always' } } })
    const query = terrainReferencesQuery(matchupIds)
    const current = terrain('current-layout')
    vi.stubGlobal('navigator', { onLine: false })
    vi.stubGlobal('window', {
      PraetoriumOffline: savedDownload([
        { key: ['terrain-references', PREVIOUS_TERRAIN_GEOMETRY_VERSION, ...matchupIds], data: terrain('previous-layout') },
      ]),
    })
    client.setQueryData(query.queryKey, current)
    try {
      expect(await client.query({ ...query, staleTime: 0 })).toEqual(current)
    } finally {
      vi.unstubAllGlobals()
      client.clear()
    }
  })

  it.each(['responds', 'disconnects'])('uses refreshed terrain when the older server %s after the download', async (outcome) => {
    const client = new QueryClient()
    const query = terrainReferencesQuery(matchupIds)
    const current = terrain('current-layout')
    let start!: () => void
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    let respond!: (answer: ReturnType<typeof terrain>) => void
    let disconnect!: (error: Error) => void
    const response = new Promise<ReturnType<typeof terrain>>((resolve, reject) => {
      respond = resolve
      disconnect = reject
    })
    const request = vi.spyOn(functions, 'terrainReferences').mockImplementation(() => {
      start()
      return response
    })
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('window', {})
    try {
      const read = client.query(query)
      await Promise.race([
        started,
        read.then(() => {
          throw new Error('Terrain read settled before requesting terrain')
        }),
      ])
      window.PraetoriumReferenceCache = savedDownload([{ key: query.queryKey, data: current }])
      if (outcome === 'responds') respond(terrain('previous-layout'))
      else disconnect(new Error('Connection lost'))
      expect(await read).toEqual(current)
      expect(client.getQueryData(query.queryKey)).toEqual(current)
    } finally {
      request.mockRestore()
      vi.unstubAllGlobals()
      client.clear()
    }
  })
})
