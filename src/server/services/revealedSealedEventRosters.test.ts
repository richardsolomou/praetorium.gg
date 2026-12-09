import { describe, expect, it, vi } from 'vitest'
import type { Roster } from '../../core/battle'
import type { RepositoryPort } from '../productRepository'
import { app } from '../app'
import { PraetoriumService } from '../service'

vi.mock('../app', () => ({ app: vi.fn() }))
import { SealedEventService } from './sealedEventService'

const sealed: Roster = {
  name: 'Army',
  text: 'Captain — 100',
  reminders: [
    {
      key: 'oath',
      ability: 'Oath of Moment',
      description: 'Private reminder',
      timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }],
    },
  ],
  remindersEnabled: true,
  built: {
    catalogueId: 'cat',
    revision: 'rev',
    limit: 1000,
    detachment: null,
    disposition: null,
    picks: [{ entryId: 'captain', toggles: {}, note: 'Private pick note' }],
    units: [{ key: 'u0', name: 'Captain', points: 100, models: 1, note: 'Private unit note' }],
  },
}

function rosters(revealedAt: number | null) {
  const sealedRosters = vi.fn().mockResolvedValue({ revealedAt, rosters: [{ userId: 'ada', snapshot: JSON.stringify(sealed) }] })
  return new SealedEventService({ sealedRosters } as Partial<RepositoryPort> as RepositoryPort, () => 1, {
    notify: vi.fn(),
  }).revealedSealedEventRosters('tournament')
}

describe('revealed sealed event rosters', () => {
  it('gives no list before the reveal', async () => {
    expect(await rosters(null)).toEqual([])
  })

  it('leaves out the owner’s reminders and unit notes', async () => {
    expect(JSON.stringify(await rosters(1))).not.toMatch(/Private/)
  })
})

describe('revealed sealed event rosters through the app’s service', () => {
  const revealed = (alliedBooks?: (roster: Roster) => Promise<Roster>) => {
    const sealedRosters = vi.fn().mockResolvedValue({ revealedAt: 1, rosters: [{ userId: 'ada', snapshot: JSON.stringify(sealed) }] })
    const repository = { sealedRosters } as Partial<RepositoryPort> as RepositoryPort
    const args = [repository, () => 1, () => 0, { notify: vi.fn() }, undefined, undefined, undefined, undefined, undefined] as const
    const service = alliedBooks ? new PraetoriumService(...args, alliedBooks) : new PraetoriumService(...args)
    return service.sealedEventService.revealedSealedEventRosters('tournament')
  }

  it('names each unit’s book as the app finds it for a list sealed before books were frozen', async () => {
    const withBooks = async (roster: Roster): Promise<Roster> => ({
      ...roster,
      built: { ...roster.built!, units: roster.built!.units.map((unit) => ({ ...unit, alliedFaction: 'Agents of the Imperium' })) },
    })
    const [entry] = await revealed(withBooks)
    expect(entry?.roster?.built?.units.map((unit) => unit.alliedFaction)).toEqual(['Agents of the Imperium'])
  })

  it('looks up the current books of a list sealed before they were frozen, and keeps it as sealed where its rules are gone', async () => {
    const catalogueFor = vi.fn(async () => null)
    vi.mocked(app).mockReturnValue({ catalogueFor } as never)
    const [entry] = await revealed()
    expect(catalogueFor).toHaveBeenCalledWith('cat')
    expect(entry?.roster?.built?.units.map((unit) => unit.name)).toEqual(['Captain'])
  })
})
