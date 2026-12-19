import { cachedIn, remember } from '../core/collections'
import { nameOf } from '../core/catalogue'
import { nonMatchedPlayKind, unitNameKey } from '../core/name'
import { sameText } from '../core/text'
import type { DatasheetRelationship } from '../core/datasheet'
import { datasheetsOf, isReferenceDatasheet, referenceDatasheetRoute, type LoadedCatalogue } from './catalogueIndex'
import { isOfferedDatasheetIn, nonMatchedPlayKindIn } from './catalogueUnit'
import { datasheetAttachmentOf } from './vsDatasheetReference'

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
  const relatedName = entry ? nameOf(entry, loaded.index.definitions) : name
  const namedKind = nonMatchedPlayKind(relatedName)
  const nonMatchedPlay = resolved ? nonMatchedPlayKindIn(loaded, catalogueId, resolved) : namedKind
  return {
    ...(kind ? { kind } : {}),
    ...(nonMatchedPlay !== namedKind ? { nonMatchedPlay } : {}),
    name: relatedName,
    entryId: resolved,
    route: referenceDatasheetRoute(loaded, name, resolved ? { catalogueId, entryId: resolved } : undefined),
  }
}

export function relationshipsFor(loaded: LoadedCatalogue, catalogueId: string, entryId: string, name: string) {
  const found = relationshipIndex(loaded, catalogueId).get(unitNameKey(name))
  return {
    leaders: found?.leaders.filter((leader) => leader.entryId !== entryId) ?? [],
    supporters: found?.supporters.filter((supporter) => supporter.entryId !== entryId) ?? [],
  }
}

/** Each of a book's hosts' leaders and supporters, by unit name key, built once per book. */
export const relationshipIndex = (loaded: LoadedCatalogue, catalogueId: string) =>
  cachedIn(relationshipCache, loaded, catalogueId, () => relationshipsByHost(loaded, catalogueId))

function relationshipsByHost(loaded: LoadedCatalogue, catalogueId: string) {
  const byHost = new Map<string, Relationships>()
  const ownOf = (member: RelatedDatasheet) => isReferenceDatasheet(loaded, catalogueId, member.entryId)
  const unitOf = (member: RelatedDatasheet) => loaded.vs?.saved.unit(catalogueId, member.entryId)
  for (const candidateId of datasheetsOf(loaded.index, catalogueId)) {
    const candidate = loaded.index.definitions.get(candidateId)
    if (!candidate || !isOfferedDatasheetIn(loaded, catalogueId, candidateId, candidate, true)) continue
    const attachment = datasheetAttachmentOf(loaded, catalogueId, candidateId, candidate)
    if (!attachment?.roles.length) continue
    const related = { entryId: candidateId, name: nameOf(candidate, loaded.index.definitions) }
    const own = isReferenceDatasheet(loaded, catalogueId, candidateId)
    for (const { kind, targets } of attachment.roles)
      for (const target of targets) {
        const { leaders, supporters } = remember(byHost, unitNameKey(target), () => ({ leaders: [], supporters: [] }))
        addRelated(kind === 'leader' ? leaders : supporters, related, own, ownOf, unitOf)
      }
  }
  return byHost
}

/**
 * A unit joining a host, once per name and VS Data unit: a datasheet another book shares, as a library's Ministorum
 * Priest, gives way to the book's own datasheet of that unit, which the page links, and is left out beside it. Two of one
 * name that are different VS Data units are two units, and both join.
 */
function addRelated(
  members: RelatedDatasheet[],
  related: RelatedDatasheet,
  own: boolean,
  ownOf: (member: RelatedDatasheet) => boolean,
  unitOf: (member: RelatedDatasheet) => string | undefined,
) {
  const unit = unitOf(related)
  const same = members.findIndex((member) => {
    if (!sameText(member.name, related.name) || ownOf(member) === own) return false
    // Where either has no VS Data unit, the name alone says they are one.
    const other = unitOf(member)
    return !unit || !other || unit === other
  })
  if (same < 0) members.push(related)
  else if (own) members[same] = related
}
