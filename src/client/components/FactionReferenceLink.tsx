import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ComponentPropsWithRef } from 'react'
import { catalogueEditionId, editionFamilyId } from '../../core/catalogueEdition'
import { routeSlug } from '../../core/slug'
import { factionFor } from '../factions'
import type { factionIndex } from '../functions'
import { cachedFaction, factionIndexQuery } from '../queries'

type Props = Omit<ComponentPropsWithRef<'a'>, 'href'> & {
  hash?: string
} & (
    | { to: '/factions/$catalogueId' | '/factions/$catalogueId/datasheets'; params: { catalogueId: string } }
    | { to: '/factions/$catalogueId/datasheets/$entryId'; params: { catalogueId: string; entryId: string } }
    | { to: '/factions/$catalogueId/detachments/$detachmentId'; params: { catalogueId: string; detachmentId: string } }
  )

export function FactionReferenceLink({ to, params, ...props }: Props) {
  // A faction the page already read names its own route, so a link to it never downloads every faction's summary.
  const loaded = cachedFaction(useQueryClient(), params.catalogueId)
  const { data } = useQuery({ ...factionIndexQuery(), enabled: !loaded })
  const exact = loaded ?? factionFor(data, params.catalogueId)
  const faction = exact ?? indexFaction(data, params.catalogueId)
  const catalogueId = faction ? routeSlug(faction.displayName) : params.catalogueId
  const search = {}
  // Reference pages show the base rules only. A record of another rules version, such as a frozen battle's Detachment, opens
  // its faction's page: the base's record of that name may read differently, or not exist. A promoted preview keeps its
  // edition-qualified ID, so the ID's shape decides only for a version the index no longer lists.
  const otherVersion = exact ? !exact.isDefault : catalogueEditionId(params.catalogueId) !== null
  if (otherVersion) return <Link {...props} to="/factions/$catalogueId" params={{ catalogueId }} search={search} />
  if (to === '/factions/$catalogueId/datasheets/$entryId')
    return <Link {...props} to={to} params={{ catalogueId, entryId: params.entryId }} search={search} />
  if (to === '/factions/$catalogueId/detachments/$detachmentId')
    return <Link {...props} to={to} params={{ catalogueId, detachmentId: params.detachmentId }} search={search} />
  return <Link {...props} to={to} params={{ catalogueId }} search={search} />
}

/** A faction by ID or slug, or else its rules version's family, whose base rules share its path. */
function indexFaction(data: Awaited<ReturnType<typeof factionIndex>> | undefined, catalogueId: string) {
  return (
    factionFor(data, catalogueId) ??
    data?.factions.find((entry) => entry.isDefault && editionFamilyId(entry.id) === editionFamilyId(catalogueId)) ??
    data?.factions.find((entry) => editionFamilyId(entry.id) === editionFamilyId(catalogueId))
  )
}
