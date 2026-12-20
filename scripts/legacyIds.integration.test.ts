import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import bsdataRecords from '../catalogue/legacy-ids/bsdata-records.json' with { type: 'json' }
import missions from '../catalogue/legacy-ids/missions.json' with { type: 'json' }
import stratagems from '../catalogue/legacy-ids/stratagems.json' with { type: 'json' }
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import books from '../catalogue/legacy-ids/books.json' with { type: 'json' }
import units from '../catalogue/legacy-ids/units.json' with { type: 'json' }
import sources from '../catalogue/sources.json' with { type: 'json' }
import detachments from '../catalogue/legacy-ids/detachments.json' with { type: 'json' }
import enhancements from '../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import rawModels from '../catalogue/legacy-ids/models.json' with { type: 'json' }
import rawOptions from '../catalogue/legacy-ids/options.json' with { type: 'json' }
import { legacyModelsSchema, legacyOptionsSchema } from '../src/core/legacyIds'
import { type DefinitionKind, type VsDataDefinitions, vsDataConstructionSchema, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { idsIn } from '../src/shared/vsDataPoints'
import { ownUnitInBook } from './lib/bookUnits'
import { collisionVersions, taggedCollisions } from './lib/taggedCollisions'
import { readVsDataRelease } from '../src/server/vsDataSummaries'
import { definedEntries, legacyImportIds, namedByVsLoaders } from '../src/server/legacyNames'
import { frozenNameIn } from '../src/server/vsDataPoints'
import { nameOf } from '../src/core/catalogue'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'
/**
 * Stratagems no pinned release types: ones only rules versions before MFM 1.7 printed, and New Orders, which VS Data's
 * rules-mfm-1-7-v0.1.1 retires. A battle that used one reads its frozen rules.
 */
const RETIRED_STRATAGEMS = new Set([
  'adeptus-custodes.auric-champions.earning-of-a-name',
  'adeptus-custodes.auric-champions.shoulder-the-mantle',
  'adeptus-custodes.auric-champions.slayer-of-champions',
  'adeptus-custodes.auric-champions.superhuman-reserves',
  'adeptus-custodes.auric-champions.the-emperors-auspice',
  'adeptus-custodes.auric-champions.vigil-unending',
  'adeptus-custodes.lions-of-the-emperor.defiant-to-the-last',
  'adeptus-custodes.lions-of-the-emperor.gilded-champion',
  'adeptus-custodes.lions-of-the-emperor.manoeuvre-and-fire',
  'adeptus-custodes.lions-of-the-emperor.peerless-warrior',
  'adeptus-custodes.lions-of-the-emperor.swift-as-the-eagle',
  'adeptus-custodes.might-of-the-moritoi.flawless-construction',
  'adeptus-custodes.might-of-the-moritoi.prioritised-eradication',
  'adeptus-custodes.might-of-the-moritoi.unstoppable-advance',
  'adeptus-custodes.null-maiden-vigil.desperations-price',
  'adeptus-custodes.null-maiden-vigil.psychic-abominations',
  'adeptus-custodes.null-maiden-vigil.witch-hunters',
  'adeptus-custodes.shield-host.arcane-genetic-alchemy',
  'adeptus-custodes.shield-host.archeotech-munitions',
  'adeptus-custodes.shield-host.avenge-the-fallen',
  'adeptus-custodes.shield-host.multipotentiality',
  'adeptus-custodes.shield-host.unwavering-sentinels',
  'adeptus-custodes.shield-host.vigilance-eternal',
  'adeptus-custodes.silent-hunters.deathsong-scythes',
  'adeptus-custodes.silent-hunters.synchronised-inferno',
  'adeptus-custodes.silent-hunters.umbral-prosecution',
  'adeptus-custodes.solar-spearhead.emperors-vengeance',
  'adeptus-custodes.solar-spearhead.flawless-construction',
  'adeptus-custodes.solar-spearhead.punishment-inescapable',
  'adeptus-custodes.solar-spearhead.relentless-persecution',
  'adeptus-custodes.solar-spearhead.unstoppable',
  'adeptus-custodes.solar-spearhead.wrathful-advance',
  'adeptus-custodes.talons-of-the-emperor.emperors-executioners',
  'adeptus-custodes.talons-of-the-emperor.empyric-severance',
  'adeptus-custodes.talons-of-the-emperor.hunt-as-one',
  'adeptus-custodes.talons-of-the-emperor.shield-of-honour',
  'adeptus-custodes.talons-of-the-emperor.taloned-pincer',
  'adeptus-custodes.talons-of-the-emperor.talons-interlocked',
  'adeptus-custodes.tharanatoi-hammerblow.electroexorcist-saturation',
  'adeptus-custodes.tharanatoi-hammerblow.hardened-resolve',
  'adeptus-custodes.tharanatoi-hammerblow.unleash-the-lions',
  'core.new-orders',
  'drukhari.exhibition-of-slaughter.acrobatic-display',
  'drukhari.tools-of-torment.salting-the-wound',
  'tyranids.crusher-stampede.massive-impact',
])
const releases = () =>
  fs
    .readdirSync(path.join(source, 'summaries'))
    .flatMap((file) => [readVsDataRelease(source, path.basename(file, '.json'))].filter((release) => release !== null))

// A test that reads a release or construction file cold takes a cold-load budget: the 30s default can run out on CI.
describe.skipIf(!fs.existsSync(path.join(source, 'summaries')))('frozen Game Datacards IDs', () => {
  it('lead every saved mission card, battlefield and twist to the current pack', { timeout: 180_000 }, () => {
    const pack = readVsDataRelease(source)!.missionPacks.flatMap((entry) => [
      ...entry.primaries,
      ...entry.secondaries,
      ...entry.deployments,
      ...entry.layouts,
      ...entry.twists,
    ])
    const members = new Set(pack.map((member) => member.id))
    expect(Object.values(missions.ids).filter((id) => !members.has(id))).toEqual([])
  })

  it('lead every saved Stratagem to one a pinned release types', { timeout: 180_000 }, () => {
    const typed = new Set(releases().flatMap((release) => release.stratagems.map((stratagem) => stratagem.id)))
    expect(Object.values(stratagems.ids).filter((id) => !typed.has(id) && !RETIRED_STRATAGEMS.has(id))).toEqual([])
  })

  it('lead every per-datasheet BSData entry to a record its rules version summarizes', { timeout: 180_000 }, () => {
    const carried = new Set(readCatalogueComposition(source)!.editions.map((entry) => entry.edition.id))
    const summarized = new Map<string, Set<string>>()
    const missing = Object.entries(bsdataRecords.ids).filter(([key, record]) => {
      if (record === null) return false
      const edition = key.includes('~') ? key.slice(0, key.indexOf('~')) : ''
      // A key of a rules version that folded into another names a record of a release no longer pinned.
      if (edition && !carried.has(edition)) return false
      if (!summarized.has(edition))
        summarized.set(edition, new Set(readVsDataRelease(source, edition || undefined)!.records.map((held) => `${held.kind}:${held.id}`)))
      return !summarized.get(edition)!.has(record)
    })
    expect(missing).toEqual([])
  })
})

// CI always has a snapshot, so there a missing one fails these instead of skipping them.
describe.skipIf(!process.env.CI && !fs.existsSync(path.join(source, 'summaries')))(
  'frozen BSData datasheet IDs in every rules version',
  () => {
    it('have the construction file of every rules version catalogue/sources.json pins', () => {
      const pinned = [sources.summaries, ...sources.summaries.earlier].map(({ asset }) => /^vs-data-(.+)-rule-summaries-/.exec(asset)![1]!)
      expect(pinned.filter((version) => !fs.existsSync(path.join(source, 'summaries', `${version}.construction.json`)))).toEqual([])
    })

    describe('read as the collision rule allows', () => {
      let read: ReturnType<typeof taggedCollisions> | undefined
      const ruled = () => (read ??= taggedCollisions(units.ids, collisionVersions(source)))

      it('never read a Legends or Crucible datasheet as the unit an untagged datasheet reads as', { timeout: 300_000 }, () => {
        expect(ruled().collisions.map(({ version, key, name, unit }) => `${version ?? 'current'} ${key} ${name}: ${unit}`)).toEqual([])
      })

      it('leave only the known keys no datasheet of their rules version is named for', { timeout: 300_000 }, () => {
        // In MFM 1.7: the 85 profile keys only rules versions before MFM 1.6 named, and the key of the VS-only Captain on
        // Bike [Legends], which no BSData datasheet is.
        expect(ruled().unnamed).toHaveLength(86)
      })
    })
  },
)

describe.skipIf(!fs.existsSync(path.join(source, 'summaries')))('frozen BSData datasheet IDs', () => {
  it('read every datasheet as the unit its rules version’s release aliases it on', { timeout: 180_000 }, () => {
    const disagreements = fs
      .readdirSync(path.join(source, 'summaries'))
      .filter((file) => file.endsWith('.construction.json'))
      .flatMap((file) => {
        const edition = path.basename(file, '.construction.json')
        const summaries = JSON.parse(fs.readFileSync(path.join(source, 'summaries', `${edition}.json`), 'utf8')) as {
          entries: Record<string, string[] | undefined>
        }
        const definitions = vsDataDefinitions(
          vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(path.join(source, 'summaries', file), 'utf8'))),
        )
        const aliased = new Map(
          Object.entries(summaries.entries).flatMap(([key, aliases]) =>
            key.startsWith('unit:')
              ? (aliases ?? []).flatMap((alias) =>
                  alias.startsWith('bsdata.')
                    ? [[alias.slice('bsdata.'.length).replaceAll('.', '-'), key.slice('unit:'.length)] as const]
                    : [],
                )
              : [],
          ),
        )
        // A version's own key reads first, then the bare one, as its lists do; a retired unit reads as its replacement.
        return [...idsIn(units.ids, edition)].flatMap(([entry, unit]) => {
          const wanted = aliased.get(entry)
          return wanted && definitions.current(wanted) !== unit ? [`${edition} ${entry}: ${unit}, aliased on ${wanted}`] : []
        })
      })
    expect(disagreements).toEqual([])
  })

  it('give every implied allegiance as one its unit must take in each rules version', { timeout: 180_000 }, () => {
    const base = readCatalogueComposition(source)!.editions.find((entry) => entry.base)!.edition.id
    const wrong = fs
      .readdirSync(path.join(source, 'summaries'))
      .filter((file) => file.endsWith('.construction.json'))
      .flatMap((file) => {
        const edition = path.basename(file, '.construction.json')
        const definitions = vsDataDefinitions(
          vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(path.join(source, 'summaries', file), 'utf8'))),
        )
        // A version's own key reads first, then the bare one, as its lists do.
        const read = edition === base ? null : edition
        const unitOf = idsIn(units.ids, read)
        return [...idsIn(units.allegiances, read)].flatMap(([entry, allegiance]) => {
          const offers = definitions.get('unit', unitOf.get(entry) ?? '')?.data.allegiances ?? []
          return offers.some((offer) => offer.required && !offer.detachment && offer.choices.includes(allegiance))
            ? []
            : [`${edition} ${entry}: ${allegiance}`]
        })
      })
    expect(wrong).toEqual([])
  })

  it(
    'read a datasheet under a book only as a unit an ally entry offers that book’s faction, as that faction’s own unit of its name, or as its own unit',
    { timeout: 180_000 },
    () => {
      const base = readCatalogueComposition(source)!.editions.find((entry) => entry.base)!.edition.id
      const wrong = fs
        .readdirSync(path.join(source, 'summaries'))
        .filter((file) => file.endsWith('.construction.json'))
        .flatMap((file) => {
          const edition = path.basename(file, '.construction.json')
          const definitions = vsDataDefinitions(
            vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(path.join(source, 'summaries', file), 'utf8'))),
          )
          const read = edition === base ? null : edition
          const factionOf = idsIn(books.ids, read)
          const unitOf = idsIn(units.ids, read)
          return [...unitOf].flatMap(([key, unit]) => {
            // A rules version that reads the datasheet as its own unit in the book says so under its own book key.
            if (!key.includes('/') || unitOf.get(key.slice(key.indexOf('/') + 1)) === unit) return []
            const bookFaction = factionOf.get(key.slice(0, key.indexOf('/'))) ?? ''
            const faction = definitions.get('faction', bookFaction)
            // A datasheet the book links from another faction's catalogue reads as the unit `ownUnitInBook` gives it: the
            // book faction's own unit of its name, as the Deathwatch book's Watch Master does.
            const own = unitOf.get(key.slice(key.indexOf('/') + 1))
            const ownDefinition = own ? definitions.get('unit', own) : undefined
            if (
              ownDefinition &&
              ownUnitInBook(
                { faction: bookFaction, parent: faction?.data.parent },
                {
                  id: ownDefinition.id,
                  name: ownDefinition.name,
                  legends: ownDefinition.data.legends,
                  crucible: ownDefinition.data.crucible,
                },
                definitions.all('unit'),
              ) === unit
            )
              return []
            return faction?.data.allies?.some((ally) => ally.units.includes(unit)) ? [] : [`${edition} ${key}: ${unit}`]
          })
        })
      expect(wrong).toEqual([])
    },
  )
})

