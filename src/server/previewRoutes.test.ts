import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Route as battleImage } from '../routes/api/previews/battles.$token'
import { Route as rosterImage } from '../routes/api/previews/rosters.$id'
import { Route as playerImage } from '../routes/api/previews/users.$userId'
import { Route as datasheetImage } from '../routes/api/previews/datasheets.$catalogueId.$slug'
import { Route as detachmentImage } from '../routes/api/previews/detachments.$catalogueId.$slug'
import { Route as pageImage } from '../routes/api/previews/pages.$'
import { PRODUCT_DOCS } from '../contracts/productDocs'

const { service } = vi.hoisted(() => ({
  service: {
    screen: vi.fn(),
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
    factionIconFor: async () => null,
    canonicalCatalogueFor: async () => canonical,
  }),
}))
vi.mock('../shared/detachmentReference', () => ({
  detachmentReference: (_catalogue: unknown, _rules: unknown, _catalogueId: string, slug: string) =>
    slug === 'awakened-dynasty' ? { name: 'Awakened Dynasty' } : null,
}))
vi.mock('./rosterPrices', () => ({ cachedRosterPrice: async () => null }))
vi.mock('./previewImage', () => ({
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
})

describe('reference preview images', () => {
  beforeEach(() => {
    loaded.rules = {}
  })

  it('draws a datasheet with its points', async () => {
    expect(await (await fetchImage(datasheetImage, { catalogueId: 'necrons', slug: 'warriors' })).json()).toMatchObject({
      card: { kind: 'reference', name: 'Necron Warriors', faction: 'Necrons', points: '90 pts', mark: { colour: '#3dff7a', icon: null } },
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

  it('draws nothing for an address that names no reference page', async () => {
    const statuses = await Promise.all(
      ['docs/<script>alert(1)</script>', 'factions/squats', 'factions/necrons/datasheets', 'privacy', ''].map(
        async (_splat) => (await fetchImage(pageImage, { _splat })).status,
      ),
    )
    expect(statuses).toEqual([404, 404, 404, 404, 404])
  })
})
