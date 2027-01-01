import type { Stratagem } from '../core/battleStratagems'

import type { DetachmentReference, DetachmentRulesDetail } from '../contracts/factions'
export type { DetachmentReference, DetachmentRulesDetail } from '../contracts/factions'

export type LoadedFactions = {
  factionNames: Map<string, string>
  factionIcons: Map<string, string>
  factionKeys: Map<string, string>
  factionKeysByRecord?: Map<string, string>
  detachmentReferences: Map<string, Map<string, DetachmentReference>>
  detachmentDetails: Map<string, Map<string, DetachmentRulesDetail>>
  byDetachment: Map<string, Map<string, Stratagem[]>>
}
