import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { constructionPart, encodeOfflinePart, referenceParts, sharedEdition, unofferedFactionQueries } from './offlineReferenceBundle'
import type { CatalogueFile } from '../../src/core/catalogue'
import { catalogueEditionSchema, editionCatalogueId } from '../../src/core/catalogueEdition'
import type { RosterPick } from '../../src/core/roster'
import { decodeReferencePart, isConstructionData, joinSlices } from '../../src/contracts/offlineReference'
import { buildConstruction, constructionSource, loadConstructionData } from '../../src/client/offline/constructionSource'
import { packRuntimeData } from '../../src/contracts/runtimeData'
import { bookOf, system } from '../../src/server/catalogue.fixtures'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { gladiusList, gladiusTaskForce, intercessorSquad, spaceMarines, vsOnlySnapshot } from '../../src/server/vsOnly.fixtures'
import { bookIdsOf, type LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../../src/shared/pricing'
import { vsFirstPickOf } from '../../src/shared/vsDataPicks'
import { detachmentReference } from '../../src/shared/detachmentReference'
import type { LoadedRules } from '../../src/shared/rules'
import { offlineRoster } from '../../src/client/offline/offlineRoster.fixtures'

it('holds the Detachment details of a faction no offered faction carries under its plain ID, as the service answers them', () => {
  const loaded = bookOf({
    // A datasheet makes the book a faction, whose Detachments have pages.
    selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }],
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

it('publishes a rules version’s units too big for one part as numbered parts a device joins in order', () => {
  const unit = (at: number) => [`entry-${at}`, { id: `unit-${at}`, note: `${at} `.repeat(400) }] as const
  const answer = { units: Object.fromEntries(Array.from({ length: 4_000 }, (_, at) => unit(at))), abilities: {}, aliases: {} }
  const parts = referenceParts('rule-units:current', [{ key: ['rule-units', null], data: answer }])
  const read = parts.map(([, queries]) => {
    // Encoding at a part's own limit refuses any slice above it.
    encodeOfflinePart(queries)
    return (published(queries) as typeof queries)[0]!.data
  })
  expect(parts.map(([name]) => name)).toEqual([
    'rule-units:current/0',
    'rule-units:current/1',
    'rule-units:current/2',
    'rule-units:current/3',
  ])
  expect(JSON.stringify(joinSlices(read))).toBe(JSON.stringify(answer))
  expect(referenceParts('faction', [{ key: ['faction', 'necrons'], data: {} }]).map(([name]) => name)).toEqual(['faction'])
})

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

describe('a rules version with no BSData tree', () => {
  const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
  const captain = 'space-marines.captain-in-gravis-armour'
  /** The saved datasheet entry the frozen maps read as the Captain. */
  const captainEntry = '152d-fdb1-dfcd-2251'
  /** No rule the construction part reads: its rules travel as they are. */
  const rules = {} as LoadedRules
  /** The seed with a Captain in Gravis Armour, priced as the release prices it, who leads the Intercessor Squad. */
  const ledSquad = () =>
    vsOnlySnapshot({
      definitions: {
        unit: {
          [captain]: record('Captain in Gravis Armour', {
            faction: spaceMarines.faction,
            coreAbilities: [],
            factionKeywords: ['ADEPTUS ASTARTES'],
            keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
            sizes: [1],
          }),
        },
        model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
        attachment: { [captain]: record('Captain in Gravis Armour', { unit: captain, leads: [intercessorSquad.unit] }) },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [{ id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] }],
        },
      ],
    })

  /** A list of the squad and two Captains, the first, the Warlord, attached to the unit at `attachedTo`, priced and checked. */
  const priced = (catalogue: LoadedCatalogue, attachedTo: number) => {
    const pick = (entryId: string) => vsFirstPickOf(catalogue, gladiusList, entryId)!
    const units: RosterPick[] = [
      { entryId: intercessorSquad.entryId, vs: pick(intercessorSquad.entryId) },
      { entryId: captainEntry, vs: { ...pick(captainEntry), warlord: `${captain}.captain` }, attachedTo },
      { entryId: captainEntry, vs: pick(captainEntry) },
    ]
    const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units }
    const { points, errors } = calculateRosterPrice(list, catalogue, null)!
    return { points, problems: errors.map((error) => `${error.entryName}: ${error.message}`) }
  }

  it('downloads it from VS Data alone, which a device prices as the service does, a Leader attached to its host included', () => {
    const directory = ledSquad()
    try {
      const served = loadCatalogue(directory)!
      const part = constructionPart(served, rules)
      expect(part.files.filter((file) => file.catalogue)).toEqual([])
      const device = buildConstruction(part).catalogue
      const answers = (catalogue: LoadedCatalogue) => ({ led: priced(catalogue, 0), onCaptain: priced(catalogue, 2) })
      expect(answers(device)).toEqual({
        // The Captain leads the squad, and joins no other Captain.
        led: { points: 265, problems: [] },
        onCaptain: { points: 265, problems: ['Captain in Gravis Armour: cannot be attached to Captain in Gravis Armour'] },
      })
      expect(answers(device)).toEqual(answers(served))
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })

  it('reads a download saved with BSData’s tree from VS Data alone, as the service reads its snapshot', () => {
    const directory = vsOnlySnapshot()
    try {
      const served = loadCatalogue(directory)!
      // As a download published before the catalogue went carries it: the tree's book beside the same VS Data.
      const book = {
        id: spaceMarines.catalogueId,
        name: 'Imperium - Adeptus Astartes',
        selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' as const }],
      }
      const saved = { ...constructionPart(served, rules), version: 1 as const, files: [system, { catalogue: book }] }
      const device = buildConstruction(saved).catalogue
      expect({ factions: device.factions, detachments: [...device.detachments] }).toEqual({
        factions: served.factions,
        detachments: [...served.detachments],
      })
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })

  it('downloads another of its rules versions with no tree under that version’s own book IDs, as the service serves it', () => {
    const directory = vsOnlySnapshot()
    try {
      const own = readCatalogueComposition(directory)!.editions.find((entry) => entry.base)!.edition
      const served = loadCatalogue(directory, own, { snapshotDirectory: directory })!
      const part = constructionPart(served, rules)
      // A release from before refuses it, as it would build no Detachments for the version's own books.
      expect(part.version).not.toBe(1)
      expect(isConstructionData(part)).toBe(true)
      const device = buildConstruction(part).catalogue
      const book = editionCatalogueId(own.id, spaceMarines.catalogueId)
      expect(bookIdsOf(device).has(book)).toBe(true)
      expect(device.detachments.get(book)?.options.map((option) => option.id)).toEqual([gladiusTaskForce.detachmentId])
      expect({ factions: device.factions, detachments: [...device.detachments] }).toEqual({
        factions: served.factions,
        detachments: [...served.detachments],
      })
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })
})
