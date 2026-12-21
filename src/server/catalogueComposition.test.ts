import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { catalogueSources } from './catalogueSources'
import { catalogueCompositionSchema, editionMfmVersions, pricesRevisionOf, validateEditionContinuity } from './catalogueComposition'

// The BSData pin compositions published before the VS-only cut record, read here as history.
const bsdataPin = {
  repository: 'richardsolomou/wh40k-11e',
  branch: 'main',
  revision: '6fd981b3da1e4079804c1224d844d12ca8ec6ced',
  license: null,
}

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
const overlay = { source: 'definitions', ...bsdataPin, files: ['Custodes.json'] }

it('accepts the same retired Git commit fetched from upstream instead of a fork', () => {
  const previous = composition()
  previous.editions[0]!.edition.status = 'retired'
  previous.editions[0]!.edition.releases = [{ at: 1, status: 'retired' }]
  previous.editions[0]!.sources.definitions = { ...bsdataPin, repository: 'contributor/catalogues' }
  const next = structuredClone(previous)
  next.editions[0]!.sources.definitions!.repository = bsdataPin.repository

  expect(() => validateEditionContinuity(previous, next)).not.toThrow()
})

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

it('preserves preview history when the codex becomes the default', () => {
  const previous = composition()
  const next = composition()
  Object.assign(next.editions[0]!.edition, {
    status: 'released',
    default: true,
    releases: [...edition.releases, { at: 2, status: 'released' }],
  })
  expect(() => validateEditionContinuity(previous, next)).not.toThrow()
})

