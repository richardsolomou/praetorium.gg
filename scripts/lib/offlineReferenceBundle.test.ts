import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import {
  constructionFilesForEdition,
  deviceRoster,
  encodeOfflinePart,
  sharedEdition,
  unofferedFactionQueries,
} from './offlineReferenceBundle'
import type { CatalogueFile } from '../../src/core/catalogue'
import { catalogueEditionSchema } from '../../src/core/catalogueEdition'
import { decodeReferencePart, isConstructionData } from '../../src/contracts/offlineReference'
import { constructionSource, loadConstructionData } from '../../src/client/offline/constructionSource'
import { packRuntimeData } from '../../src/contracts/runtimeData'
import { bookOf } from '../../src/server/catalogue.fixtures'
import { detachmentReference } from '../../src/shared/detachmentReference'
import type { LoadedRules } from '../../src/shared/rules'
import { offlineRoster } from '../../src/client/offline/offlineRoster.fixtures'

const edition = catalogueEditionSchema.parse({
  id: 'preview',
  name: 'Preview',
  status: 'preview',
  catalogueIds: ['army'],
  releases: [{ at: 1, status: 'preview' }],
})
const files: CatalogueFile[] = [
  { catalogue: { id: 'army', name: 'Army', gameSystemId: 'system', catalogueLinks: [{ targetId: 'allies' }] } },
  { catalogue: { id: 'allies', name: 'Allies', catalogueLinks: [{ targetId: 'library' }] } },
  { catalogue: { id: 'library', name: 'Library', library: true, catalogueLinks: [{ targetId: 'army' }] } },
  { gameSystem: { id: 'system', name: 'System' } },
  { catalogue: { id: 'unrelated', name: 'Unrelated' } },
]

it('includes the selected army, transitive imports and system without unrelated armies', () => {
  expect(constructionFilesForEdition(files, edition)).toEqual(files.slice(0, 4))
})

it('keeps the complete base construction catalogue', () => {
  expect(constructionFilesForEdition(files)).toEqual(files)
})

it('holds the Detachment details of a faction no offered faction carries under its plain ID, as the service answers them', () => {
  const loaded = bookOf({
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [{ id: 'armoured-infantry', name: 'Armoured Infantry', type: 'upgrade', rules: [] }],
          },
        ],
      },
    ],
  })
  const detail = {
    id: 'armoured-infantry',
    name: 'Armoured Infantry',
    points: 2,
    dispositions: [],
    rules: [{ name: 'Squadron Command', description: 'Card command.' }],
    enhancements: [],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map([
      ['test-catalogue', new Map([['armoured-infantry', { enhancements: 0, upgrades: 0, stratagems: 0, points: 2, dispositions: [] }]])],
    ]),
    detachmentDetails: new Map([['test-catalogue', new Map([['armoured-infantry', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  // A Detachment another faction's reference page publishes is held under the list's faction too.
  const routed = { slug: 'armoured-infantry', referenceRoute: { catalogueId: 'another-faction' } }
  const factions = [
    { id: 'current~cat', detachments: [routed] },
    { id: 'cat', detachments: [routed, { slug: 'unreleased' }] },
  ]
  const queries = unofferedFactionQueries(
    factions,
    new Set(['current~cat']),
    { catalogueFor: () => loaded, rulesFor: () => rules },
    (faction) => faction.id,
  )
  // What the service answers for `detachment-detail/cat/armoured-infantry`.
  const answered = detachmentReference(loaded, rules, 'cat', 'armoured-infantry')
  expect(answered).toBeTruthy()
  expect(queries).toEqual([
    { key: ['faction', 'cat'], data: 'cat' },
    { key: ['detachment-detail', 'cat', 'armoured-infantry'], data: answered },
  ])
})

it('refuses a version whose transitive import is missing', () => {
  expect(() =>
    constructionFilesForEdition(
      files.filter((file) => file.catalogue?.id !== 'library'),
      edition,
    ),
  ).toThrow('missing catalogue library')
})
it('holds each distinct VS Data record facts once in a download', () => {
  const linked = { combat: null, linkedWeapon: true as const }
  const vsRoster = { books: {}, detachments: {}, units: {}, enhancements: {}, facts: { 'ability:a': linked, 'ability:b': linked } }
  expect(JSON.stringify(packRuntimeData(deviceRoster({ vsRoster } as never))).match(/linkedWeapon/g)).toHaveLength(1)
})

it('uses the published Unix gzip header on every build platform', () => {
  expect(encodeOfflinePart([]).compressed[9]).toBe(3)
})

it('refuses a part larger than a device should decode at once', () => {
  expect(() => encodeOfflinePart('x'.repeat(2_000), 1_000)).toThrow('size limit')
})

it('names a part by its content', () => {
  const part = [{ key: ['rule-section', 'core', 'moving'], data: 'Move six inches' }]
  expect([
    encodeOfflinePart(part).revision === encodeOfflinePart(part).revision,
    encodeOfflinePart([]).revision === encodeOfflinePart(part).revision,
  ]).toEqual([true, false])
})

/** A part as a device decodes it after download. */
const published = (value: unknown) => decodeReferencePart(gunzipSync(encodeOfflinePart(value, Infinity).compressed).toString())

it('restores another rules version’s construction data from its own part and the current rules’ parts', async () => {
  const description = 'Each model in this unit is equipped with a boltgun and close combat weapon. '.repeat(10)
  const base = {
    version: 1 as const,
    revision: 'base',
    files,
    datacards: packRuntimeData(new Map([['army', 'Released']])),
    mfm: null,
    vsRoster: packRuntimeData(offlineRoster()),
    rules: { common: [description] },
  }
  const selected = {
    ...base,
    files: files.slice(0, 4),
    revision: 'preview',
    edition,
    datacards: packRuntimeData(new Map([['army', 'Preview']])),
    rules: { common: [description, description] },
  }
  const { rules, ...catalogue } = base
  const parts: Record<string, unknown> = {
    catalogue: published({ ...catalogue, editions: [] }),
    rules: published({ revision: base.revision, rules }),
    preview: published(sharedEdition(selected, base)),
  }
  const data = await loadConstructionData(
    { catalogue: 'catalogue', rules: 'rules', editions: { preview: 'preview' } },
    'preview~army',
    async (asset) => parts[asset],
  )
  expect({ shared: JSON.stringify(parts.preview).includes('$praetoriumBase'), restored: constructionSource(data, 'preview~army') }).toEqual(
    {
      shared: true,
      restored: selected,
    },
  )
})

it.each([null, 1, 'invalid', { base: false }, { base: true, version: 1, revision: 'current', edition: {} }])(
  'refuses a malformed edition %j without throwing',
  (invalid) => {
    expect(
      isConstructionData({ version: 1, revision: 'base', files, datacards: {}, mfm: null, rules: {}, editions: [invalid as never] }),
    ).toBe(false)
  },
)
