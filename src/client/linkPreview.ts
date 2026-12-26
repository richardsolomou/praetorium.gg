import type { JSX } from 'react'
import { PREVIEW_SIZE, PREVIEW_VERSION, type PreviewCard, type PreviewFaction, type PreviewScreen, SITE } from '../contracts/linkPreview'
import type { Datasheet } from '../contracts/catalogue'
import type { RosterVisibility } from '../core/savedRoster'
import type { ServiceRecord } from '../core/serviceRecord'
import { playerColour, sideColour } from '../core/playerColours'
import { clipped, countLabel } from '../core/text'
import { recordLabel } from '../core/tournamentRecord'
import { battleSizeTitle } from '../core/battleFormat'
import { STATUS_DESCRIPTION } from '../contracts/serviceStatus'
import { datasheetDescription, datasheetPoints } from './datasheetSummary'
import { recordSummary } from './features/profile/recordSummary'
import type { Rankings } from './features/profile/PlayerRankings'

/**
 * Built only from what a signed-out reader may see, and shared with the preview images so a picture and its caption
 * agree.
 */
export type LinkPreview = { title: string; description: string; card: PreviewCard }

type Page = {
  title: string
  description: string
  path?: string
  /** Absent pages keep the instance's own card. */
  image?: { path: string; alt: string }
  article?: boolean
  markdown?: string
  /** For a page anyone holding the link may read but nobody should find by searching. */
  noindex?: boolean
  /** Ends with the page itself. */
  breadcrumbs?: readonly { name: string; path: string }[]
}

/** Bounds a preview whatever was typed. */
const TEXT_LIMIT = 80

export const clip = (text: string) => clipped(text, TEXT_LIMIT)

const sitePreviewPath = '/api/previews/site'

/** A page's own tags replace these one by one. */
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

export const previewImage = (path: string, alt: string) => ({ path: `/api/previews${path}`, alt })

/** A page whose link unfurls as the card at its own address. */
export const sharedPage = ({ title, description }: Pick<LinkPreview, 'title' | 'description'>, path: string) => ({
  title,
  description,
  path,
  image: previewImage(path, title),
})

/**
 * The card is the one at the page's own address unless `address` names another, as for a page whose filtered views
 * share one card.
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

/** Absolute because some crawlers resolve nothing else. */
export const canonicalLink = (origin: string, path: string) => ({ rel: 'canonical', href: `${origin}${path}` })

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
 * The router renders and escapes `script:ld+json` entries into a script tag, but its React types admit only meta
 * elements.
 */
const structuredData = (data: Record<string, unknown>) => ({ 'script:ld+json': data }) as JSX.IntrinsicElements['meta']

function imageMeta(origin: string, image: { path: string; alt: string }) {
  return [
    { property: 'og:image', content: `${origin}${image.path}?v=${PREVIEW_VERSION}` },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: String(PREVIEW_SIZE.width) },
    { property: 'og:image:height', content: String(PREVIEW_SIZE.height) },
    { property: 'og:image:alt', content: image.alt },
  ]
}

export const siteCard: PreviewCard = { kind: 'site', ...SITE.card }

/** For a reader who may not watch the battle, so it says nothing about whose it is. */
export const hiddenBattle = { title: 'Battle', description: 'A Warhammer 40,000 battle on Praetorium.' }

/** A price is absent on an instance with no army data. */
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

/** A detachment the faction no longer has is left out rather than shown as an ID. */
export function winningListPreview(
  list: {
    record: string
    points: number
    limit: number
    detachmentIds: readonly string[]
    event: { name: string }
  },
  faction: { displayName: string; detachments: readonly { id: string; name: string }[] } | null,
  mark: PreviewFaction | null = null,
): LinkPreview {
  const name = clip(`${recordLabel(list.record)} · ${list.event.name}`)
  const points = `${list.points} / ${list.limit} points`
  const detachments =
    list.detachmentIds
      .flatMap((id) => faction?.detachments.find((detachment) => detachment.id === id)?.name ?? [])
      .map(clip)
      .join(' & ') || null
  const factionName = faction?.displayName ?? null
  return {
    title: name,
    description: [factionName, detachments, points].filter(Boolean).join(' · '),
    card: { kind: 'roster', name, faction: factionName, detachments, points, spent: { points: list.points, limit: list.limit }, mark },
  }
}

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

