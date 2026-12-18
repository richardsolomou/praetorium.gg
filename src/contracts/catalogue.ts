import type { StratagemWindow } from '../core/battlePhases'
import type { Attachment, AttachmentLimits } from '../core/attach'
import type { UnitGroup } from '../core/unitGroups'
import type { Datasheet, StructuredDatasheetProfile } from '../core/datasheet'
import type { DatasheetSearchFields, DatasheetSearchReason } from '../core/datasheetSearch'
import type { NonMatchedPlayKind } from '../core/name'
import type { RuleDocument } from './rules'

export type {
  AbilityKind,
  Datasheet,
  DatasheetCharacteristicKind,
  DatasheetRelationship,
  StructuredDatasheetProfile,
} from '../core/datasheet'

export type UnitSummary = {
  id: string
  slug: string
  name: string
  points: number | null
  /** The second and later copies' prices, set when the points table charges copies differently. */
  laterCopyPoints?: number[]
  group: UnitGroup
  limit: number | null
  allied: boolean
  alliedFaction: string | null
  /** Set on a Legends or Crucible datasheet, which a list offers only when asked for. */
  nonMatchedPlay?: NonMatchedPlayKind
  matchReasons?: DatasheetSearchReason[]
  fuzzy?: boolean
}

/** A row of a faction's datasheet page, which filters by keyword. */
export type FactionDatasheet = UnitSummary & { keywords: string[] }

export type PickerUnit = UnitSummary & {
  search: DatasheetSearchFields | null
  attachment?: Attachment | null
  attachmentLimits?: AttachmentLimits
  attachmentCategories?: string[]
  unattachable?: true
  /** Its VS Data unit, as its book names it, which an attach menu matches a host name against (`Attachment.hostUnits`). */
  vsUnit?: string
}

/** Listed as values, so the reference API's OpenAPI document publishes the same names a datasheet's provenance holds. */
export const CANONICAL_SOURCE_NAMES = ['definitions', 'points', 'rules', 'datacards', 'battlemaster', 'summaries'] as const
export type CanonicalSourceName = (typeof CANONICAL_SOURCE_NAMES)[number]

export const CANONICAL_RESOLUTION_STRATEGIES = [
  'single-source',
  'sources-agree',
  'merged',
  'source-priority',
  'fallback',
  'unresolved',
] as const

export type CanonicalFieldResolution = {
  sources: CanonicalSourceName[]
  strategy: (typeof CANONICAL_RESOLUTION_STRATEGIES)[number]
}

export type CanonicalDatasheet = Omit<Datasheet, 'profiles'> & {
  catalogueId: string
  faction: string
  attribution: string | null
  profiles: StructuredDatasheetProfile[]
  /**
   * Whether the datasheet prints a Transport rule, as its VS Data unit holds a Transport ability, which the reference page
   * states by its VS Data summary. `transport` can't say so: it holds VS Data's capacity, where a catalogue sheet's holds
   * the printed rule.
   */
  transportRule?: boolean
  /** Where each field comes from. No upstream catalogue or datacard revision: the reference names VS Data's in `revisions`. */
  provenance: {
    rules: { revision: string; unitId: string; resolution: 'external-reference' } | null
    fields: {
      identity: CanonicalFieldResolution
      points: CanonicalFieldResolution
      keywords: CanonicalFieldResolution
      profiles: CanonicalFieldResolution
      abilities: CanonicalFieldResolution
      composition: CanonicalFieldResolution
      loadout: CanonicalFieldResolution
      wargear: CanonicalFieldResolution
      baseSize: CanonicalFieldResolution
      transport: CanonicalFieldResolution
      costs: CanonicalFieldResolution
      relationships: CanonicalFieldResolution
    }
  }
}

export type CanonicalDetachment = {
  catalogueId: string
  faction: string
  factionSlug: string
  id: string
  slug: string
  name: string
  points: number | null
  dispositions: string[]
  /** A card's `vsDataId` is the VS Data ability whose summary it shows, as a published Stratagem's `id` is. */
  /** A rule only the catalogue prints carries its `bsdataId`, by which VS Data's alias names its record. */
  rules: { name: string; description: string | null; vsDataId?: string; bsdataId?: string }[]
  /**
   * `bearer` says who may take it beyond the keywords its summary's Bearer line names (`enhancementBearerOf`). Served only:
   * it is added as the reference is read, never compiled into the catalogue.
   */
  enhancements: { name: string; points: number | null; description: string | null; vsDataId?: string; bearer?: string }[]
  upgrades: { name: string; points: number | null; description: string | null; vsDataId?: string }[]
  stratagems: {
    id: string
    name: string
    /** Null for a Stratagem its build prints that VS Data does not publish yet. */
    cp: number | null
    type: string | null
    phases: string[]
    turn: string | null
    /** Each phase with its own turn, where they differ; then it decides over `phases` and `turn`. */
    windows?: StratagemWindow[]
  }[]
  keywordRules: { name: string; description: string; vsDataId?: string }[]
  attribution: string
}

export type CanonicalCatalogueIssue = {
  // Compilers before 83 also reported each datasheet's Game Datacards join; an audit still reads those artifacts.
  kind:
    | 'missing-source-record'
    | 'source-name-fallback'
    | 'source-field-conflict'
    | 'source-field-fallback'
    | 'unclassified-profile'
    | 'unclassified-characteristic'
  severity: 'notice' | 'warning'
  catalogueId: string
  entryId: string
  path: string
  message: string
}

export type CanonicalCatalogue = {
  format: 'praetorium.canonical-catalogue.v1'
  compilerVersion:
    | 1
    | 3
    | 4
    | 5
    | 6
    | 7
    | 8
    | 9
    | 10
    | 11
    | 12
    | 13
    | 14
    | 15
    | 16
    | 17
    | 18
    | 19
    | 20
    | 21
    | 22
    | 23
    | 24
    | 25
    | 26
    | 27
    | 28
    | 29
    | 30
    | 31
    | 32
    | 33
    | 34
    | 35
    | 36
    | 37
    | 38
    | 39
    | 40
    | 41
    | 42
    | 43
    | 44
    | 45
    | 46
    | 47
    | 48
    | 49
    | 50
    | 51
    | 52
    | 53
    | 54
    | 55
    | 56
    | 57
    | 58
    | 59
    | 60
    | 61
    | 62
    | 63
    | 64
    | 65
    | 66
    | 67
    | 68
    | 69
    | 70
    | 71
    | 72
    | 73
    | 74
    | 75
    | 76
    | 77
    | 78
    | 79
    | 80
    | 81
    | 82
    | 83
    | 84
    | 85
    | 86
  revisions: Record<string, string>
  datasheets: CanonicalDatasheet[]
  detachments: CanonicalDetachment[]
  ruleDocuments: (RuleDocument & { provenance: { summaries: { revision: string } } })[]
  issues: CanonicalCatalogueIssue[]
}
