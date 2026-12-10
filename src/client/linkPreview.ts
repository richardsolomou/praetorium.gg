import type { JSX } from 'react'
import { PREVIEW_SIZE, type PreviewCard, type PreviewFaction, SITE } from '../contracts/linkPreview'
import type { Datasheet } from '../contracts/catalogue'
import type { RosterVisibility } from '../core/savedRoster'
import type { ServiceRecord } from '../core/serviceRecord'
import { playerColour, sideColour } from '../core/playerColours'
import { clipped, placingLabel } from '../core/text'
import { datasheetDescription, datasheetPoints } from './datasheetSummary'
import { recordSummary } from './features/profile/recordSummary'
import type { Rankings } from './features/profile/PlayerRankings'

/**
 * What a page says about itself to something unfurling its link.
 *
 * A crawler carries no session, so the loader it triggers reads what a signed-out
 * reader may see and these are built from that. The same builders feed the preview
 * images, which read with no session at all, so a picture and its caption agree.
 */
export type LinkPreview = { title: string; description: string; card: PreviewCard }

type Page = {
  title: string
  description: string
  /** The page's own address, for `og:url`. */
  path?: string
  /** Its preview image; absent pages keep the instance's own card. */
  image?: { path: string; alt: string }
  /** A reference page describes one thing rather than being a place on the site. */
  article?: boolean
  /** The same content as compact source-faithful Markdown, for agents. */
  markdown?: string
  /** For a page anyone holding the link may read but nobody should find by searching. */
  noindex?: boolean
  /** A reference page's place under the site, ending with the page itself. */
  breadcrumbs?: readonly { name: string; path: string }[]
}

/** Long enough for any real name, short enough that whatever was typed, a preview stays bounded. */
const TEXT_LIMIT = 80

export const clip = (text: string) => clipped(text, TEXT_LIMIT)

const sitePreviewPath = '/api/previews/site'

/** The tags every page shares, which a page's own tags replace one by one. */
export function siteMeta(origin: string) {
  return [
    { title: `${SITE.name} — ${SITE.title}` },
    { name: 'description', content: SITE.description },
    { property: 'og:title', content: SITE.name },
    { property: 'og:description', content: SITE.description },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: SITE.name },
    ...imageMeta(origin, { path: sitePreviewPath, alt: SITE.title }),
    { name: 'twitter:card', content: 'summary_large_image' },
  ]
}

export function pageMeta(origin: string, page: Page) {
  return [
    { title: `${page.title} — ${SITE.name}` },
    { name: 'description', content: page.description },
    { property: 'og:title', content: page.title },
    { property: 'og:description', content: page.description },
    ...(page.path ? [{ property: 'og:url', content: `${origin}${page.path}` }] : []),
    ...(page.article ? [{ property: 'og:type', content: 'article' }] : []),
    ...(page.image ? imageMeta(origin, page.image) : []),
    ...(page.noindex ? [{ name: 'robots', content: 'noindex' }] : []),
    ...(page.breadcrumbs ? [breadcrumbMeta(origin, page.breadcrumbs)] : []),
  ]
}

/** A page's preview image, drawn by the preview route at the same address. */
export const previewImage = (path: string, alt: string) => ({ path: `/api/previews${path}`, alt })

/**
 * A reference page's head, with the card the pages preview route draws for it. The card is the one at the
 * page's own address unless `address` names another, as for a page whose filtered views share one card.
 */
export const referencePageHead = (
  origin: string,
  preview: LinkPreview,
  page: Omit<Page, 'title' | 'description' | 'image'>,
  address = page.path,
) =>
  pageHead(origin, {
    ...page,
    title: preview.title,
    description: preview.description,
    ...(address ? { image: previewImage(`/pages${address}`, preview.title) } : {}),
  })

/** The address search engines should file a page under, absolute because some crawlers resolve nothing else. */
export const canonicalLink = (origin: string, path: string) => ({ rel: 'canonical', href: `${origin}${path}` })

/** A page's tags and, for one search engines may index, its canonical address and any Markdown alternative. */
export const pageHead = (origin: string, page: Page) => ({
  meta: pageMeta(origin, page),
  links:
    page.path && !page.noindex
      ? [
          canonicalLink(origin, page.path),
          ...(page.markdown ? [{ rel: 'alternate', type: 'text/markdown', href: `${origin}${page.markdown}?format=markdown` }] : []),
        ]
      : [],
})

const breadcrumbMeta = (origin: string, trail: readonly { name: string; path: string }[]) =>
  structuredData({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((step, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: step.name,
      item: `${origin}${step.path}`,
    })),
  })

