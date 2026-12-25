import type { QueryClient } from '@tanstack/react-query'
import { notFound, redirect } from '@tanstack/react-router'
import { answersToDetachmentSlug } from '../../../../core/detachmentName'
import { factionReferenceHref } from '../../../../core/factionReferenceRoute'
import {
  datasheetPreview,
  detachmentPreview,
  factionDatasheetsPreview,
  factionPreview,
  pageHead,
  previewImage,
  referencePageHead,
} from '../../../linkPreview'
import {
  datasheetHomeQuery,
  datasheetSlugQuery,
  detachmentDetailQuery,
  favouriteDetachmentsQuery,
  favouriteFactionsQuery,
  loadReferenceFaction,
  referenceChangesQuery,
  factionDatasheetsQuery,
} from '../../../queries'
import { isOffline } from '../../../offline/reads'
import { sendAbilityText } from '../sentRuleText'

export async function loadFactionPage(queryClient: QueryClient, catalogueId: string) {
  const [faction] = await Promise.all([
    loadReferenceFaction(queryClient, catalogueId),
    queryClient.query({ ...favouriteFactionsQuery(), staleTime: 'static' }),
    queryClient.query({ ...favouriteDetachmentsQuery(), staleTime: 'static' }),
  ])
  if (!faction) throw notFound()
  await sendAbilityText(
    queryClient,
    faction.id,
    faction.armyRules.map((rule) => rule.vsDataId),
  )
  return { faction }
}

export function factionPageHead(loaderData: Awaited<ReturnType<typeof loadFactionPage>> | undefined, origin: string) {
  if (!loaderData) return {}
  const { faction } = loaderData
  return referencePageHead(origin, factionPreview(faction.displayName), { path: factionReferenceHref(faction) })
}

export async function loadFactionDatasheets(queryClient: QueryClient, catalogueId: string) {
  const faction = await loadReferenceFaction(queryClient, catalogueId)
  if (!faction) throw notFound()
  await queryClient.query({ ...factionDatasheetsQuery(faction.id, ''), staleTime: 'static' })
  return { faction }
}

export function factionDatasheetsHead(loaderData: Awaited<ReturnType<typeof loadFactionDatasheets>> | undefined, origin: string) {
  if (!loaderData) return {}
  const { faction } = loaderData
  return referencePageHead(origin, factionDatasheetsPreview(faction.displayName), {
    path: factionReferenceHref(faction, '/datasheets'),
    breadcrumbs: [
      { name: 'Factions', path: '/factions' },
      { name: faction.displayName, path: factionReferenceHref(faction) },
      { name: 'Datasheets', path: factionReferenceHref(faction, '/datasheets') },
    ],
  })
}

export async function loadFactionDatasheet(queryClient: QueryClient, catalogueId: string, entryId: string) {
  const faction = await loadReferenceFaction(queryClient, catalogueId)
  if (!faction) throw notFound()
  const sheet = await queryClient.query({ ...datasheetSlugQuery(faction.id, entryId), staleTime: 'static' })
  if (!sheet) {
    // A chapter or an army with allies fields units whose page another faction holds, so its address for one opens that page.
    // A failed lookup stays an error: as a 404 it could be cached past a catalogue refresh that answers it.
    // Offline the lookup is skipped, not answered, so reconnecting still asks the server.
    if (isOffline()) throw notFound()
    const home = await queryClient.query({ ...datasheetHomeQuery(faction.id, entryId), staleTime: 'static' })
    if (home && home !== factionReferenceHref(faction, `/datasheets/${entryId}`))
      throw redirect({ href: home, statusCode: 307, headers: { 'Cache-Control': 'no-store' } })
    throw notFound()
  }
  // A slug gains and loses its id suffix between catalogue updates, so a cached permanent redirect from one form could bounce back from the other.
  if (sheet.slug !== entryId)
    throw redirect({
      href: factionReferenceHref(faction, `/datasheets/${sheet.slug}`),
      ...(entryId === sheet.id
        ? { statusCode: 301, headers: { 'Cache-Control': 'public, max-age=3600' } }
        : { statusCode: 307, headers: { 'Cache-Control': 'no-store' } }),
    })
  await queryClient.query({
    ...referenceChangesQuery({ kind: 'datasheet', faction: faction.slug, slug: sheet.slug }),
    staleTime: 'static',
  })
  return { faction, sheet }
}

export function factionDatasheetHead(loaderData: Awaited<ReturnType<typeof loadFactionDatasheet>> | undefined, origin: string) {
  if (!loaderData) return {}
  const { faction, sheet } = loaderData
  // A unit printed under several entry IDs keeps a page at each, all filed under the one its lists show it by.
  const path = factionReferenceHref(faction, `/datasheets/${sheet.listedSlug ?? sheet.slug}`)
  const { title, description } = datasheetPreview(sheet, faction.displayName)
  return pageHead(origin, {
    title,
    description,
    path,
    article: true,
    image: previewImage(`/datasheets/${faction.slug}/${sheet.slug}`, title),
    markdown: `/api/reference/v2/datasheets/${faction.id}/${sheet.slug}`,
    breadcrumbs: [
      { name: 'Factions', path: '/factions' },
      { name: faction.displayName, path: factionReferenceHref(faction) },
      { name: sheet.name, path },
    ],
  })
}

export async function loadFactionDetachment(queryClient: QueryClient, catalogueId: string, detachmentId: string) {
  const [faction] = await Promise.all([
    loadReferenceFaction(queryClient, catalogueId),
    queryClient.query({ ...favouriteDetachmentsQuery(), staleTime: 'static' }),
  ])
  if (!faction) throw notFound()
  // An address under an alias of its name, as one saved before VS Data respelled it, opens the page of its own slug.
  const listed =
    faction.detachments.find((detachment) => detachment.slug === detachmentId) ??
    faction.detachments.find((detachment) => answersToDetachmentSlug(detachment.slug, detachmentId))
  const route = listed && (listed.referenceRoute ?? { catalogueId: faction.slug, slug: listed.slug })
  if (route && (route.catalogueId !== faction.slug || route.slug !== detachmentId))
    throw redirect({
      to: '/factions/$catalogueId/detachments/$detachmentId',
      params: { catalogueId: route.catalogueId, detachmentId: route.slug },
      replace: true,
    })
  const detachment = await queryClient.query({ ...detachmentDetailQuery(faction.id, detachmentId), staleTime: 'static' })
  if (!detachment) throw notFound()
  const cards = [...detachment.rules, ...detachment.enhancements, ...detachment.upgrades]
  await sendAbilityText(queryClient, faction.id, [...cards.map((card) => card.vsDataId), ...detachment.stratagems.map(({ id }) => id)])
  return { detachment, faction }
}

export function factionDetachmentHead(
  loaderData: Awaited<ReturnType<typeof loadFactionDetachment>> | undefined,
  origin: string,
  detachmentId: string,
) {
  if (!loaderData) return {}
  const { detachment, faction } = loaderData
  const path = factionReferenceHref(faction, `/detachments/${detachmentId}`)
  const { title, description } = detachmentPreview(detachment.name, faction.displayName)
  return pageHead(origin, {
    title,
    description,
    path,
    article: true,
    image: previewImage(`/detachments/${faction.slug}/${detachmentId}`, title),
    markdown: `/api/reference/v2/detachments/${faction.id}/${detachmentId}`,
    breadcrumbs: [
      { name: 'Factions', path: '/factions' },
      { name: faction.displayName, path: factionReferenceHref(faction) },
      { name: detachment.name, path },
    ],
  })
}