describe.skipIf(!fs.existsSync(path.join(source, 'summaries')))('frozen VS Data IDs', () => {
  const constructions = new Map<string, VsDataDefinitions | null>()
  const releaseOf = (edition: string) => {
    const file = path.join(source, 'summaries', `${edition}.construction.json`)
    if (!constructions.has(edition))
      constructions.set(
        edition,
        fs.existsSync(file) ? vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))) : null,
      )
    return constructions.get(edition)!
  }
  // A saved unit reads as the one its retirement names, as `vsPointsIndex` reads it.
  const resolves = (definitions: VsDataDefinitions | null, kind: DefinitionKind, id: string) => {
    const read = kind === 'unit' ? (definitions?.current(id) ?? id) : id
    return definitions?.get(kind, read) !== undefined && !definitions.unavailable.has(read)
  }
  // A key names its rules version as `<rules version>~<ID>`, else it is the base's; one of a version that folded into
  // another names an ID of a release no longer pinned.
  const unresolved = (map: string, kind: DefinitionKind, ids: Readonly<Record<string, string>>) => {
    const editions = readCatalogueComposition(source)!.editions
    const base = editions.find((entry) => entry.base)!.edition.id
    const carried = new Set(editions.map((entry) => entry.edition.id))
    return Object.entries(ids).flatMap(([key, id]) => {
      const edition = key.includes('~') ? key.slice(0, key.indexOf('~')) : base
      return !carried.has(edition) || resolves(releaseOf(edition), kind, id) ? [] : [`${map} ${key}: ${id}`]
    })
  }

  it('lead every saved book to a faction its rules version defines', { timeout: 180_000 }, () => {
    expect(unresolved('books', 'faction', books.ids)).toEqual([])
  })

  it(
    'lead every saved datasheet, under its book or alone, to a unit its rules version defines or retires it to',
    { timeout: 180_000 },
    () => {
      expect(unresolved('units', 'unit', units.ids)).toEqual([])
    },
  )

  // Base sizes and import names read a datasheet's unit as frozen, so one the release retires reads as no unit there.
  it('read every datasheet of the current rules version as its retired unit’s single replacement', { timeout: 180_000 }, () => {
    const definitions = releaseOf(readCatalogueComposition(source)!.editions.find((entry) => entry.base)!.edition.id)
    const retired = [...idsIn(units.ids, null)].filter(([, unit]) => definitions.current(unit) !== unit)
    expect(retired.map(([key, unit]) => `${key}: ${unit}, replaced by ${definitions.current(unit)}`)).toEqual([])
  })

  it('lead every saved Detachment to one its rules version defines', { timeout: 180_000 }, () => {
    expect(unresolved('detachments', 'detachment', detachments.ids)).toEqual([])
  })

  it('lead every saved Enhancement to one its rules version defines', { timeout: 180_000 }, () => {
    expect(unresolved('enhancements', 'enhancement', enhancements.ids)).toEqual([])
  })

  it('lead every saved choice, set and slot to selections the current rules version defines and offers', { timeout: 180_000 }, () => {
    const definitions = releaseOf(readCatalogueComposition(source)!.editions.find((entry) => entry.base)!.edition.id)
    const wrong = Object.entries(legacyOptionsSchema.parse(rawOptions).units).flatMap(([key, entry]) => {
      // A group read whole names its selections in its sets' rows and its slots.
      const rows = Object.values(entry.sets ?? {}).flatMap((sets) => sets.map(({ options }) => ({ options })))
      const slotted = Object.values(entry.slots ?? {}).flatMap((slots) =>
        slots.flatMap(({ option, takes }): [DefinitionKind, string][] => [
          ['roster-option', option],
          ...Object.values(takes).map((id): [DefinitionKind, string] => ['wargear', id]),
        ]),
      )
      const named = [entry.base, ...Object.values(entry.choices), ...rows].flatMap((choice): [DefinitionKind, string][] => {
        if (!choice || choice === 'unmatched') return []
        if ('allegiance' in choice) return [['allegiance', choice.allegiance]]
        return Object.entries(choice.options).flatMap(([option, wargear]): [DefinitionKind, string][] => [
          ['roster-option', option],
          ...Object.keys(wargear).map((id): [DefinitionKind, string] => ['wargear', id]),
        ])
      })
      const undefinedIds = [['unit', entry.unit] satisfies [DefinitionKind, string], ...named, ...slotted].flatMap(([kind, id]) =>
        resolves(definitions, kind, id) ? [] : [`options ${key}: ${kind} ${id}`],
      )
      // A release can move a choice to another option and keep both defined, as v0.1.5 moved the Votann characters'
      // Autoch-pattern bolter out of Pistols, so each selection must also name a choice its option still offers.
      const selections = [entry.base, ...Object.values(entry.choices), ...rows].flatMap((choice): (readonly [string, string])[] =>
        !choice || choice === 'unmatched' || 'allegiance' in choice
          ? []
          : Object.entries(choice.options).flatMap(([option, wargear]) => Object.keys(wargear).map((id) => [option, id] as const)),
      )
      const taken = Object.values(entry.slots ?? {}).flatMap((slots) =>
        slots.flatMap(({ option, takes }) => Object.values(takes).map((id) => [option, id] as const)),
      )
      const notOffered = [...selections, ...taken].flatMap(([option, id]) => {
        const offered = definitions?.get('roster-option', option)?.data.choices
        return !offered || offered.includes(id) ? [] : [`options ${key}: roster-option ${option} offers no ${id}`]
      })
      return [...undefinedIds, ...notOffered]
    })
    expect(wrong).toEqual([])
  })

  it("place every frozen model kind on a model of its datasheet's unit in the current rules version", { timeout: 180_000 }, () => {
    const definitions = releaseOf(readCatalogueComposition(source)!.editions.find((entry) => entry.base)!.edition.id)
    const choices = legacyOptionsSchema.parse(rawOptions).units
    const wrong = Object.entries(legacyModelsSchema.parse(rawModels).units).flatMap(([key, entry]) => [
      ...(choices[key]?.unit === entry.unit ? [] : [`models ${key}: unit ${entry.unit}, options.json ${choices[key]?.unit}`]),
      ...Object.entries(entry.models).flatMap(([kind, model]) =>
        definitions?.get('model', model)?.data.unit === entry.unit ? [] : [`models ${key}/${kind}: ${model}`],
      ),
    ])
    expect(wrong).toEqual([])
  })
})