it('refuses to rewrite a previously published release event', () => {
  const previous = composition()
  const next = composition()
  next.editions[0]!.edition.releases[0]!.at = 2
  expect(() => validateEditionContinuity(previous, next)).toThrow('cannot rewrite published release history')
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

it('refuses to change a published rules slug', () => {
  const previous = composition()
  previous.editions[0]!.edition.slug = 'custodes-codex-2026-10-17'
  const next = structuredClone(previous)
  next.editions[0]!.edition.slug = 'another-slug'
  expect(() => validateEditionContinuity(previous, next)).toThrow('cannot change its published rules slug')
})

it('retains old editions for saved lists', () => {
  expect(() => validateEditionContinuity(composition(), null)).toThrow('retire it instead of deleting it')
})

it('refuses to remove a published edition', () => {
  const next = composition()
  next.editions = []
  expect(() => validateEditionContinuity(composition(), next)).toThrow('retire it instead of deleting it')
})

it('removes a retired edition once every one of its books folds into another', () => {
  const previous = composition()
  previous.editions[0]!.edition = {
    ...previous.editions[0]!.edition,
    id: 'custodes-11e',
    status: 'retired',
    catalogueIds: ['1f19-6509-d906-ca10'],
    releases: [{ at: 1, status: 'retired' }],
  }
  const next = composition()
  next.editions = []
  expect(() => validateEditionContinuity(previous, next)).not.toThrow()
})

it('refuses to remove a published faction from an edition', () => {
  const next = composition()
  next.editions[0]!.edition.catalogueIds = ['another']
  expect(() => validateEditionContinuity(composition(), next)).toThrow('cannot remove published faction identities')
})

it.each(['released', 'retired'] as const)('keeps %s source pins unchanged when a new MFM is published', (status) => {
  const previous = composition()
  previous.editions[0]!.edition.status = status
  previous.editions[0]!.edition.releases = [{ at: 1, status }]
  previous.editions[0]!.sources.definitions = bsdataPin
  const next = structuredClone(previous)
  next.editions[0]!.sources.definitions = { ...bsdataPin, revision: 'a'.repeat(40) }
  expect(() => validateEditionContinuity(previous, next)).toThrow(
    status === 'retired' ? 'is retired; keep its published sources' : 'add a new version for source changes',
  )
})

const mfm = (before: string, after: string) => ({
  previous: new Map([['custodes-codex', before]]),
  next: new Map([['custodes-codex', after]]),
})

it('lets a correction within the same MFM version update a released rules version', () => {
  const previous = composition()
  previous.editions[0]!.edition.status = 'released'
  previous.editions[0]!.edition.releases = [{ at: 1, status: 'released' }]
  previous.editions[0]!.sources.definitions = bsdataPin
  const next = structuredClone(previous)
  next.editions[0]!.sources.definitions = { ...bsdataPin, revision: 'a'.repeat(40) }
  expect(() => validateEditionContinuity(previous, next, mfm('MFM 1.5', 'MFM 1.5'))).not.toThrow()
})

it('needs a new rules version for a new MFM version', () => {
  const previous = composition()
  previous.editions[0]!.edition.status = 'released'
  previous.editions[0]!.edition.releases = [{ at: 1, status: 'released' }]
  previous.editions[0]!.sources.definitions = bsdataPin
  const next = structuredClone(previous)
  next.editions[0]!.sources.definitions = { ...bsdataPin, revision: 'a'.repeat(40) }
  expect(() => validateEditionContinuity(previous, next, mfm('MFM 1.5', 'MFM 1.6'))).toThrow(
    'publishes MFM 1.5; add a new version for MFM 1.6',
  )
})

it('keeps a retired rules version unchanged even within its MFM version', () => {
  const previous = composition()
  previous.editions[0]!.edition.status = 'retired'
  previous.editions[0]!.edition.releases = [{ at: 1, status: 'retired' }]
  previous.editions[0]!.sources.definitions = bsdataPin
  const next = structuredClone(previous)
  next.editions[0]!.sources.definitions = { ...bsdataPin, revision: 'a'.repeat(40) }
  expect(() => validateEditionContinuity(previous, next, mfm('MFM 1.4', 'MFM 1.4'))).toThrow('is retired; keep its published sources')
})

it('keeps inherited released rules unchanged when the root sources change', () => {
  const previous = composition()
  previous.baseSources = { ...catalogueSources, definitions: bsdataPin }
  previous.editions[0]!.edition.status = 'released'
  previous.editions[0]!.edition.releases = [{ at: 1, status: 'released' }]
  const next = structuredClone(previous)
  next.baseSources!.definitions!.revision = 'a'.repeat(40)
  expect(() => validateEditionContinuity(previous, next)).toThrow('add a new version for source changes')
})

it('can publish a new MFM version while retiring the unchanged original', () => {
  const previous = composition()
  previous.editions[0]!.edition.status = 'released'
  previous.editions[0]!.edition.releases = [{ at: 1, status: 'released' }]
  previous.editions[0]!.sources.definitions = bsdataPin
  const next = structuredClone(previous)
  next.editions[0]!.edition.status = 'retired'
  next.editions[0]!.edition.releases.push({ at: 2, status: 'retired' })
  next.editions.push({
    ...structuredClone(previous.editions[0]!),
    edition: { ...previous.editions[0]!.edition, id: 'mfm-1-6', default: true },
    sources: { definitions: { ...bsdataPin, revision: 'a'.repeat(40) } },
  })
  expect(() => validateEditionContinuity(previous, next)).not.toThrow()
})

it("reads each rules version's MFM from the VS Data release it reads", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'edition-mfm-'))
  try {
    fs.mkdirSync(path.join(directory, 'summaries'))
    const release = (id: string, update: string) =>
      fs.writeFileSync(path.join(directory, 'summaries', `${id}.json`), JSON.stringify({ rulesVersion: { edition: '11th', update } }))
    release('mfm-1-7', 'MFM 1.7')
    const folded = { ...edition, id: 'custodes-codex', status: 'retired' as const, releases: [{ at: 1, status: 'retired' as const }] }
    const parsed = catalogueCompositionSchema.parse({
      format: 'praetorium.catalogue-composition.v1',
      overlays: [],
      editions: [
        {
          edition: { ...edition, id: 'mfm-1-7', status: 'released', releases: [{ at: 1, status: 'released' }] },
          sources: {},
          overlays: [],
        },
        { edition: folded, summaries: 'mfm-1-7', sources: {}, overlays: [] },
        { edition: { ...edition, id: 'unreleased' }, sources: {}, overlays: [] },
      ],
    })
    expect(editionMfmVersions(directory, parsed)).toEqual(
      new Map([
        ['mfm-1-7', 'MFM 1.7'],
        ['custodes-codex', 'MFM 1.7'],
      ]),
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

const snapshot = { format: 'praetorium.catalogue-pointer.v1', id: 'a'.repeat(64), archiveSha256: 'b'.repeat(64) }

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
  { sources: { definitions: bsdataPin }, overlays: [] },
  { sources: {}, overlays: [overlay] },
])('refuses edits to an immutable snapshot edition', (overrides) => {
  expect(
    catalogueCompositionSchema.safeParse({
      ...composition(),
      editions: [{ edition, snapshot, ...overrides }],
    }).success,
  ).toBe(false)
})

it('refuses to replace a previously published historical snapshot', () => {
  const previous = composition()
  previous.editions[0]!.snapshot = snapshot as NonNullable<(typeof previous.editions)[number]['snapshot']>
  const next = structuredClone(previous)
  next.editions[0]!.snapshot!.id = 'c'.repeat(64)
  expect(() => validateEditionContinuity(previous, next)).toThrow('cannot replace its immutable snapshot')
})

it('keeps a historical snapshot independent of current source pins', () => {
  const previous = composition()
  previous.baseSources = { ...catalogueSources, definitions: bsdataPin }
  previous.editions[0]!.snapshot = snapshot as NonNullable<(typeof previous.editions)[number]['snapshot']>
  previous.editions[0]!.edition.status = 'retired'
  previous.editions[0]!.edition.releases = [{ at: 1, status: 'retired' }]
  const next = structuredClone(previous)
  next.baseSources!.definitions!.revision = 'a'.repeat(40)
  expect(() => validateEditionContinuity(previous, next)).not.toThrow()
})

/** A snapshot root with an earlier rules version's own data and two releases, and the `catalogue/` configuration beside it. */
function pricedSnapshot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prices-revision-'))
  const directory = path.join(root, 'snapshot')
  const configuration = path.join(root, 'catalogue')
  const write = (file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(value))
  }
  const release = (name: string, points: number) => write(path.join(directory, 'summaries', `${name}.construction.json`), { points })
  const units = (ids: Record<string, string>) =>
    write(path.join(configuration, 'legacy-ids', 'units.json'), { format: 'praetorium.legacy-ids.v1', ids })
  const names = (byId: Record<string, string[]>) =>
    write(path.join(configuration, 'legacy-ids', 'datasheet-names.json'), { format: 'praetorium.legacy-names.v1', names: byId })
  const entryNames = (byId: Record<string, string[]>) =>
    write(path.join(configuration, 'legacy-ids', 'entry-names.json'), {
      format: 'praetorium.legacy-entry-names.v1',
      names: byId,
      models: [],
    })
  /** The guard is scoped for this version; the warden falls back to its bare key. */
  const mapped = { 'custodes-codex~guard': 'custodian-guard', guard: 'custodian-guard', warden: 'custodian-wardens' }
  release('custodes-codex', 100)
  release('mfm-1-6', 200)
  units(mapped)
  names({ guard: ['Custodian Guard'], warden: ['Custodian Wardens'] })
  /** The Auric Mantle is an Enhancement option, named in the entry map. */
  entryNames({ mantle: ['Auric Mantle'] })
  write(path.join(configuration, 'defined-entries.json'), {
    format: 'praetorium.defined-entries.v1',
    versions: { 'custodes-codex': ['guard', 'mantle'] },
  })
  write(path.join(directory, 'editions', 'custodes-codex', 'definitions', 'Custodes.json'), { points: 100 })
  write(path.join(directory, 'editions', 'custodes-codex', 'icons', 'custodes.svg'), 'icon')
  write(path.join(directory, 'translations', 'de.json'), { guard: 'Wache' })
  const entry = composition().editions[0]!
  return {
    revision: () => pricesRevisionOf(directory, entry, configuration),
    directory,
    entryNames,
    mapped,
    names,
    release,
    units,
    write,
  }
}

