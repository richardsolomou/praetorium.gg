import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Route as battleImage } from '../routes/api/previews/battles.$token'
import { Route as rosterImage } from '../routes/api/previews/rosters.$id'
import { Route as playerImage } from '../routes/api/previews/users.$userId'
import { Route as datasheetImage } from '../routes/api/previews/datasheets.$catalogueId.$slug'
import { Route as detachmentImage } from '../routes/api/previews/detachments.$catalogueId.$slug'
import { Route as pageImage } from '../routes/api/previews/pages.$'
import { Route as groupImage } from '../routes/api/previews/groups.$token'
import { Route as tournamentImage } from '../routes/api/previews/tournaments.$token'
import { Route as battleInviteImage } from '../routes/api/previews/battles.join.$invite'
import { Route as friendInviteImage } from '../routes/api/previews/invite.$token'
import { PRODUCT_DOCS } from '../contracts/productDocs'
import { factionColour } from '../core/factionColours'

const { service } = vi.hoisted(() => ({
  service: {
    screen: vi.fn(),
    battleInvitation: vi.fn(),
    groupService: { group: vi.fn() },
    sealedEventService: { sealedEvent: vi.fn() },
    socialService: { friendInvite: vi.fn() },
    profileService: { userProfile: vi.fn(), playerProfile: vi.fn() },
    standingsService: { playerRankings: vi.fn() },
    rosterService: { rosterAccess: vi.fn() },
  },
}))

const loaded: { rules: object | null } = { rules: null }
const factions = { factions: [{ id: 'necrons-catalogue', slug: 'necrons', displayName: 'Necrons' }] }
const canonical = {
  datasheets: [
    {
      catalogueId: 'necrons-catalogue',
      id: 'warriors-id',
      slug: 'warriors',
      name: 'Necron Warriors',
      points: 90,
      costs: [],
      baseSize: null,
    },
  ],
}
vi.mock('./app', () => ({
  app: () => ({
    service,
    rulesFor: async () => loaded.rules,
    catalogueFor: async () => ({}),
    factionIndexFor: async () => null,
    factionsFor: async () => factions,
    factionFor: async (id: string) => factions.factions.find((faction) => faction.id === id || faction.slug === id) ?? null,
    canonicalCatalogueFor: async () => canonical,
  }),
}))
vi.mock('../shared/detachmentReference', () => ({
  detachmentReference: (_catalogue: unknown, _rules: unknown, _catalogueId: string, slug: string) =>
    slug === 'awakened-dynasty' ? { name: 'Awakened Dynasty' } : null,
}))
vi.mock('./rosterPrices', () => ({ cachedRosterPrice: async () => null }))
vi.mock('./previewResponse', () => ({
  previewResponse: async (load: () => Promise<unknown>) => {
    const found = await load()
    return found ? Response.json(found) : new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
  },
}))

async function fetchImage(route: { options: { server?: unknown } }, params: Record<string, string>) {
  const server = route.options.server as { handlers: { GET: (context: { params: Record<string, string> }) => Promise<Response> } }
  return server.handlers.GET({ params })
}

beforeEach(() => {
  vi.resetAllMocks()
  loaded.rules = null
})

