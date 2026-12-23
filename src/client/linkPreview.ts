import type { JSX } from 'react'
import { PREVIEW_SIZE, PREVIEW_VERSION, type PreviewCard, type PreviewFaction, type PreviewScreen, SITE } from '../contracts/linkPreview'
import type { Datasheet } from '../contracts/catalogue'
import type { RosterVisibility } from '../core/savedRoster'
import type { ServiceRecord } from '../core/serviceRecord'
import { playerColour, sideColour } from '../core/playerColours'
import { clipped, countLabel, placingLabel } from '../core/text'
import { battleSizeTitle } from '../core/battleFormat'
import { STATUS_DESCRIPTION } from '../contracts/serviceStatus'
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
    { property: 'og:image', content: `${origin}${image.path}?v=${PREVIEW_VERSION}` },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: String(PREVIEW_SIZE.width) },
    { property: 'og:image:height', content: String(PREVIEW_SIZE.height) },
    { property: 'og:image:alt', content: image.alt },
  ]
}

export const siteCard: PreviewCard = { kind: 'site', ...SITE.card }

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

/** A reference page in the words its own head uses: `name` is what the card shows large, under `section`. */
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
  return { ...referencePage('Army lists', page.name, page.title, page.description, 'roster'), view: known }
}

/** A page on the site that is the same for every reader: its card names the part of the site it sits in, then the page. */
type SitePage = { section: string; name: string; title: string; description: string; noindex?: boolean }

/** An account page shows a signed-out reader only a way to sign in, so search engines skip it. */
const accountPage = (name: string, description: string): SitePage => ({ section: 'Account', name, title: name, description, noindex: true })

/**
 * The site's own pages by address, each with the words its head uses and its card draws, so neither can drift
 * from the other. `/api/previews/pages/$` draws the card at the page's own address.
 */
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
  '/simulator/practice': {
    section: 'Tools',
    name: 'Practice drills',
    title: 'Practice drills',
    description: 'Estimate what your Warhammer 40,000 roster does to units from recent tournament lists, then check it with the simulator.',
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
    description: 'Recent changes to the Praetorium army builder, combat simulator and battle tracker.',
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

export type SitePath = keyof typeof SITE_PAGES

export const isSitePath = (path: string): path is SitePath => Object.hasOwn(SITE_PAGES, path)

/** The app screen a site page's phone shows: the one its section is about, else a battle, the app at its busiest. */
const SECTION_SCREENS: Record<string, PreviewScreen> = { Reference: 'reference', Tools: 'reference', Search: 'reference' }

export function sitePagePreview(path: SitePath) {
  const page: SitePage = SITE_PAGES[path]
  return referencePage(page.section, page.name, page.title, page.description, SECTION_SCREENS[page.section] ?? 'battle')
}

/** A site page's head with its card. `page.path` may drop the canonical address, as an older page of a list does, while the card keeps it. */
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

/** A description its owner typed, cut where the card's two lines would end rather than at a name's length. */
const typedDescription = (text: string, fallback: string) => clipped(text.trim(), 2 * TEXT_LIMIT) || fallback

/**
 * A group as its name, members and own description. A group's address is its invite link, so its page shows
 * these to anyone holding it, private or not; the card says no more than that.
 */
export function groupPreview(group: { name: string; description: string; members: readonly { status: string }[] }): LinkPreview {
  const members = group.members.filter((member) => member.status === 'accepted').length
  const description = typedDescription(group.description, 'A Warhammer 40,000 group on Praetorium.')
  return referencePage(`Group · ${countLabel(members, 'member')}`, group.name, clip(group.name), description, null)
}

/** A tournament as its name, accepted players and own description, as its page shows a signed-out reader. */
export function tournamentPreview(
  tournament: { name: string; description: string; playerLimit: number | null },
  entries: readonly { status: string }[],
): LinkPreview {
  const players = entries.filter((entry) => entry.status === 'accepted').length
  const filled = tournament.playerLimit ? `${players} of ${countLabel(tournament.playerLimit, 'player')}` : countLabel(players, 'player')
  const description = typedDescription(tournament.description, 'A Warhammer 40,000 tournament on Praetorium.')
  return referencePage(`Tournament · ${filled}`, tournament.name, clip(tournament.name), description, null)
}

/**
 * A battle's link as who invited you, who is already at the table and the places still open, the
 * same things its join page shows whoever opens it before they join. Nothing else of the battle is.
 * A battle with no place left to join shows only who invited you, as its page does.
 */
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

/** A friend invite's words, from the name its page shows anyone holding the link. */
export const friendInviteText = (inviter: string) => ({
  title: `Friend invite from ${clip(inviter)}`,
  description: `${clip(inviter)} invited you to be friends on Praetorium.`,
})

/** A friend invite as the card of the player who sent it, labelled as the invitation it is. */
export function friendInvitePreview(...[player, record, rankings]: Parameters<typeof playerPreview>): LinkPreview {
  const { card } = playerPreview(player, record, rankings)
  return { ...friendInviteText(player.name), card: { ...card, label: 'Friend invite' } }
}