describe.skipIf(!fs.existsSync(path.join(source, 'summaries')))('frozen BSData names', () => {
  // Imports read a book, datasheet or Detachment only by the names frozen for its ID (`scripts/freezeImportNames.ts`).
  it('name every book, datasheet and Detachment of the current rules version', { timeout: 180_000 }, () => {
    const { catalogue } = sharedSnapshot(source)
    const unnamed = [
      ...[...catalogue.index.catalogues.keys()].filter((id) => !legacyImportIds.bookNames.has(id)),
      ...catalogue.factions.flatMap(({ id }) =>
        [...(catalogue.index.datasheets.get(id) ?? [])].filter((entry) => !legacyImportIds.datasheetNames.has(entry)),
      ),
      ...[...catalogue.detachments.values()].flatMap(({ options }) =>
        options.filter((option) => !legacyImportIds.detachmentNames.has(option.id)).map((option) => option.id),
      ),
    ]
    expect([...new Set(unnamed)]).toEqual([])
  })

  it('list every datasheet and Enhancement option of the current rules version VS Data names', { timeout: 180_000 }, () => {
    const { catalogue } = sharedSnapshot(source)
    const base = readCatalogueComposition(source)?.editions.find((entry) => entry.base)?.edition.id ?? ''
    const listed = [...(definedEntries.get(base) ?? [])]
    expect(listed).toEqual([...namedByVsLoaders].filter((id) => catalogue.index.definitions.has(id)).toSorted())
  })

  // Enhancement prices and attachment hosts match by these names, so a rename the freeze hasn't caught breaks them unseen.
  it('spell every listed entry of the current rules version as its catalogue does', { timeout: 180_000 }, () => {
    const { catalogue } = sharedSnapshot(source)
    const base = readCatalogueComposition(source)?.editions.find((entry) => entry.base)?.edition.id
    const name = frozenNameIn(base)
    const { definitions } = catalogue.index
    const respelled = [...(definedEntries.get(base ?? '') ?? [])].filter((id) => name(id) !== nameOf(definitions.get(id)!, definitions))
    expect(respelled, 'refreeze with `pnpm exec tsx scripts/freezeImportNames.ts <catalogue directory>`').toEqual([])
  })

  // A New Recruit share link names every entry by its ID, read only through the frozen names, so one a catalogue patch adds
  // reads as unknown there until it is frozen.
  it('name every entry of the current rules version', { timeout: 180_000 }, () => {
    const { catalogue } = sharedSnapshot(source)
    const unnamed = [...catalogue.index.definitions.keys()].filter(
      (id) => !legacyImportIds.datasheetNames.has(id) && !legacyImportIds.entryNames.has(id),
    )
    expect(unnamed, 'freeze their names with `pnpm exec tsx scripts/freezeImportNames.ts <catalogue directory>`').toEqual([])
  })

  it('list the defined entries of every rules version the snapshot carries', () => {
    const versions = readCatalogueComposition(source)?.editions.map((entry) => entry.edition.id) ?? []
    expect(versions.filter((version) => !definedEntries.get(version)?.size)).toEqual([])
  })
})