describe('crawler preview access', () => {
  it('reads a battle as a signed-out spectator', async () => {
    service.screen.mockResolvedValue(null)
    await fetchImage(battleImage, { token: 'public-battle' })
    expect(service.screen).toHaveBeenCalledWith('public-battle', null, null)
  })

  it('does not reveal a battle without a spectator view', async () => {
    service.screen.mockResolvedValue({ kind: 'player' })
    expect((await fetchImage(battleImage, { token: 'private-battle' })).status).toBe(404)
  })

  it('does not read an invalid battle token', async () => {
    expect((await fetchImage(battleImage, { token: 'x'.repeat(65) })).status).toBe(404)
    expect(service.screen).not.toHaveBeenCalled()
  })

  it('reads a roster as an unauthenticated visitor', async () => {
    service.rosterService.rosterAccess.mockResolvedValue(null)
    await fetchImage(rosterImage, { id: 'public-roster' })
    expect(service.rosterService.rosterAccess).toHaveBeenCalledWith('public-roster', null)
  })

  it('does not reveal a roster without visitor access', async () => {
    service.rosterService.rosterAccess.mockResolvedValue(null)
    expect((await fetchImage(rosterImage, { id: 'private-roster' })).status).toBe(404)
  })

  it('does not reveal a missing player', async () => {
    service.profileService.userProfile.mockResolvedValue(null)
    expect((await fetchImage(playerImage, { userId: 'missing-player' })).status).toBe(404)
  })

  it('reads a group as a signed-out visitor, counting only its accepted members', async () => {
    service.groupService.group.mockResolvedValue({
      name: 'Tuesday Regulars',
      description: '',
      members: [{ status: 'accepted' }, { status: 'accepted' }, { status: 'pending' }],
    })
    expect(await (await fetchImage(groupImage, { token: 'group-token' })).json()).toMatchObject({
      card: { kind: 'page', section: 'Group · 2 members', title: 'Tuesday Regulars' },
    })
  })

  it('draws a tournament only at its own address', async () => {
    const tournament = { name: 'Winter GT', description: '', playerLimit: 8, visibility: 'public' }
    const entries = [{ status: 'accepted' }, { status: 'pending' }]
    service.sealedEventService.sealedEvent.mockResolvedValue({ kind: 'tournament', token: 'event-token', tournament, entries })
    expect(await (await fetchImage(tournamentImage, { token: 'event-token' })).json()).toMatchObject({
      card: { kind: 'page', section: 'Tournament · 1 of 8 players', title: 'Winter GT' },
    })
    // A group's hidden-list game, or a link the page redirects, has no card at this address.
    service.sealedEventService.sealedEvent.mockResolvedValue({ kind: 'group', token: 'event-token', tournament: null, entries })
    expect((await fetchImage(tournamentImage, { token: 'event-token' })).status).toBe(404)
  })

  it('draws an open battle invitation as its table and its open places', async () => {
    service.battleInvitation.mockResolvedValue({
      hostName: 'Ash',
      sides: [[{ name: 'Ash', army: { name: 'Brethren 1K', points: 990 } }], []],
      open: [0, 2],
      limit: 1000,
      armyPoints: 1000,
      started: false,
    })
    expect(await (await fetchImage(battleInviteImage, { invite: 'open-invite' })).json()).toMatchObject({
      card: {
        kind: 'battle',
        sides: [{ armies: [{ player: 'Ash', faction: 'Brethren 1K' }] }, { armies: [{ player: '2 open places' }] }],
        footer: 'Incursion · 1,000 points an army',
      },
    })
  })

  it('draws a full battle invitation as its host alone', async () => {
    service.battleInvitation.mockResolvedValue({
      hostName: 'Ash',
      sides: [[{ name: 'Ash', army: null }], [{ name: 'Bo', army: null }]],
      open: [0, 0],
      limit: null,
      armyPoints: null,
      started: false,
    })
    expect(await (await fetchImage(battleInviteImage, { invite: 'full-invite' })).json()).toMatchObject({
      card: { kind: 'page', section: 'Battle invitation', title: 'Everyone has joined' },
    })
  })

  it('does not draw a battle invitation that no longer joins anything', async () => {
    service.battleInvitation.mockResolvedValue(null)
    expect((await fetchImage(battleInviteImage, { invite: 'used-invite' })).status).toBe(404)
  })

  it("draws a friend invite as its inviter's player card", async () => {
    service.socialService.friendInvite.mockResolvedValue({ token: 'friend-invite', inviter: { id: 'ash', name: 'Ash', image: null } })
    service.profileService.userProfile.mockResolvedValue({ id: 'ash', name: 'Ash', colour: null })
    service.profileService.playerProfile.mockResolvedValue({ record: null })
    service.standingsService.playerRankings.mockResolvedValue(null)
    expect(await (await fetchImage(friendInviteImage, { token: 'friend-invite' })).json()).toMatchObject({
      card: { kind: 'player', name: 'Ash', label: 'Friend invite' },
    })
  })

  it('does not draw a friend invite that was used or cancelled', async () => {
    service.socialService.friendInvite.mockResolvedValue(null)
    expect((await fetchImage(friendInviteImage, { token: 'used-invite' })).status).toBe(404)
  })
})

describe('reference preview images', () => {
  beforeEach(() => {
    loaded.rules = {}
  })

  it('draws a datasheet with its points', async () => {
    expect(await (await fetchImage(datasheetImage, { catalogueId: 'necrons', slug: 'warriors' })).json()).toMatchObject({
      card: {
        kind: 'reference',
        name: 'Necron Warriors',
        faction: 'Necrons',
        points: '90 pts',
        mark: { colour: factionColour('necrons'), icon: null },
      },
    })
  })

  it('does not draw a datasheet the faction does not have', async () => {
    expect((await fetchImage(datasheetImage, { catalogueId: 'necrons', slug: 'boyz' })).status).toBe(404)
  })

  it('does not draw a datasheet of a faction that does not exist', async () => {
    expect((await fetchImage(datasheetImage, { catalogueId: 'squats', slug: 'warriors' })).status).toBe(404)
  })

  it('draws a detachment under its faction', async () => {
    expect(await (await fetchImage(detachmentImage, { catalogueId: 'necrons', slug: 'awakened-dynasty' })).json()).toMatchObject({
      card: { kind: 'reference', label: 'Detachment', name: 'Awakened Dynasty', faction: 'Necrons' },
    })
  })

  it('does not draw a detachment the faction does not offer', async () => {
    expect((await fetchImage(detachmentImage, { catalogueId: 'necrons', slug: 'gladius' })).status).toBe(404)
  })
})

describe('reference page preview images', () => {
  it('draws a docs page in its own words', async () => {
    const [doc] = PRODUCT_DOCS
    expect(await (await fetchImage(pageImage, { _splat: `docs/${doc.slug}` })).json()).toMatchObject({
      card: { kind: 'page', section: 'Docs', title: doc.title, description: doc.description },
    })
  })

  it('draws a faction page by its slug', async () => {
    expect(await (await fetchImage(pageImage, { _splat: 'factions/necrons' })).json()).toMatchObject({
      card: { kind: 'page', section: 'Faction', title: 'Necrons' },
    })
  })

  it('draws a faction datasheet list under the faction', async () => {
    expect(await (await fetchImage(pageImage, { _splat: 'factions/necrons/datasheets' })).json()).toMatchObject({
      card: { kind: 'page', section: 'Datasheets', title: 'Necrons' },
    })
  })

  it('draws a site page in its own words', async () => {
    expect(await (await fetchImage(pageImage, { _splat: 'tournaments/sample' })).json()).toMatchObject({
      card: { kind: 'page', section: 'Tournaments', title: 'Sample tournament' },
    })
  })

  it('draws nothing for an address that names no reference page', async () => {
    const statuses = await Promise.all(
      ['docs/<script>alert(1)</script>', 'factions/squats', 'factions/necrons/units', 'admin', ''].map(
        async (_splat) => (await fetchImage(pageImage, { _splat })).status,
      ),
    )
    expect(statuses).toEqual([404, 404, 404, 404, 404])
  })
})