/** A private list's link answers nobody else. */
export const rosterExposure = (visibility: RosterVisibility) => ({ image: visibility !== 'private', noindex: visibility !== 'public' })

/**
 * `record` arrives narrowed to battles the reader may watch, so a player who keeps theirs private previews as a name
 * alone.
 */
export function playerPreview(
  player: { id: string; name: string; colour?: string | null },
  record: ServiceRecord | null | undefined,
  rankings: Rankings | null | undefined,
): LinkPreview & { card: Extract<PreviewCard, { kind: 'player' }> } {
  const title = clip(player.name)
  const summary = record?.battles ? recordSummary(record) : null
  const rank = rankings?.overall ? `Place ${rankings.overall.place} of ${rankings.overall.of} on the leaderboard` : null
  return {
    title,
    description: [summary, rank ? `${rank}.` : null].filter(Boolean).join(' ') || 'A Warhammer 40,000 player on Praetorium.',
    card: {
      kind: 'player',
      name: title,
      record: record?.battles ? { won: record.won, lost: record.lost, drawn: record.drawn } : null,
      rank: rankings?.overall ? { place: rankings.overall.place, of: rankings.overall.of } : null,
      colour: sideColour(playerColour(player)).text,
    },
  }
}

/** `name` is what the card shows large, under `section`. */
const referencePage = (
  section: string,
  name: string,
  title: string,
  description: string,
  screen: PreviewScreen | null,
  mark: PreviewFaction | null = null,
): LinkPreview => ({
  title,
  description,
  card: { kind: 'page', section: clip(section), title: clip(name), description, mark, screen },
})

export const ruleDocumentPreview = (document: string) =>
  referencePage('Rules', document, document, `Contents and numbered rules from ${document}.`, 'reference')

export const ruleSectionPreview = (document: string, section: string) =>
  referencePage(
    document,
    section,
    `${section} — ${document}`,
    `${section} from ${document}, with printed rule numbers and clarifications.`,
    'reference',
  )

export const missionPackPreview = (pack: string) =>
  referencePage('Missions', pack, `${pack} missions`, `${pack} Force Disposition matchups, primary missions, and scoring.`, 'reference')

export const secondaryMissionPreview = (pack: string, card: string) =>
  referencePage(
    `${pack} · Secondary mission`,
    card,
    `${card} — ${pack}`,
    `${card} secondary mission scoring, timing, and actions.`,
    'reference',
  )

export const matchupPreview = (matchup: { pack: string; you: string; opponent: string; yours: string; theirs: string }) =>
  referencePage(
    `${matchup.pack} · Matchup`,
    `${matchup.you} vs ${matchup.opponent}`,
    `${matchup.you} vs ${matchup.opponent} — ${matchup.pack}`,
    `${matchup.you} plays ${matchup.yours}; ${matchup.opponent} plays ${matchup.theirs}, with source scoring and actions.`,
    'reference',
  )

export const dispositionPreview = (name: string) =>
  referencePage(
    'Force disposition',
    name,
    `${name} force disposition`,
    `${name} primary missions by opposing force disposition, and the detachments that offer it.`,
    'reference',
  )

export const docPreview = (doc: { title: string; description: string }) =>
  referencePage('Docs', doc.title, doc.title, doc.description, 'battle')

export const factionPreview = (faction: string, mark: PreviewFaction | null = null) =>
  referencePage('Faction', faction, faction, `${faction} army rules, detachments, datasheets, loadouts and points.`, 'faction', mark)

