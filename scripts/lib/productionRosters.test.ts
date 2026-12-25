import { describe, expect, it } from 'vitest'
import { bookOf } from '../../src/server/catalogue.fixtures'
import type { LoadedRules } from '../../src/shared/rules'
import {
  compareRosterAudits,
  normaliseProductionRosters,
  productionRosterSnapshotSchema,
  rosterAuditBaselineSchema,
  type ProductionRosterSnapshot,
} from './productionRosters'

const roster: ProductionRosterSnapshot['rosters'][number] = {
  id: 'roster',
  catalogueId: 'faction',
  detachmentIds: ['detachment'],
  disposition: null,
  limit: 2000,
  pointsBudget: null,
  picks: [
    {
      entryId: 'retired-unit',
      models: 10,
      choices: { weapons: 'retired-option' },
      spreads: { weapons: { 'retired-option': 2 } },
      toggles: { warlord: 1 },
      attachedTo: 1,
    },
    { entryId: 'host' },
  ],
  waivedRules: [],
  optionalRules: [],
  borrowedDetachmentId: null,
  baseRosterId: null,
  source: 'editable',
  createdAt: 1,
  updatedAt: 2,
}
const snapshot: ProductionRosterSnapshot = {
  version: 1,
  fetchedAt: 3,
  source: { url: 'https://praetorium.gg', database: 'praetorium' },
  rosters: [roster],
}
const auditIdentity: Parameters<typeof compareRosterAudits>[0][number] = {
  id: 'roster',
  available: true,
  unavailable: [],
  unavailableDetachments: [],
  modelCountChanges: [],
  points: 1000,
  limit: 1000,
  errors: [],
  detachmentError: null,
}

const lostChoice = [{ pickIndex: 0, entryId: 'unit', kind: 'choice' as const, key: 'weapon', optionId: 'old' }]

it.each<[string, Partial<typeof auditIdentity>]>([
  ['a roster that crosses its point limit without losing any selections', { points: 1005 }],
  ['a new unit legality error', { errors: [{ entryId: 'unit', entryName: 'Unit', message: 'too many weapons' }] }],
  ['a new detachment legality error', { detachmentError: 'Too many DP' }],
  ['a newly lost choice even when the roster still prices', { unavailable: lostChoice }],
  ['a newly unavailable catalogue for a roster with no picks', { available: false }],
  ['a removed detachment independently of unit selections', { unavailableDetachments: ['old'] }],
  ['a saved model count that the new data silently clamps', { modelCountChanges: [{ pickIndex: 0, saved: 10, current: 5 }] }],
])('blocks %s', (_, change) => {
  expect(compareRosterAudits([{ ...auditIdentity, ...change }], [auditIdentity])[0]?.regressed).toBe(true)
})

it('reports a points change even while the roster remains within its limit', () => {
  expect(compareRosterAudits([{ ...auditIdentity, points: 995 }], [auditIdentity])[0]?.pointsChange).toEqual({ before: 1000, after: 995 })
})

it('refuses an identity-only baseline that cannot verify old points and legality', () => {
  const { points: _, ...incomplete } = auditIdentity
  expect(rosterAuditBaselineSchema.safeParse({ fetchedAt: 1, source: snapshot.source, results: [incomplete] }).success).toBe(false)
})

it.each([
  ['a legality problem', { points: 1005, detachmentError: 'Too many DP' }],
  ['unresolved selections', { unavailable: lostChoice }],
])('does not block on %s already in the baseline', (_, problem) => {
  const result = { ...auditIdentity, ...problem }
  expect(compareRosterAudits([result], [result])[0]?.regressed).toBe(false)
})

it('refuses a baseline from a different roster population', () => {
  expect(() => compareRosterAudits([auditIdentity], [{ ...auditIdentity, id: 'another' }])).toThrow('Baseline roster IDs differ')
})

it('rejects duplicate snapshot identities', () => {
  expect(productionRosterSnapshotSchema.safeParse({ ...snapshot, rosters: [roster, roster] }).success).toBe(false)
})

describe('normalising saved loadouts', () => {
  const model = (id: string, max: number) => ({
    id,
    name: id,
    type: 'model' as const,
    constraints: [{ id: `${id}-max`, type: 'max' as const, value: max, field: 'selections', scope: 'parent' }],
  })
  const loaded = bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          {
            ...model('sergeant', 1),
            constraints: [
              { id: 'sergeant-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              ...model('sergeant', 1).constraints,
            ],
          },
        ],
        selectionEntryGroups: [
          {
            id: 'troopers',
            name: 'Troopers',
            defaultSelectionEntryId: 'rifle',
            constraints: [
              { id: 'troopers-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
              { id: 'troopers-max', type: 'max', value: 4, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [model('rifle', 4), model('gunner', 1)],
          },
        ],
      },
    ],
  })
  const rules = {
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  const normalised = (spreads: Record<string, Record<string, number>>, choices?: Record<string, string>) =>
    normaliseProductionRosters(
      {
        ...snapshot,
        rosters: [{ ...roster, catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'squad', models: 5, spreads, choices }] }],
      },
      () => loaded,
      () => rules,
    )[0]!

  it('leaves a squad whose saved counts are what it is built with', () => {
    expect(normalised({ troopers: { rifle: 3, gunner: 1 } }).status).toBe('unchanged')
  })
})
