import { expect, it, vi } from 'vitest'
import { app } from './app'
import { variantDifferences } from './rosterDifferences'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

vi.mock('./app', () => ({ app: vi.fn() }))

// A unit no catalogue datasheet stands for, which a list holds by its `vs:` entry.
const reivers = 'space-marines.fixture-reivers'
const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    definitions: { unit: { [reivers]: { name: 'Fixture Reivers', data: { formatVersion: 2, faction: spaceMarines.faction } } } },
  }),
)

it('names the units a variant adds and removes from VS Data, where the catalogue defines none of them', async () => {
  vi.mocked(app).mockReturnValue({ catalogueFor: async () => loaded } as never)
  const list = { ...gladiusList, disposition: null, baseRosterId: null }
  const base = { ...list, id: 'base', name: 'Base', picks: [{ entryId: intercessorSquad.entryId }] }
  const variant = { ...list, id: 'variant', name: 'Variant', baseRosterId: 'base', picks: [{ entryId: `vs:${reivers}` }] }
  const differences = (await variantDifferences('alice', [base, variant])).get('variant')
  expect(differences).toMatchObject({
    added: [{ name: 'Fixture Reivers', count: 1 }],
    removed: [{ name: 'Intercessor Squad', count: 1 }],
  })
})