export const dataUpdatesPreview = (faction: string, mark: PreviewFaction | null = null) =>
  referencePage(
    'Data updates',
    faction,
    `${faction} points and datasheet changes`,
    `Every ${faction} points, datasheet and detachment change in the Warhammer 40,000 army data, newest first.`,
    'faction',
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
    description: 'Browse published Warhammer 40,000 tournament lists by record, event, and faction, and import one as your own roster.',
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

/** A view without words of its own, such as the player's own lists, reads as the builder. */
export function rosterLibraryPreview(view: string | undefined): LinkPreview & { view: keyof typeof ROSTER_LIBRARY_PAGES | null } {
  const known = view && Object.hasOwn(ROSTER_LIBRARY_PAGES, view) ? (view as keyof typeof ROSTER_LIBRARY_PAGES) : null
  const page = known ? ROSTER_LIBRARY_PAGES[known] : rosterBuilderPage
  return { ...referencePage('Army lists', page.name, page.title, page.description, 'roster'), view: known }
}

type SitePage = { section: string; name: string; title: string; description: string; noindex?: boolean }

/** A signed-out reader sees only a way to sign in here, so search engines skip it. */
const accountPage = (name: string, description: string): SitePage => ({ section: 'Account', name, title: name, description, noindex: true })

/** Read by both the page heads and `/api/previews/pages/$`, so neither can drift from the other. */
const SITE_PAGES = {
  '/battles': {
    section: 'Battles',
    name: 'Battle tracker',
    title: 'Warhammer 40,000 battle tracker',
    description:
      'Track Warhammer 40,000 phases, scores and command points with friends, play practice games, and watch or replay public battles.',
  },
  '/battles/sample': {
    section: 'Battles',
    name: 'Sample battle',
    title: 'Sample battle',
    description: 'Try the Warhammer 40,000 battle tracker on a game already under way, with no account and nothing saved.',
  },
  '/leaderboard': {
    section: 'Battles',
    name: 'Leaderboard',
    title: 'Leaderboard',
    description: 'Who is winning: players ranked by rating over recent public Warhammer 40,000 battles.',
  },
  '/groups': {
    section: 'Groups',
    name: 'Groups',
    title: 'Groups',
    description: 'A permanent leaderboard for your group or friend group, rating the battles members play each other.',
  },
  '/tournaments': {
    section: 'Tournaments',
    name: 'Tournaments',
    title: 'Tournaments',
    description: 'Collect sealed rosters for a tournament, then reveal every accepted list together.',
  },
  '/tournaments/sample': {
    section: 'Tournaments',
    name: 'Sample tournament',
    title: 'Sample tournament',
    description:
      'See how a Swiss tournament runs on Praetorium, from sealed lists and the reveal to paired rounds and standings, with made-up players.',
  },
  '/simulator': {
    section: 'Tools',
    name: 'Combat simulator',
    title: 'Combat simulator',
    description: 'Compare Warhammer 40,000 unit loadouts and estimate damage, casualties, and kill probabilities.',
  },
  '/search': {
    section: 'Search',
    name: 'Search Praetorium',
    title: 'Search Praetorium',
    description: 'Search factions, datasheets, detachments, missions, rules, rosters and battles.',
    noindex: true,
  },
  '/factions': {
    section: 'Reference',
    name: 'Factions',
    title: 'Factions',
    description: 'Browse Warhammer 40,000 faction rules, detachments, datasheets, loadouts and points.',
  },
  '/rules': {
    section: 'Reference',
    name: 'Rules',
    title: 'Rules',
    description: 'The Warhammer 40,000 core rules, mission sequence and event rules, searchable by name or rule number.',
  },
  '/data-updates': {
    section: 'Reference',
    name: 'Data updates',
    title: 'Data updates',
    description: 'The points, datasheets and detachments each Warhammer 40,000 army data update changed.',
  },
  '/docs': {
    section: 'Docs',
    name: 'Praetorium docs',
    title: 'Praetorium docs',
    description: 'How to build and import Warhammer 40,000 army lists, compare loadouts, track battles and connect an AI assistant.',
  },
  '/whats-new': {
    section: 'Praetorium',
    name: "What's new",
    title: "What's new",
    description: 'The big additions to the Praetorium army builder, combat simulator and battle tracker.',
  },
  '/whats-new/all': {
    section: 'Praetorium',
    name: 'All changes',
    title: 'All changes',
    description: 'Every recent feature and fix in the Praetorium army builder, combat simulator and battle tracker.',
  },
  '/apps': {
    section: 'Praetorium',
    name: 'Apps',
    title: 'Apps',
    description: 'Praetorium for iPhone, iPad, Apple Watch and Android, and in ChatGPT, Claude, Gemini and other AI assistants.',
  },
  '/sources': {
    section: 'Praetorium',
    name: 'Data sources',
    title: 'Data sources',
    description: 'The community data sources, licences, attribution, and trademark notice for Praetorium.',
  },
  '/status': { section: 'Help', name: 'Status', title: 'Status', description: STATUS_DESCRIPTION },
  '/support': {
    section: 'Help',
    name: 'Support',
    title: 'Support',
    description: 'Get help with Praetorium, report a problem, or recover your account.',
  },
  '/privacy': {
    section: 'Legal',
    name: 'Privacy policy',
    title: 'Privacy policy',
    description: 'What Praetorium collects, who can see your lists and battles, and how to have it deleted.',
  },
  '/terms': {
    section: 'Legal',
    name: 'Terms of service',
    title: 'Terms of service',
    description: 'The terms that govern using praetorium.gg: accounts, acceptable use, your lists, and liability.',
  },
  '/delete-account': {
    section: 'Account',
    name: 'Delete account',
    title: 'Delete account',
    description: 'Permanently delete a Praetorium account and its associated data.',
  },
  '/sign-in': accountPage('Sign in', 'Sign in to save army lists, track battles and play in groups and tournaments.'),
  '/reset-password': accountPage('Reset password', 'Choose a new password for your Praetorium account.'),
  '/profile': accountPage('Profile', 'Your name, colour, sign-in methods and defaults on Praetorium.'),
  '/friends': accountPage('Friends', 'The players you play with on Praetorium, and the link that adds a friend.'),
  '/notifications': accountPage('Notifications', 'Battle invitations, friend requests, group and tournament news, and points changes.'),
  '/collection': accountPage('Collection', 'The Warhammer 40,000 miniatures you own, and how far along each one is.'),
  '/more': accountPage('More', 'Every other part of Praetorium, from the leaderboard and reference to your account.'),
  '/mcp-consent': accountPage('Connect an AI assistant', 'Let an AI assistant read and change your Praetorium lists and battles.'),
} as const satisfies Record<string, SitePage>

type SitePath = keyof typeof SITE_PAGES

export const isSitePath = (path: string): path is SitePath => Object.hasOwn(SITE_PAGES, path)

/** Any section not listed shows a battle, the app at its busiest. */
const SECTION_SCREENS: Record<string, PreviewScreen> = { Reference: 'reference', Tools: 'reference', Search: 'reference' }

export function sitePagePreview(path: SitePath) {
  const page: SitePage = SITE_PAGES[path]
  return referencePage(page.section, page.name, page.title, page.description, SECTION_SCREENS[page.section] ?? 'battle')
}

/** `page.path` may drop the canonical address, as an older page of a list does, while the card keeps it. */
export const sitePageHead = (origin: string, path: SitePath, page: Omit<Page, 'title' | 'description' | 'image'> = {}) => {
  const { noindex }: SitePage = SITE_PAGES[path]
  return referencePageHead(origin, sitePagePreview(path), { path, ...(noindex ? { noindex } : {}), ...page }, path)
}

export const factionDatasheetsPreview = (faction: string, mark: PreviewFaction | null = null) =>
  referencePage(
    'Datasheets',
    faction,
    `${faction} datasheets`,
    `${faction} datasheets, unit profiles, weapons, wargear and points.`,
    'faction',
    mark,
  )

/** Cut where the card's two lines would end rather than at a name's length. */
const typedDescription = (text: string, fallback: string) => clipped(text.trim(), 2 * TEXT_LIMIT) || fallback

/** A group's address is its invite link, so its page already shows these to anyone holding it, private or not. */
export function groupPreview(group: { name: string; description: string; members: readonly { status: string }[] }): LinkPreview {
  const members = group.members.filter((member) => member.status === 'accepted').length
  const description = typedDescription(group.description, 'A Warhammer 40,000 group on Praetorium.')
  return referencePage(`Group · ${countLabel(members, 'member')}`, group.name, clip(group.name), description, null)
}

export function tournamentPreview(
  tournament: { name: string; description: string; playerLimit: number | null },
  entries: readonly { status: string }[],
): LinkPreview {
  const players = entries.filter((entry) => entry.status === 'accepted').length
  const filled = tournament.playerLimit ? `${players} of ${countLabel(tournament.playerLimit, 'player')}` : countLabel(players, 'player')
  const description = typedDescription(tournament.description, 'A Warhammer 40,000 tournament on Praetorium.')
  return referencePage(`Tournament · ${filled}`, tournament.name, clip(tournament.name), description, null)
}

/** Says only what the join page shows whoever opens it before they join. */
export function battleInvitePreview(invitation: {
  hostName: string | null
  sides: readonly (readonly { name: string; army: { name: string } | null }[])[]
  open: readonly number[]
  limit: number | null
  armyPoints: number | null
  started: boolean
}): LinkPreview {
  const host = clip(invitation.hostName ?? 'A player')
  // A full or begun battle's join page names only its host, so its card does too.
  if (invitation.started || invitation.open.every((places) => places === 0))
    return referencePage(
      'Battle invitation',
      'Everyone has joined',
      `Join ${host}’s battle`,
      `${host}’s battle has no open places left.`,
      null,
    )
  const size = invitation.limit === null ? null : battleSizeTitle(invitation.limit)
  const footer =
    [size && size !== 'Battle' ? size : null, invitation.armyPoints ? `${invitation.armyPoints.toLocaleString('en')} points an army` : null]
      .filter(Boolean)
      .join(' · ') || null
  const sides = [0, 1].map((side) => ({
    score: null,
    armies: [
      ...(invitation.sides[side] ?? []).map((player) => ({
        player: clip(player.name),
        faction: player.army ? clip(player.army.name) : null,
        colour: null,
        mark: null,
      })),
      ...((invitation.open[side] ?? 0) > 0
        ? [
            {
              player: invitation.open[side] === 1 ? 'Open place' : `${invitation.open[side]} open places`,
              faction: null,
              colour: null,
              mark: null,
            },
          ]
        : []),
    ],
  }))
  return {
    title: `Join ${host}’s battle`,
    description: [`${host} invited you to a Warhammer 40,000 battle on Praetorium.`, footer].filter(Boolean).join(' '),
    card: { kind: 'battle', stage: 'Battle invitation', status: `${host} invited you`, sides, footer },
  }
}

export const friendInviteText = (inviter: string) => ({
  title: `Friend invite from ${clip(inviter)}`,
  description: `${clip(inviter)} invited you to be friends on Praetorium.`,
})

export function friendInvitePreview(...[player, record, rankings]: Parameters<typeof playerPreview>): LinkPreview {
  const { card } = playerPreview(player, record, rankings)
  return { ...friendInviteText(player.name), card: { ...card, label: 'Friend invite' } }
}
