import type { snapshotCombatSource } from './snapshotCombatSource'

/** What the agent tools read in an integration test in place of the running app: an installed snapshot and any saved rosters. */
export const served = {
  source: null as ReturnType<typeof snapshotCombatSource> | null,
  rosters: new Map<string, object>(),
}

export const servedApp = () => ({
  catalogueFor: (id: string) => served.source!.catalogues.catalogueFor(id),
  rulesFor: (id: string) => served.source!.catalogues.rulesFor(id),
  combatUnitsFor: () => served.source!.catalogues.combatUnitsFor(),
  service: {
    rosterService: {
      rosterAccess: async (id: string) => (served.rosters.has(id) ? { roster: served.rosters.get(id), editable: false } : null),
    },
  },
})

export const servedReferences = {
  activeReferenceCorpus: async () => served.source!.corpus,
  currentFactionIds: () => served.source!.catalogues.currentFactionIds(),
}

export const servedUnits = {
  servedVsDataUnits: (id: string) => served.source!.catalogues.vsDataUnits(id),
}
