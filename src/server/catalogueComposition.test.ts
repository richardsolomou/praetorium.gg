import { expect, it } from 'vitest'
import { catalogueSources } from './catalogueSources'
import { catalogueCompositionSchema } from './catalogueComposition'

const edition = {
  id: 'custodes-codex',
  name: 'Custodes codex',
  status: 'preview',
  default: false,
  catalogueIds: ['custodes'],
  releases: [{ at: 1, status: 'preview' }],
}
const composition = () =>
  catalogueCompositionSchema.parse({
    format: 'praetorium.catalogue-composition.v1',
    overlays: [],
    editions: [{ edition, sources: {}, overlays: [] }],
  })
const overlay = { source: 'definitions', ...catalogueSources.definitions, files: ['Custodes.json'] }

it('requires exact commit pins for every overlay', () => {
  expect(catalogueCompositionSchema.safeParse({ ...composition(), overlays: [{ ...overlay, revision: 'main' }] }).success).toBe(false)
})

it.each(['../Custodes.json', '/Custodes.json', 'a/../../Custodes.json', 'a\\Custodes.json'])('rejects unsafe overlay path %s', (file) => {
  expect(catalogueCompositionSchema.safeParse({ ...composition(), overlays: [{ ...overlay, files: [file] }] }).success).toBe(false)
})

it('rejects two overlays replacing the same file', () => {
  expect(catalogueCompositionSchema.safeParse({ ...composition(), overlays: [overlay, overlay] }).success).toBe(false)
})

it('rejects two default editions for the same faction', () => {
  const released = { ...edition, status: 'released', default: true, releases: [{ at: 1, status: 'released' }] }
  expect(
    catalogueCompositionSchema.safeParse({
      ...composition(),
      editions: [
        { edition: released, sources: {}, overlays: [] },
        { edition: { ...released, id: 'another-codex' }, sources: {}, overlays: [] },
      ],
    }).success,
  ).toBe(false)
})

it.each(['custodes-codex', 'dated-codex'])('rejects a rules slug that conflicts with another edition URL %s', (slug) => {
  const original = { ...composition().editions[0]!, edition: { ...composition().editions[0]!.edition, slug: 'dated-codex' } }
  expect(
    catalogueCompositionSchema.safeParse({
      ...composition(),
      editions: [original, { ...original, edition: { ...original.edition, id: 'another-codex', slug } }],
    }).success,
  ).toBe(false)
})

it('accepts an immutable historical snapshot as a retained edition', () => {
  expect(
    catalogueCompositionSchema.safeParse({
      ...composition(),
      editions: [
        { edition: { ...edition, status: 'retired', releases: [{ at: 1, status: 'retired' }] }, snapshot, sources: {}, overlays: [] },
      ],
    }).success,
  ).toBe(true)
})

it.each([
  { sources: { definitions: catalogueSources.definitions }, overlays: [] },
  { sources: {}, overlays: [overlay] },
])('refuses edits to an immutable snapshot edition', (overrides) => {
  expect(
    catalogueCompositionSchema.safeParse({
      ...composition(),
      editions: [{ edition, snapshot, ...overrides }],
    }).success,
  ).toBe(false)
})