/** What the home page tells search engines the site is: a free web application with its source open. */
export const siteStructuredData = (origin: string) =>
  structuredData({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: SITE.name, url: `${origin}/`, description: SITE.description },
      {
        '@type': 'WebApplication',
        name: SITE.name,
        url: `${origin}/`,
        description: SITE.description,
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        license: 'https://www.gnu.org/licenses/agpl-3.0.html',
      },
    ],
  })

/**
 * A JSON-LD block among a page's meta tags. The router renders and escapes `script:ld+json`
 * entries into a script tag, but its React types admit only meta elements.
 */
const structuredData = (data: Record<string, unknown>) => ({ 'script:ld+json': data }) as JSX.IntrinsicElements['meta']

function imageMeta(origin: string, image: { path: string; alt: string }) {
  return [
    { property: 'og:image', content: `${origin}${image.path}` },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: String(PREVIEW_SIZE.width) },
    { property: 'og:image:height', content: String(PREVIEW_SIZE.height) },
    { property: 'og:image:alt', content: image.alt },
  ]
}

export const siteCard: PreviewCard = { kind: 'site', title: SITE.title, description: SITE.description }

/** What a battle link says when its reader may not watch it: that it is a battle, and nothing about whose. */
export const hiddenBattle = { title: 'Battle', description: 'A Warhammer 40,000 battle on Praetorium.' }

/**
 * A saved list as its name, army and points, from the same price its page draws.
 *
 * A list its owner never named reads the label `rosterLabel` folds for it. A price is
 * absent on an instance with no army data, and the list is then only its name and size.
 */
export function rosterPreview(
  roster: { name: string; limit: number },
  faction: { displayName: string } | null,
  price: { label: string; points: number; detachments: readonly { name: string }[] } | null,
  mark: PreviewFaction | null = null,
): LinkPreview {
  const name = clip(roster.name.trim() || price?.label || 'Army list')
  const points = price ? `${price.points} / ${roster.limit} points` : `${roster.limit} points`
  const detachments = price?.detachments.map((detachment) => clip(detachment.name)).join(' & ') || null
  const factionName = faction?.displayName ?? null
  return {
    title: name,
    description: [factionName, detachments, points].filter(Boolean).join(' · '),
    card: {
      kind: 'roster',
      name,
      faction: factionName,
      detachments,
      points,
      spent: price ? { points: price.points, limit: roster.limit } : null,
      mark,
    },
  }
}

/**
 * A tournament list as its placing and event, then its army, points and record. Its detachments are the names its
 * faction gives the IDs it carries; one the faction no longer has is left out rather than shown as an ID.
 */
export function winningListPreview(
  list: {
    placing: number
    record: string
    points: number
    limit: number
    detachmentIds: readonly string[]
    event: { name: string }
  },
  faction: { displayName: string; detachments: readonly { id: string; name: string }[] } | null,
  mark: PreviewFaction | null = null,
): LinkPreview {
  const name = clip(`${placingLabel(list.placing)} · ${list.event.name}`)
  const points = `${list.points} / ${list.limit} points`
  const detachments =
    list.detachmentIds
      .flatMap((id) => faction?.detachments.find((detachment) => detachment.id === id)?.name ?? [])
      .map(clip)
      .join(' & ') || null
  const factionName = faction?.displayName ?? null
  return {
    title: name,
    description: [factionName, detachments, points, list.record].filter(Boolean).join(' · '),
    card: { kind: 'roster', name, faction: factionName, detachments, points, spent: { points: list.points, limit: list.limit }, mark },
  }
}

/** A datasheet as its name, faction and unconditional points. */
export function datasheetPreview(
  sheet: Pick<Datasheet, 'name' | 'points' | 'costs' | 'baseSize'>,
  faction: string,
  mark: PreviewFaction | null = null,
): LinkPreview {
  const points = datasheetPoints(sheet)
  return {
    title: `${sheet.name} datasheet${points ? ` (${points})` : ''} — ${faction}`,
    description: datasheetDescription(sheet, faction),
    card: { kind: 'reference', label: 'Datasheet', name: sheet.name, faction, points, mark },
  }
}

export function detachmentPreview(name: string, faction: string, mark: PreviewFaction | null = null): LinkPreview {
  return {
    title: `${name} detachment — ${faction}`,
    description: `${name} rules, enhancements and stratagems for ${faction}.`,
    card: { kind: 'reference', label: 'Detachment', name, faction, points: null, mark },
  }
}

/** Whether a list's own link previews it, and whether it may be indexed. A private list's link answers nobody else. */
export const rosterExposure = (visibility: RosterVisibility) => ({ image: visibility !== 'private', noindex: visibility !== 'public' })

/**
 * A player as their name, and their record and rank where this reader may see them.
 *
 * `record` arrives narrowed to the battles the reader may watch and `rankings` from
 * the leaderboard's stored ratings, the two things the profile page itself shows, so a
 * player who keeps their battles to themselves previews as a name alone.
 */
