import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { nameOf } from '../src/core/catalogue'
import type { Selection } from '../src/core/evaluate'
import { buildUnit, type RosterPick } from '../src/core/roster'
import { wargearOf } from '../src/core/wargear'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import type { LoadedRules } from '../src/shared/rules'
import { combatLoadoutCandidates } from '../src/shared/combatLoadouts'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { buildRosterLoadoutPick } from '../src/shared/rosterDatasheetContext'
import { vsShellIn, vsShellUnmapped } from '../src/shared/vsDataShell'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('options and size-bound wargear a datasheet builds with', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const built = (factionName: string, datasheet: string, models?: number) => {
    const catalogueId = loaded.factions.find((candidate) => candidate.name === factionName)!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(loaded.index.definitions.get(id)!, loaded.index.definitions) === datasheet,
    )!
    return buildUnit(entryId, loaded.index, models, {}, { primaryCatalogueId: catalogueId })!
  }
  const offered = (factionName: string, datasheet: string, choice: string) =>
    built(factionName, datasheet)
      .choices.filter((candidate) => candidate.name === choice)
      .flatMap((candidate) => candidate.options.map((option) => option.name))

  it('offers Death Company Intercessors the alternate-pistol model', () => {
    expect(offered('Imperium - Adeptus Astartes - Blood Angels', 'Death Company Intercessors', 'Death Company Intercessors')).toContain(
      'Intercessor w/ alternate pistol',
    )
  })

  it('offers the Yaegir Theyn a bolt revolver and plasma knife', () => {
    expect(offered('Xenos - Leagues of Votann', 'Hernkyn Yaegirs', 'Weapon')).toContain('Bolt revolver and plasma knife')
  })

  it('offers the Intercessor Sergeant a plasma pistol', () => {
    expect(offered('Imperium - Adeptus Astartes - Space Marines', 'Intercessor Squad', 'Weapon 1')).toContain('Plasma pistol')
  })

  it('offers a Spectrus Kill Team its helix gauntlet', () => {
    expect(offered('Imperium - Adeptus Astartes - Deathwatch', 'Spectrus Kill Team', 'Squad Members')).toContain(
      'Kill Team Infiltrator w/ helix gauntlet',
    )
  })

  it.each(['Skorpekh Destroyers', 'Ophydian Destroyers'])('gives %s a Plasmacyte for every three models', (datasheet) => {
    const plasmacytes = (models: number) => {
      const unit = built('Xenos - Necrons', datasheet, models)
      return wargearOf(unit.selection, loaded.index).find((wargear) => wargear.name === 'Plasmacyte')?.count
    }
    expect([3, 6].map(plasmacytes)).toEqual([1, 2])
  })

  // The options map files no catalogue option for some of a VS pick's choices. The loadout tree the catalogue's printed
  // reads still take (#141) arms every choice it does file; pricing and legality keep the catalogue's default build.
  describe('a VS pick taking a choice the options map files no catalogue option for', () => {
    const vsPick = (entryId: string, unit: string, model: string, options: Record<string, Record<string, number>>, models = 1) => ({
      entryId,
      vs: { models: { [`${unit}.${model}`]: models }, options },
    })
    const loadoutOf = (catalogueId: string, pick: RosterPick) =>
      wargearOf(buildRosterLoadoutPick(loaded, catalogueId, [], pick)!.selection!, loaded.index).map((wargear) => wargear.name)
    const dreadknight = 'grey-knights.grand-master-in-nemesis-dreadknight'
    const defiler = 'chaos-space-marines.defiler'
    const defilerTaking = (options: Record<string, Record<string, number>>, models = 1) =>
      vsPick('429b-856c-7cb8-f6a2', defiler, 'defiler', options, models)
    const lascannonAndElectroscourge = {
      [`${defiler}.defiler-heavy-missile-launcher`]: { [`${defiler}.hades-lascannon`]: 1 },
      [`${defiler}.defiler-heavy-baleflamer`]: { [`${defiler}.electroscourge`]: 1 },
    }

    // Its heavy incinerator and heavy psycannon are one VS Data choice, which the map reads through the set holding both.
    it("arms a Grand Master in Nemesis Dreadknight with its pick's greathammer and the two weapons its one choice names", () => {
      const options = {
        [`${dreadknight}.grand-master-in-nemesis-dreadknight-dreadfists`]: { [`${dreadknight}.nemesis-daemon-greathammer`]: 1 },
        [`${dreadknight}.grand-master-in-nemesis-dreadknight-wargear`]: { [`${dreadknight}.heavy-incinerator-and-heavy-psycannon`]: 1 },
      }
      expect({
        wargear: loadoutOf(
          '50c4-3e83-fe54-97c4',
          vsPick('3066-9274-c887-86b', dreadknight, 'grand-master-in-nemesis-dreadknight', options),
        ).toSorted(),
        unmapped: vsShellUnmapped(vsShellIn(loaded, '50c4-3e83-fe54-97c4', '3066-9274-c887-86b'), options),
      }).toEqual({ wargear: ['Heavy incinerator', 'Heavy psycannon', 'Nemesis daemon greathammer'], unmapped: [] })
    })

    // Ten Scions take four special weapons, twice the five a unit's first size takes, so the group must read past that size.
    it('arms ten Tempestus Scions with the four special weapons their pick takes', () => {
      const scions = 'astra-militarum.tempestus-scions'
      const pick = {
        entryId: 'fe4d-4c95-5b84-2670',
        vs: {
          models: { [`${scions}.tempestor`]: 1, [`${scions}.tempestus-scion`]: 9 },
          options: { [`${scions}.tempestus-scion-hot-shot-lasgun`]: { [`${scions}.plasma-gun`]: 2, [`${scions}.meltagun`]: 2 } },
        },
      }
      const wargear = wargearOf(buildRosterLoadoutPick(loaded, 'b0ae-12a5-c84-ea45', [], pick)!.selection!, loaded.index)
      expect(Object.fromEntries(wargear.map(({ name, count }) => [name, count]))).toMatchObject({
        'Hot-shot lasgun': 5,
        Meltagun: 2,
        'Plasma gun': 2,
      })
    })

    // The Electroscourge replaces the heavy baleflamer; with no catalogue option for it, the slot stays empty rather than
    // arming the baleflamer the pick gave up.
    it('leaves a Defiler no heavy baleflamer where its pick replaces it by an Electroscourge the map does not file', () => {
      expect(loadoutOf('c8da-e875-58f7-f6d6', defilerTaking(lascannonAndElectroscourge)).toSorted()).toEqual([
        'Excruciator cannon',
        'Hades battle cannon',
        'Hades lascannon',
        'Shearing claws',
      ])
      expect(vsShellUnmapped(vsShellIn(loaded, 'c8da-e875-58f7-f6d6', '429b-856c-7cb8-f6a2'), lascannonAndElectroscourge)).toEqual([
        { option: `${defiler}.defiler-heavy-baleflamer`, choice: `${defiler}.electroscourge` },
      ])
    })

    // A group several models fill keeps its default for every model, so the models whose unfiled choice replaced it give
    // it up on their own.
    const countOf = (faction: string, pick: RosterPick, name: string) =>
      wargearOf(
        buildRosterLoadoutPick(loaded, loaded.factions.find((candidate) => candidate.name === faction)!.id, [], pick)!.selection!,
        loaded.index,
      ).find((wargear) => wargear.name === name)?.count
    it.each([
      [1, 2],
      [2, 1],
    ])('arms a Corsair Cloud Dancer Band whose %i Cloud Dancers take scatter lasers with %i twin shuriken catapults', (lasers, left) => {
      const band = 'aeldari-2.corsair-cloud-dancer-band'
      const pick = vsPick(
        '2760-2254-881f-bf94',
        band,
        'corsair-cloud-dancers',
        { [`${band}.corsair-cloud-dancers-twin-shuriken-catapult`]: { [`${band}.scatter-laser`]: lasers } },
        3,
      )
      expect(countOf('Xenos - Aeldari', pick, 'Twin shuriken catapult')).toBe(left)
    })

    // The model VS Data says gave the default up loses it, not the largest group of models.
    it('takes the twin shuriken catapult off the Cloud Dancer Felarch whose dark lance replaced it, not off a Cloud Dancer', () => {
      const band = 'aeldari-2.corsair-cloud-dancer-band'
      const pick = {
        entryId: '2760-2254-881f-bf94',
        vs: {
          models: { [`${band}.corsair-cloud-dancers`]: 6, [`${band}.cloud-dancer-felarch`]: 1 },
          options: { [`${band}.cloud-dancer-felarch-twin-shuriken-catapult`]: { [`${band}.dark-lance`]: 1 } },
        },
      }
      const held: Record<string, number> = {}
      const walk = (node: Selection) => {
        const name = nameOf(loaded.index.definitions.get(node.id)!, loaded.index.definitions)
        if (name !== 'Corsair Cloud Dancer' && name !== 'Cloud Dancer Felarch') return node.selections?.forEach(walk)
        const catapults = wargearOf(node, loaded.index, node.count ?? 1).find((wargear) => wargear.name === 'Twin shuriken catapult')
        held[name] = (held[name] ?? 0) + (catapults?.count ?? 0)
      }
      walk(buildRosterLoadoutPick(loaded, loaded.factions.find((faction) => faction.name === 'Xenos - Aeldari')!.id, [], pick)!.selection!)
      expect(held).toEqual({ 'Corsair Cloud Dancer': 6, 'Cloud Dancer Felarch': 0 })
    })

    // Each Terminator's power fist sits inside the kit it shares with his storm bolter, so giving up the fist keeps the bolter.
    it('arms Deathwatch Terminators whose three chainfists replace power fists with two power fists and five storm bolters', () => {
      const squad = 'deathwatch.deathwatch-terminator-squad'
      const pick = {
        entryId: '206e-3133-dac8-8d40',
        vs: {
          models: { [`${squad}.deathwatch-terminator`]: 4, [`${squad}.deathwatch-terminator-sergeant`]: 1 },
          options: { [`${squad}.deathwatch-terminator-power-fist`]: { [`${squad}.chainfist`]: 3 } },
        },
      }
      const faction = 'Imperium - Adeptus Astartes - Deathwatch'
      expect([countOf(faction, pick, 'Power fist'), countOf(faction, pick, 'Storm bolter')]).toEqual([2, 5])
    })

    // At a size VS Data does not price, a Defiler is priced by its catalogue tree, which arms none of the pick's choices
    // while one of them has no catalogue option: the Hades lascannon it takes is not charged there.
    it("prices a Defiler VS Data can't price by the catalogue's build of it, without the choices of a partly filed pick", () => {
      const pointsOf = (options: Record<string, Record<string, number>>) =>
        calculateRosterPrice(
          savedRosterPriceInput({
            catalogueId: 'c8da-e875-58f7-f6d6',
            detachmentIds: [],
            disposition: null,
            limit: 2000,
            picks: [defilerTaking(options, 2)],
            waivedRules: [],
          }),
          loaded,
          rules,
        )?.units[0]?.points
      expect(pointsOf(lascannonAndElectroscourge)).toBe(pointsOf({}))
    })

    // The loadout search judges each candidate's legality on the tree pricing builds; a slot an unfiled Electroscourge
    // empties in the simulated tree must not rule a candidate out.
    it("offers every way of filling a Defiler's two replaceable slots that its loadout search offers by the catalogue's build", async () => {
      const data = {
        catalogueId: 'c8da-e875-58f7-f6d6',
        detachmentIds: [],
        limit: 2000,
        pickIndex: 0,
        picks: [defilerTaking(lascannonAndElectroscourge)],
      }
      const slots = new Set<string>()
      for await (const batch of combatLoadoutCandidates(loaded, data, new AbortController().signal, rules))
        for (const candidate of batch.candidates) {
          const slot = (option: string) =>
            (candidate.wargear?.[`0:${defiler}.${option}`] ?? '').replace(`${defiler}.`, '').replace(/x1$/, '')
          slots.add(
            `${slot('defiler-heavy-baleflamer') || 'heavy baleflamer'} / ${slot('defiler-heavy-missile-launcher') || 'heavy missile launcher'}`,
          )
        }
      // Main's set, every one of which stays legal; the simulated tree now tells apart loadouts main read as its default.
      expect([...slots]).toEqual(
        expect.arrayContaining([
          'electroscourge / hades-lascannon',
          'electroscourge / heavy missile launcher',
          'electroscourge / heavy-reaper-autocannon',
          'hades-lascannon / hades-lascannon',
          'hades-lascannon / heavy missile launcher',
          'hades-lascannon / heavy-reaper-autocannon',
          'heavy baleflamer / electroscourge',
          'heavy baleflamer / hades-lascannon',
          'heavy baleflamer / heavy missile launcher',
          'heavy baleflamer / heavy-reaper-autocannon',
          'heavy-reaper-autocannon / hades-lascannon',
          'heavy-reaper-autocannon / heavy missile launcher',
          'heavy-reaper-autocannon / heavy-reaper-autocannon',
        ]),
      )
    }, 300_000)
  })
})
