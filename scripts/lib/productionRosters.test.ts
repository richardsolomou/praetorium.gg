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
const auditIdentity = {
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

it('blocks a roster that crosses its point limit without losing any selections', () => {
  expect(compareRosterAudits([{ ...auditIdentity, points: 1005 }], [auditIdentity])[0]?.regressed).toBe(true)
})

it('reports a points change even while the roster remains within its limit', () => {
  expect(compareRosterAudits([{ ...auditIdentity, points: 995 }], [auditIdentity])[0]?.pointsChange).toEqual({ before: 1000, after: 995 })
})

it('blocks a new unit legality error', () => {
  const errors = [{ entryId: 'unit', entryName: 'Unit', message: 'too many weapons' }]
  expect(compareRosterAudits([{ ...auditIdentity, errors }], [auditIdentity])[0]?.regressed).toBe(true)
})

it('blocks a new detachment legality error', () => {
  expect(compareRosterAudits([{ ...auditIdentity, detachmentError: 'Too many DP' }], [auditIdentity])[0]?.regressed).toBe(true)
})

it('preserves an existing legality problem in the baseline without reporting a new regression', () => {
  const result = { ...auditIdentity, points: 1005, detachmentError: 'Too many DP' }
  expect(compareRosterAudits([result], [result])[0]?.regressed).toBe(false)
})

it('refuses an identity-only baseline that cannot verify old points and legality', () => {
  const { points: _, ...incomplete } = auditIdentity
  expect(rosterAuditBaselineSchema.safeParse({ fetchedAt: 1, source: snapshot.source, results: [incomplete] }).success).toBe(false)
})

it('does not block on unresolved selections that were already in the baseline', () => {
  const result = {
    ...auditIdentity,
    unavailable: [{ pickIndex: 0, entryId: 'unit', kind: 'choice' as const, key: 'weapon', optionId: 'old' }],
  }
  expect(compareRosterAudits([result], [result])[0]?.regressed).toBe(false)
})

it('blocks a newly lost choice even when the roster still prices', () => {
  const result = {
    ...auditIdentity,
    unavailable: [{ pickIndex: 0, entryId: 'unit', kind: 'choice' as const, key: 'weapon', optionId: 'old' }],
  }
  expect(compareRosterAudits([result], [auditIdentity])[0]?.regressed).toBe(true)
})

it('blocks a newly unavailable catalogue for a roster with no picks', () => {
  expect(compareRosterAudits([{ ...auditIdentity, available: false }], [auditIdentity])[0]?.regressed).toBe(true)
})

it('blocks a removed detachment independently of unit selections', () => {
  expect(compareRosterAudits([{ ...auditIdentity, unavailableDetachments: ['old'] }], [auditIdentity])[0]?.regressed).toBe(true)
})

it('blocks a saved model count that the new data silently clamps', () => {
  expect(
    compareRosterAudits([{ ...auditIdentity, modelCountChanges: [{ pickIndex: 0, saved: 10, current: 5 }] }], [auditIdentity])[0]
      ?.regressed,
  ).toBe(true)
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

  it('refuses to rewrite saved counts to the fewer the unit is built with', () => {
    expect(normalised({ troopers: { rifle: 4, gunner: 1 } }).status).toBe('skipped')
  })

  it('refuses to rewrite saved counts to the more the unit is built with', () => {
    expect(normalised({ troopers: { rifle: 2, gunner: 1 } }).status).toBe('skipped')
  })

  it('drops a choice its group’s saved counts already hold', () => {
    expect(normalised({ troopers: { rifle: 3, gunner: 1 } }, { troopers: 'rifle' }).write?.picks[0]?.choices).toEqual({})
  })

  it('leaves a squad whose saved counts are what it is built with', () => {
    expect(normalised({ troopers: { rifle: 3, gunner: 1 } }).status).toBe('unchanged')
  })

  it('names each rewritten group the way the loadout pane does', () => {
    expect(normalised({ troopers: { rifle: 4, gunner: 1 } }).units[0]?.changes[0]?.summary).toBe(
      'Troopers: rifle ×4, gunner ×1 → rifle ×3, gunner ×1',
    )
  })

  it('keeps counts remembered under a group the build does not offer', () => {
    const remembered = { 'composition/two/troopers': { rifle: 2 } }
    expect(normalised({ ...remembered, troopers: { rifle: 3, gunner: 1 } }, { troopers: 'rifle' }).write?.picks[0]?.spreads).toMatchObject(
      remembered,
    )
  })
})