it("moves a rules version's prices revision with a correction to its own release", () => {
  const { revision, release } = pricedSnapshot()
  const before = revision()
  release('custodes-codex', 110)
  expect(revision()).not.toBe(before)
})

it("moves a rules version's prices revision with a change to its own entry in the frozen unit map", () => {
  const { revision, mapped, units } = pricedSnapshot()
  const before = revision()
  units({ ...mapped, 'custodes-codex~guard': 'allarus-custodians' })
  expect(revision()).not.toBe(before)
})

it("moves a rules version's prices revision with a correction to a bare key it falls back to", () => {
  const { revision, mapped, units } = pricedSnapshot()
  const before = revision()
  units({ ...mapped, warden: 'custodian-guard' })
  expect(revision()).not.toBe(before)
})

it("keeps a rules version's prices revision through a correction to a bare key its own key overrides", () => {
  const { revision, mapped, units } = pricedSnapshot()
  const before = revision()
  units({ ...mapped, guard: 'allarus-custodians' })
  expect(revision()).toBe(before)
})

it.each(['datasheet', 'Enhancement option'])(
  "moves a rules version's prices revision with a new frozen name for a %s it defines",
  (kind) => {
    const { revision, entryNames, names } = pricedSnapshot()
    const before = revision()
    if (kind === 'datasheet') names({ guard: ['Custodian Guard', 'Custodian Guard Squad'], warden: ['Custodian Wardens'] })
    else entryNames({ mantle: ['Auric Mantle', 'Mantle of Auric'] })
    expect(revision()).not.toBe(before)
  },
)

it("keeps a rules version's prices revision through an icons, translations or other version's change", () => {
  const { revision, directory, mapped, names, release, units, write } = pricedSnapshot()
  const before = revision()
  release('mfm-1-6', 210)
  units({ ...mapped, 'mfm-1-6~guard': 'allarus-custodians' })
  // The warden is no entry this version defines, and another version's spelling of the guard is its own.
  names({ guard: ['Custodian Guard'], 'mfm-1-6~guard': ['Guard Squad'], warden: ['Wardens'] })
  write(path.join(directory, 'editions', 'custodes-codex', 'icons', 'custodes.svg'), 'new icon')
  write(path.join(directory, 'translations', 'de.json'), { guard: 'Garde' })
  expect(revision()).toBe(before)
})
