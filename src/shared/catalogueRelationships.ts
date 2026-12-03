import { cachedIn, remember } from '../core/collections'
import { attachmentRoles, referenceAttachmentOf } from '../core/attach'
import { nameOf } from '../core/catalogue'
import { normalizedName } from '../core/name'
import { sameText } from '../core/text'
import type { DatasheetRelationship } from '../core/datasheet'
import { datasheetsOf, referenceDatasheetRoute, type LoadedCatalogue } from './catalogueIndex'
import { isOfferedDatasheetIn } from './catalogueUnit'
import { vsDatasheetAttachmentOf } from './vsDatasheetReference'

type RelatedDatasheet = { entryId: string; name: string }
type Relationships = { leaders: RelatedDatasheet[]; supporters: RelatedDatasheet[] }

const relationshipCache = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, Relationships>>>()

export function relationshipFor(
  loaded: LoadedCatalogue,
  catalogueId: string,
  name: string,
  kind?: DatasheetRelationship['kind'],
  knownEntryId?: string,
): DatasheetRelationship {
  const matches = knownEntryId
    ? [knownEntryId]
    : [...datasheetsOf(loaded.index, catalogueId)].filter((entryId) => {
        const entry = loaded.index.definitions.get(entryId)
        return (
          entry &&
          isOfferedDatasheetIn(loaded, catalogueId, entryId, entry, true) &&
          sameText(nameOf(entry, loaded.index.definitions), name)
        )
      })
  const resolved = matches.length === 1 ? matches[0]! : null
  const entry = resolved ? loaded.index.definitions.get(resolved) : undefined
  return {
    ...(kind ? { kind } : {}),
    name: entry ? nameOf(entry, loaded.index.definitions) : name,
    entryId: resolved,
    route: referenceDatasheetRoute(loaded, name, resolved ? { catalogueId, entryId: resolved } : undefined),
  }
}

export function relationshipsFor(loaded: LoadedCatalogue, catalogueId: string, entryId: string, name: string) {
  const indexed = cachedIn(relationshipCache, loaded, catalogueId, () => relationshipsByHost(loaded, catalogueId))
  const found = indexed.get(normalizedName(name))
  return {
    leaders: found?.leaders.filter((leader) => leader.entryId !== entryId) ?? [],
    supporters: found?.supporters.filter((supporter) => supporter.entryId !== entryId) ?? [],
  }
}

function relationshipsByHost(loaded: LoadedCatalogue, catalogueId: string) {
  const byHost = new Map<string, Relationships>()
  for (const candidateId of datasheetsOf(loaded.index, catalogueId)) {
    const candidate = loaded.index.definitions.get(candidateId)
    if (!candidate || !isOfferedDatasheetIn(loaded, catalogueId, candidateId, candidate, true)) continue
    const attachment = vsDatasheetAttachmentOf(loaded, catalogueId, candidateId) ?? referenceAttachmentOf(candidate, loaded.index)
    if (!attachment?.targets.length) continue
    const related = { entryId: candidateId, name: nameOf(candidate, loaded.index.definitions) }
    const roles = attachmentRoles(attachment)
    for (const target of attachment.targets) {
      const { leaders, supporters } = remember(byHost, normalizedName(target), () => ({ leaders: [], supporters: [] }))
      for (const role of roles) (role === 'leader' ? leaders : supporters).push(related)
    }
  }
  return byHost
}
