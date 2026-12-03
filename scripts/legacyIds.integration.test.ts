import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import bsdataRecords from '../catalogue/legacy-ids/bsdata-records.json' with { type: 'json' }
import missions from '../catalogue/legacy-ids/missions.json' with { type: 'json' }
import stratagems from '../catalogue/legacy-ids/stratagems.json' with { type: 'json' }
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import books from '../catalogue/legacy-ids/books.json' with { type: 'json' }
import units from '../catalogue/legacy-ids/units.json' with { type: 'json' }
import datasheetNames from '../catalogue/legacy-ids/datasheet-names.json' with { type: 'json' }
import sources from '../catalogue/sources.json' with { type: 'json' }
import detachments from '../catalogue/legacy-ids/detachments.json' with { type: 'json' }
import enhancements from '../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import rawModels from '../catalogue/legacy-ids/models.json' with { type: 'json' }
import rawOptions from '../catalogue/legacy-ids/options.json' with { type: 'json' }
import { legacyModelsSchema, legacyOptionsSchema } from '../src/core/legacyIds'
import { type DefinitionKind, type VsDataDefinitions, vsDataConstructionSchema, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { idsIn } from '../src/shared/vsDataPoints'
import { ownUnitInBook } from './lib/bookUnits'
import { readVsDataRelease } from '../src/server/vsDataSummaries'
import { definedEntries, legacyImportIds, namedByVsLoaders } from '../src/server/legacyNames'
import { frozenNameIn } from '../src/server/vsDataPoints'
import { nameOf } from '../src/core/catalogue'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const releases = () =>
  fs
    .readdirSync(path.join(source, 'summaries'))
    .flatMap((file) => [readVsDataRelease(source, path.basename(file, '.json'))].filter((release) => release !== null))

describe.skipIf(!fs.existsSync(path.join(source, 'summaries')))('frozen Game Datacards IDs', () => {
  it('lead every saved mission card, battlefield and twist to the current pack', () => {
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

  it('lead every saved Stratagem to one a pinned release types', () => {
    const typed = new Set(releases().flatMap((release) => release.stratagems.map((stratagem) => stratagem.id)))
    expect(Object.values(stratagems.ids).filter((id) => !typed.has(id))).toEqual([])
  })

  it('lead every per-datasheet BSData entry to a record its rules version summarizes', () => {
    const summarized = new Map<string, Set<string>>()
    const missing = Object.entries(bsdataRecords.ids).filter(([key, record]) => {
      if (record === null) return false
      const edition = key.includes('~') ? key.slice(0, key.indexOf('~')) : ''
      if (!summarized.has(edition))
        summarized.set(edition, new Set(readVsDataRelease(source, edition || undefined)!.records.map((held) => `${held.kind}:${held.id}`)))
      return !summarized.get(edition)!.has(record)
    })
    expect(missing).toEqual([])
  })
})

describe.skipIf(!fs.existsSync(path.join(source, 'summaries')))('frozen BSData datasheet IDs', () => {
  it('read every datasheet as the unit its rules version’s release aliases it on', () => {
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

  it('have the construction file of every rules version catalogue/sources.json pins', () => {
    const pinned = [sources.summaries, ...sources.summaries.earlier].map(({ asset }) => /^vs-data-(.+)-rule-summaries-/.exec(asset)![1]!)
    expect(pinned.filter((version) => !fs.existsSync(path.join(source, 'summaries', `${version}.construction.json`)))).toEqual([])
  })

  it('never read a Legends or Crucible datasheet as the unit an untagged datasheet reads as, in each rules version', () => {
    const names: Record<string, string[] | undefined> = datasheetNames.names
    const collisions = readCatalogueComposition(source)!.editions.flatMap(({ base, edition }) => {
      const version = base ? null : edition.id
      // Every key a list of the version can read: its own, then the bare one, each also under a book.
      const read = [...idsIn(units.ids, version)].flatMap(([key, unit]) => {
        const datasheet = key.slice(key.indexOf('/') + 1)
        const name = (names[`${version}~${datasheet}`] ?? names[datasheet])?.join(' ')
        return name ? [{ key: `${version ?? 'current'} ${key} ${name}: ${unit}`, unit, tagged: /\[(legends|crucible)\]/i.test(name) }] : []
      })
      const untagged = new Set(read.flatMap(({ tagged, unit }) => (tagged ? [] : [unit])))
      return read.flatMap(({ key, tagged, unit }) => (tagged && untagged.has(unit) ? [key] : []))
    })
    expect(collisions).toEqual([])
  })

  it('give every implied allegiance as one its unit must take in each rules version', () => {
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

  it('read a datasheet under a book only as a unit an ally entry offers that book’s faction, as that faction’s own unit of its name, or as its own unit', () => {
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
  })
})

/**
 * Frozen values today's pinned releases define nothing for, as the test below reports them; only a value missing from
 * here fails. A retirement the construction file keeps no single successor for (a split, or another kind's) reads as a drop.
 */
const UNRESOLVED = new Set([
  // legacy-profiles' identity retires these with no successor.
  'units legacy-profiles~35c-409a-cf8e-870a: space-marines.devastator-squad',
  'units legacy-profiles~453-8d3-1fbd-293e: space-marines.tactical-squad',
  'units legacy-profiles~dd1b-428a-9463-f1ee: space-marines.suppressor-squad',
  // legacy-marine-old's identity marks these Detachments absent.
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-0a98-b66e-13b6-13d4: space-marines.gravis-linebreaker-force',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-0fa7-f692-c564-45b9: space-marines.gravis-siege-force',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-1123-8770-3b67-9745: space-marines.phobos-shadow-force',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-1f61-2b65-e778-d7ac: space-marines.phobos-shock-force',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-79a8-da59-2007-87b0: space-marines.gauntlet-task-force',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-9a90-8bc5-27d1-4d66: space-marines.tactical-brethren',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-aa9e-3e30-26a9-2302: space-marines.terminator-storm-force',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-c5db-4b91-a749-bbdb: space-marines.tacticus-firestorm-force',
  'detachments legacy-marine-old~profile-detachment-option-470a-6daa-9014-12df-f854-d78c-feef-7d1e: space-marines.devastator-brethren',
  // legacy-rosters names these Enhancements without a record.
  'enhancements legacy-rosters~dark-angels.darkflight-pursuit/b7d9-b94e-d472-8e4f: dark-angels.darkflight-pursuit.nightforged-battery-upgarde',
  'enhancements legacy-rosters~salamanders.forgefathers-seekers/a8c5-e17c-3843-2f0c: space-marines.forgefathers-seekers.adamantine-mantle',
  'enhancements legacy-rosters~space-marines.ironstorm-spearhead/b020-26ca-302f-e615: space-marines.ironstorm-spearhead.redoubtable-machine-spirit-upgrade',
  'enhancements legacy-rosters~space-marines.ironstorm-spearhead/f974-1fb3-2619-6a3a: space-marines.ironstorm-spearhead.gunnery-honours-upgrade',
  'enhancements legacy-rosters~space-marines.phobos-shadow-force/2593-dacd-b635-277b: space-marines.phobos-shadow-force.execute-and-redeploy',
])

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
  // A key names its rules version as `<rules version>~<ID>`, else it is the base's.
  const unresolved = (map: string, kind: DefinitionKind, ids: Readonly<Record<string, string>>) => {
    const base = readCatalogueComposition(source)!.editions.find((entry) => entry.base)!.edition.id
    return Object.entries(ids)
      .flatMap(([key, id]) => {
        const edition = key.includes('~') ? key.slice(0, key.indexOf('~')) : base
        return resolves(releaseOf(edition), kind, id) ? [] : [`${map} ${key}: ${id}`]
      })
      .filter((found) => !UNRESOLVED.has(found))
  }

  it('lead every saved book to a faction its rules version defines', () => {
    expect(unresolved('books', 'faction', books.ids)).toEqual([])
  })

  it('lead every saved datasheet, under its book or alone, to a unit its rules version defines or retires it to', () => {
    expect(unresolved('units', 'unit', units.ids)).toEqual([])
  })

  it('lead every saved Detachment to one its rules version defines', () => {
    expect(unresolved('detachments', 'detachment', detachments.ids)).toEqual([])
  })

  it('lead every saved Enhancement to one its rules version defines', () => {
    expect(unresolved('enhancements', 'enhancement', enhancements.ids)).toEqual([])
  })

  it('lead every saved choice to selections the current rules version defines', () => {
    const definitions = releaseOf(readCatalogueComposition(source)!.editions.find((entry) => entry.base)!.edition.id)
    const wrong = Object.entries(legacyOptionsSchema.parse(rawOptions).units).flatMap(([key, entry]) => {
      const named = [entry.base, ...Object.values(entry.choices)].flatMap((choice): [DefinitionKind, string][] => {
        if (!choice || choice === 'unmatched') return []
        if ('allegiance' in choice) return [['allegiance', choice.allegiance]]
        return Object.entries(choice.options).flatMap(([option, wargear]): [DefinitionKind, string][] => [
          ['roster-option', option],
          ...Object.keys(wargear).map((id): [DefinitionKind, string] => ['wargear', id]),
        ])
      })
      return [['unit', entry.unit] satisfies [DefinitionKind, string], ...named].flatMap(([kind, id]) =>
        resolves(definitions, kind, id) ? [] : [`options ${key}: ${kind} ${id}`],
      )
    })
    expect(wrong).toEqual([])
  })

  it("place every frozen model kind on a model of its datasheet's unit in the current rules version", () => {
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
      ...catalogue.factions.filter(({ id }) => !legacyImportIds.bookNames.has(id)).map(({ id }) => id),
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
