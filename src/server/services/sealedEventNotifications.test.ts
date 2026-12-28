import { describe, expect, it, vi } from 'vitest'
import type { LoadedRules } from '../../shared/rules'
import type { RepositoryPort } from '../productRepository'
import { SealedEventService } from './sealedEventService'

function service(repository: Partial<RepositoryPort>) {
  const notify = vi.fn()
  return { sealedEvent: new SealedEventService(repository as RepositoryPort, () => 1, { notify }), notify }
}

describe('sealedEvent notifications', () => {
  describe('table battlefields', () => {
    const roster = (disposition: string, dispositions: string[] = [disposition]) =>
      JSON.stringify({
        name: 'Army',
        text: '',
        built: { catalogueId: 'c', revision: 'r', limit: 1000, detachment: 'd', disposition, dispositions, units: [] },
      })
    const players = [
      { userId: 'solo', teamId: null, teamDisposition: null, snapshot: roster('purge') },
      { userId: 'ally', teamId: 'pair', teamDisposition: 'recon', snapshot: roster('take', ['take', 'recon']) },
      { userId: 'partner', teamId: 'pair', teamDisposition: 'recon', snapshot: roster('recon') },
    ]
    const rules = {
      terrainLayouts: [
        { id: 'pair-pick', matchupId: 'purge-vs-recon', deploymentId: 'dawn', geometry: {} },
        { id: 'ally-list', matchupId: 'purge-vs-take', deploymentId: 'dawn', geometry: {} },
      ],
      missions: new Map(),
    } as unknown as LoadedRules
    const table = (overrides = {}) => ({
      sealedEventTable: vi.fn().mockResolvedValue({ format: '2v1', rosterLimit: 2000, revealed: true, players, ...overrides }),
      setSealedEventBattlefield: vi.fn().mockResolvedValue('set'),
    })

    it('reads a pair’s layouts from the card it sealed', async () => {
      const { sealedEvent } = service(table())
      const { options } = await sealedEvent.tableBattlefields('t', 'e', null, null, rules)
      expect(options).toEqual([{ patternId: 'dawn', terrainLayoutId: 'pair-pick' }])
    })

    it('offers nothing while a team event has more than two sides', async () => {
      const { sealedEvent } = service(table({ players: [...players, { ...players[0]!, userId: 'other' }] }))
      expect((await sealedEvent.tableBattlefields('t', 'e', null, null, rules)).options).toEqual([])
    })

    it('tells every player at the table, not the organizer', async () => {
      const { sealedEvent, notify } = service(table())
      await sealedEvent.setTableBattlefield('t', 'e', 'solo', 0, 0, null, 'roll', rules)
      expect(notify).toHaveBeenCalledExactlyOnceWith([
        {
          kind: 'sealed-event-battlefield-set',
          actorId: 'solo',
          recipientIds: ['solo', 'ally', 'partner'],
          sealedEventToken: 't',
          eventToken: 'e',
        },
      ])
    })

    it('tells the players when the battlefield is cleared', async () => {
      const { sealedEvent, notify } = service(table())
      await sealedEvent.setTableBattlefield('t', 'e', 'organizer', 0, 0, null, null, rules)
      expect(notify.mock.calls[0]![0][0].kind).toBe('sealed-event-battlefield-cleared')
    })
  })
})
