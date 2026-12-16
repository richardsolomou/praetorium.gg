import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { nameOf } from '../src/core/catalogue'
import { battleScribeRoster, battleScribeRosterFile } from '../src/shared/battleScribeRoster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import { rosterLoadoutDatasheets } from '../src/shared/rosterReads'
import { vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a list as a BattleScribe roster file', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let marines: string

  /** The roster file for one army of these datasheets, each `name` or `name@models`. */
  const rosterOf = (faction: string, datasheets: string[]) => {
    const catalogueId = loaded.factions.find((candidate) => candidate.name === faction)!.id
    const entryId = (datasheet: string) =>
      [...loaded.index.datasheets.get(catalogueId)!].find(
        (id) => nameOf(loaded.index.definitions.get(id)!, loaded.index.definitions) === datasheet,
      )!
    const units = datasheets.map((datasheet) => {
      const [name, models] = datasheet.split('@')
      return { entryId: entryId(name!), ...(models ? { models: Number(models) } : {}) }
    })
    const data = { name: 'Strike force', catalogueId, detachmentIds: [], disposition: null, limit: 2000, units }
    return battleScribeRoster(data, loaded, rules, calculateRosterPrice(data, loaded, rules)!)
  }
  /** The weapon names under each model selection, in order. */
  const modelWeapons = (xml: string) =>
    [...xml.matchAll(/type="model">(.*?)(?=<selection [^>]*type="model">|<\/selections><\/selection><\/selections>|$)/g)].map(
      (model) => [...model[1]!.matchAll(/typeName="(?:Ranged|Melee) Weapons"/g)].length,
    )

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
    marines = rosterOf('Imperium - Adeptus Astartes - Space Marines', ['Intercessor Squad@10', 'Devastator Squad'])
  })

  // Yellowscribe divides a weapon's number by its model stack's to arm each model.
  it('numbers wargear by the unit total under a stack of models', () => {
    expect(marines).toMatch(/name="Intercessor" [^>]*number="9" type="model">.*?name="Bolt Rifle" [^>]*number="9"/)
  })

  it('gives every weapon a keywords characteristic', () => {
    const weapons = marines.match(/typeName="(?:Ranged|Melee) Weapons"><characteristics>.*?<\/characteristics>/g)!
    expect(weapons.filter((weapon) => !weapon.includes('name="Keywords"'))).toEqual([])
  })

  it("lists a unit's faction keyword as a category", () => {
    expect(marines).toContain('<category id="2133a4ae" name="Faction: Adeptus Astartes"')
  })

  it('carries ability descriptions only as text tokens', () => {
    const descriptions = [
      ...marines.matchAll(/<characteristic name="Description">(.*?)<\/characteristic>|<description>(.*?)<\/description>/g),
    ]
    expect(descriptions.map((match) => match[1] ?? match[2]).filter((text) => text && !/^(?:⟦[^⟧]+⟧\s*)+$/.test(text))).toEqual([])
  })

  // Its two models take the same weapons through different entries, which the sheet prints once.
  it('arms each of two models whose weapons the sheet prints once', () => {
    expect(modelWeapons(rosterOf('Xenos - Necrons', ['Canoptek Tomb Crawlers']))).not.toContain(0)
  })

  it("arms a model whose weapon the sheet leaves out, as a Subductor Squad's Cyber-mastiff", () => {
    expect(modelWeapons(rosterOf('Imperium - Astra Militarum', ['Subductor Squad']))).not.toContain(0)
  })

  // Yellowscribe pools a unit's stat lines whether they sit on the unit or a model, so each must be in the file once, as
  // Kill Team Cassius's three shared ones, which VS Data gives to the models wearing them, on the first model of each.
  it("writes each of a VS pick's stat lines once, on the first model it describes", () => {
    const catalogueId = loaded.factions.find((candidate) => candidate.name === 'Imperium - Agents of the Imperium')!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(loaded.index.definitions.get(id)!, loaded.index.definitions) === 'Kill Team Cassius [Legends]',
    )!
    const unit = vsUnitIdOf(loaded, catalogueId, entryId)!
    const models = Object.fromEntries(
      vsDefinitionsOf(loaded)!
        .modelsOf(unit)
        .map((model) => [model.id, 1]),
    )
    const data = {
      name: 'Check',
      catalogueId,
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      units: [{ entryId, vs: { models, options: {} } }],
    }
    const xml = battleScribeRoster(data, loaded, rules, calculateRosterPrice(data, loaded, rules)!)
    // Each stat line with the model, or the unit, it sits on: a selection's own profiles come before the selections in it.
    const attribute = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1]
    const statlines = xml
      .split('<selection ')
      .slice(1)
      .flatMap((part) => {
        const head = part.slice(0, part.indexOf('>'))
        const on = attribute(head, 'type') === 'model' ? attribute(head, 'name') : 'the unit'
        const own = part.split(/<selections\b/)[0]!
        return [...own.matchAll(/<profile\s[^>]*>/g)].flatMap(([tag]) =>
          attribute(tag, 'typeName') === 'Unit' ? [[attribute(tag, 'name'), on]] : [],
        )
      })
    expect(statlines.sort((a, b) => a.join().localeCompare(b.join()))).toEqual([
      ['Chaplain Cassius', 'Chaplain Cassius'],
      ['Kill Team Biker', 'Jetek Suberei'],
      ['Kill Team Terminator', 'Garran Branatar'],
      ['Kill Team Veteran', 'Vael Donatus'],
    ])
  })

  // The file's abilities are the ones the pick's sheet in the list shows from its VS unit and VS Data's records, not
  // those its catalogue tree reads; the browser writes each description from the record it names.
  it("writes a VS pick's abilities as its sheet in the list shows them", () => {
    const catalogueId = loaded.factions.find((candidate) => candidate.name === 'Imperium - Adeptus Astartes - Space Marines')!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(loaded.index.definitions.get(id)!, loaded.index.definitions) === 'Terminator Squad',
    )!
    const vs = vsFirstPickOf(loaded, { catalogueId, detachmentIds: [] }, entryId)!
    const data = { name: 'Check', catalogueId, detachmentIds: [], disposition: null, limit: 2000, units: [{ entryId, vs }] }
    const { descriptions } = battleScribeRosterFile(data, loaded, rules, calculateRosterPrice(data, loaded, rules)!)
    const sheet = rosterLoadoutDatasheets(loaded, { catalogueId, entryId, detachmentIds: [], picks: data.units, pickIndex: 0 }, rules)
    const named = (abilities: readonly { name: string; vsDataId?: string }[]) =>
      abilities.map(({ name, vsDataId }) => [name, vsDataId ?? null]).sort((a, b) => a.join().localeCompare(b.join()))
    expect(named(descriptions)).toEqual(named(sheet.selected!.abilities))
  })

  // A Marker Drone gives its unit the MARKERLIGHT keyword, which has no ability text to write.
  it('lists a keyword wargear gives a VS pick as a keyword, not a rule', () => {
    const catalogueId = loaded.factions.find((candidate) => candidate.name === "Xenos - T'au Empire")!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(loaded.index.definitions.get(id)!, loaded.index.definitions) === 'Breacher Team',
    )!
    const first = vsFirstPickOf(loaded, { catalogueId, detachmentIds: [] }, entryId)!
    const wargear = 'tau-empire.breacher-team.breacher-fire-warrior-shasui-wargear'
    const vs = { ...first, options: { ...first.options, [wargear]: { 'tau-empire.breacher-team.marker-drone': 1 } } }
    const data = { name: 'Check', catalogueId, detachmentIds: [], disposition: null, limit: 2000, units: [{ entryId, vs }] }
    const { descriptions } = battleScribeRosterFile(data, loaded, rules, calculateRosterPrice(data, loaded, rules)!)
    const sheet = rosterLoadoutDatasheets(loaded, { catalogueId, entryId, detachmentIds: [], picks: data.units, pickIndex: 0 }, rules)
    expect(descriptions.map(({ name }) => name)).not.toContain('Markerlight')
    expect(sheet.selected!.grantedKeywords?.map(({ keyword }) => keyword)).toContain('Markerlight')
  })

  // A reader may match a rule by its name, so a bearer-limited ability keeps its own; the browser finds the record it
  // writes the description from by that name (`recordsOf`), and leads the description with the record's condition.
  it('keeps the name of an ability only one Tri-lobe Vector has, linked to a record naming the models that have it', () => {
    const catalogueId = loaded.factions.find((candidate) => candidate.name === 'Chaos - Death Guard')!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(loaded.index.definitions.get(id)!, loaded.index.definitions) === 'Tri-lobe Vectors [Crucible]',
    )!
    const vs = {
      models: { 'death-guard.tri-lobe-vectors.tri-lobe-vector': 3 },
      options: { 'death-guard.tri-lobe-vectors.specialisms': { 'death-guard.tri-lobe-vectors.gifted-with-infection': 1 } },
    }
    const data = { name: 'Check', catalogueId, detachmentIds: [], disposition: null, limit: 2000, units: [{ entryId, vs }] }
    const { xml, descriptions } = battleScribeRosterFile(data, loaded, rules, calculateRosterPrice(data, loaded, rules)!)
    const demise = [...xml.matchAll(/<rule id="([^"]*)" name="(Deadly Demise[^"]*)"/g)]
    expect(
      demise.map(([, id, name]) => {
        const record = descriptions.find((description) => description.id === id)
        return { name, record: record?.name, condition: record?.condition }
      }),
    ).toEqual([{ name: 'Deadly Demise D3', record: 'Deadly Demise D3', condition: 'on 1 of 3 models' }])
  })
})
