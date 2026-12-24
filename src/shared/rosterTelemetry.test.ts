import { describe, expect, it } from 'vitest'
import { gladiusList, vsOnlyCatalogue } from '../server/vsOnly.fixtures'
import type { LoadedRules } from './rules'
import { rosterTelemetryProperties } from './rosterTelemetry'

const rules = {
  factionKeys: new Map([['death-guard', 'death-guard']]),
  factionNames: new Map(),
  byDetachment: new Map([['death-guard', new Map([['plague-host', []]])]]),
} as Partial<LoadedRules> as LoadedRules

describe('roster telemetry properties', () => {
  it('names the faction and Detachment of a catalogue that holds no BSData books', () => {
    expect(rosterTelemetryProperties(gladiusList, vsOnlyCatalogue(), rules)).toMatchObject({
      faction: 'space-marines',
      detachment: 'gladius-task-force',
      detachment_count: 1,
    })
  })

  it('names the faction of a list saved on a library book once the catalogue holds no BSData books', () => {
    const aeldariLibrary = { catalogueId: 'dfcf-1214-b57-2205', detachmentIds: [], limit: 2_000 }
    expect(rosterTelemetryProperties(aeldariLibrary, vsOnlyCatalogue(), rules)).toMatchObject({ faction: 'aeldari-library' })
  })

  it('keeps the battle size when catalogue data is unavailable', () => {
    expect(rosterTelemetryProperties({ catalogueId: 'cat', detachmentIds: ['plague-host'], limit: 2_000 }, null, rules)).toEqual({
      limit: 2_000,
      has_combat_patrol: false,
    })
  })
})
