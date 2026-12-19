import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { nameOf } from '../src/core/catalogue'
import { buildUnit } from '../src/core/roster'
import { wargearOf } from '../src/core/wargear'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import type { LoadedRules } from '../src/shared/rules'
import { combatLoadoutCandidates } from '../src/shared/combatLoadouts'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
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

  // The options map files no catalogue option for some of a VS pick's choices; pricing and legality keep the catalogue's
  // default build.
  describe('a VS pick taking a choice the options map files no catalogue option for', () => {
    const defiler = 'chaos-space-marines.defiler'
    const defilerTaking = (options: Record<string, Record<string, number>>, models = 1) => ({
      entryId: '429b-856c-7cb8-f6a2',
      vs: { models: { [`${defiler}.defiler`]: models }, options },
    })
    const lascannonAndElectroscourge = {
      [`${defiler}.defiler-heavy-missile-launcher`]: { [`${defiler}.hades-lascannon`]: 1 },
      [`${defiler}.defiler-heavy-baleflamer`]: { [`${defiler}.electroscourge`]: 1 },
    }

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

    // The loadout search judges each candidate's legality on the tree pricing builds, so an unfiled Electroscourge rules
    // no candidate out.
    it("offers every way of filling a Defiler's two replaceable slots that its loadout search offers by the catalogue's build", async () => {
      const data = {
        catalogueId: 'c8da-e875-58f7-f6d6',
        detachmentIds: [],
        limit: 2000,
        pickIndex: 0,
        picks: [defilerTaking(lascannonAndElectroscourge)],
      }
      // Either slot can take a weapon the other holds, and one loadout is one candidate whichever slot holds which.
      const loadouts = new Set<string>()
      for await (const batch of combatLoadoutCandidates(loaded, data, new AbortController().signal, rules))
        for (const candidate of batch.candidates) {
          const slot = (option: string) =>
            (candidate.wargear?.[`0:${defiler}.${option}`] ?? '').replace(`${defiler}.`, '').replace(/x1$/, '')
          loadouts.add(
            [slot('defiler-heavy-baleflamer') || 'heavy baleflamer', slot('defiler-heavy-missile-launcher') || 'heavy missile launcher']
              .toSorted()
              .join(' + '),
          )
        }
      expect([...loadouts]).toEqual(
        expect.arrayContaining([
          'electroscourge + hades-lascannon',
          'electroscourge + heavy baleflamer',
          'electroscourge + heavy missile launcher',
          'electroscourge + heavy-reaper-autocannon',
          'hades-lascannon + hades-lascannon',
          'hades-lascannon + heavy baleflamer',
          'hades-lascannon + heavy missile launcher',
          'hades-lascannon + heavy-reaper-autocannon',
          'heavy baleflamer + heavy missile launcher',
          'heavy baleflamer + heavy-reaper-autocannon',
          'heavy missile launcher + heavy-reaper-autocannon',
          'heavy-reaper-autocannon + heavy-reaper-autocannon',
        ]),
      )
    }, 300_000)
  })
})