export function playerPreview(
  player: { id: string; name: string; colour?: string | null },
  record: ServiceRecord | null | undefined,
  rankings: Rankings | null | undefined,
): LinkPreview {
  const title = clip(player.name)
  const summary = record?.battles ? recordSummary(record) : null
  const rank = rankings?.overall ? `Place ${rankings.overall.place} of ${rankings.overall.of} on the leaderboard` : null
  return {
    title,
    description: [summary, rank ? `${rank}.` : null].filter(Boolean).join(' ') || 'A Warhammer 40,000 player on Praetorium.',
    card: { kind: 'player', name: title, record: summary, rank, colour: sideColour(playerColour(player)).text },
  }
}

/** A reference page in the words its own head uses: `name` is what the card shows large, under `section`. */
const referencePage = (
  section: string,
  name: string,
  title: string,
  description: string,
  mark: PreviewFaction | null = null,
): LinkPreview => ({
  title,
  description,
  card: { kind: 'page', section: clip(section), title: clip(name), description, mark },
})

export const ruleDocumentPreview = (document: string) =>
  referencePage('Rules', document, document, `Contents and numbered rules from ${document}.`)

export const ruleSectionPreview = (document: string, section: string) =>
  referencePage(document, section, `${section} — ${document}`, `${section} from ${document}, with printed rule numbers and clarifications.`)

export const missionPackPreview = (pack: string) =>
  referencePage('Missions', pack, `${pack} missions`, `${pack} Force Disposition matchups, primary missions, and scoring.`)

export const secondaryMissionPreview = (pack: string, card: string) =>
  referencePage(`${pack} · Secondary mission`, card, `${card} — ${pack}`, `${card} secondary mission scoring, timing, and actions.`)

export const matchupPreview = (matchup: { pack: string; you: string; opponent: string; yours: string; theirs: string }) =>
  referencePage(
    `${matchup.pack} · Matchup`,
    `${matchup.you} vs ${matchup.opponent}`,
    `${matchup.you} vs ${matchup.opponent} — ${matchup.pack}`,
    `${matchup.you} plays ${matchup.yours}; ${matchup.opponent} plays ${matchup.theirs}, with source scoring and actions.`,
  )

export const dispositionPreview = (name: string) =>
  referencePage(
    'Force disposition',
    name,
    `${name} force disposition`,
    `${name} primary missions by opposing force disposition, and the detachments that offer it.`,
  )

export const docPreview = (doc: { title: string; description: string }) => referencePage('Docs', doc.title, doc.title, doc.description)

export const factionPreview = (faction: string, mark: PreviewFaction | null = null) =>
  referencePage('Faction', faction, faction, `${faction} army rules, detachments, datasheets, loadouts and points.`, mark)

export const dataUpdatesPreview = (faction: string, mark: PreviewFaction | null = null) =>
  referencePage(
    'Data updates',
    faction,
    `${faction} points and datasheet changes`,
    `Every ${faction} points, datasheet and detachment change in the Warhammer 40,000 army data, newest first.`,
    mark,
  )

const ROSTER_LIBRARY_PAGES = {
  discover: {
    name: 'Discover',
    title: 'Discover Warhammer 40,000 army lists',
    description: 'Browse community rosters, armies from finished Praetorium battles, and tournament lists in one place.',
  },
  'tournament-lists': {
    name: 'Tournament lists',
    title: 'Warhammer 40,000 tournament lists',
    description: 'Browse published Warhammer 40,000 tournament lists by placing, event, and faction, and import one as your own roster.',
  },
  played: {
    name: 'Played lists',
    title: 'Played Warhammer 40,000 army lists',
    description:
      'Browse Warhammer 40,000 armies from finished public battles, filter them by faction, detachment and rules version, and copy one to edit.',
  },
  public: {
    name: 'Public lists',
    title: 'Public Warhammer 40,000 army lists',
    description:
      'Browse Warhammer 40,000 army lists other players published, filter them by faction, detachment and rules version, and duplicate one to edit.',
  },
} as const
const rosterBuilderPage = {
  name: 'Army builder',
  title: 'Warhammer 40,000 army builder',
  description:
    'Build free Warhammer 40,000 army lists, check points and legality, compare variants, and share, print or export your saved rosters.',
}

/** A view of the army lists page; any view without words of its own, such as the player's own lists, reads as the builder. */
export function rosterLibraryPreview(view: string | undefined): LinkPreview & { view: keyof typeof ROSTER_LIBRARY_PAGES | null } {
  const known = view && Object.hasOwn(ROSTER_LIBRARY_PAGES, view) ? (view as keyof typeof ROSTER_LIBRARY_PAGES) : null
  const page = known ? ROSTER_LIBRARY_PAGES[known] : rosterBuilderPage
  return { ...referencePage('Army lists', page.name, page.title, page.description), view: known }
}
