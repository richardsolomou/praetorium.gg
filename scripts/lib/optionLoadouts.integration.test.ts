import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import rawOptions from '../../catalogue/legacy-ids/options.json' with { type: 'json' }
import { legacyOptionsSchema } from '../../src/core/legacyIds'
import { editionDirectory, readCatalogueComposition } from '../../src/server/catalogueComposition'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { vsDefinitionsOf } from '../../src/shared/vsDataBuild'
import { optionLoadouts } from './optionLoadouts'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const options = legacyOptionsSchema.parse(rawOptions).units

describe.skipIf(!fs.existsSync(path.join(source, 'composition.json')))('the options loadout gate', () => {
  const edition = readCatalogueComposition(source)!.editions.find((candidate) => candidate.base)!
  const loaded = loadCatalogue(editionDirectory(source, edition), edition.edition)!
  const { read, confirm, readBase, unsure } = optionLoadouts(loaded.index, vsDefinitionsOf(loaded)!)

  // fieldedCount reads the collective laspistol in each Sergeant's bundle as the unit's one; once the core reads it per
  // Sergeant, this key matches.
  it('tells the collective laspistols of two Sergeants, which the core counts as one, from a map fault', () => {
    const key = 'a248-ec80-fb12-ee06/6f72-94d9-b0df-e130/4526-6733-6376-9282/7b3a-d2ff-caa-5e40|9142-cd28-1254-6c47'
    expect(read(options['7b5-9080-f871-aff9']!, '7b5-9080-f871-aff9', key).status).toBe('core-count')
  })

  // The Battle Sister with a special weapon is fielded through the squad's spread; the key below swaps the meltagun its
  // model key adds, so it reads true only beside that key.
  const sisters = 'e13c-bf6c-87b2-30f8'
  const special = '6dd7-c429-9056-8e88/c24e-b34f-1f45-d364/56c9-3035-1e3-8d4f/a68b-43f6-f795-b743|83b6-d9d6-af32-514c'
  const withValue = (value: Record<string, Record<string, number>>) => ({
    ...options[sisters]!,
    choices: { ...options[sisters]!.choices, [special]: { options: value } },
  })

  it('reads a special-weapon Sister key beside the key that fields her, matching BSData', () => {
    expect(confirm(options[sisters]!, sisters, special).reading.status).toBe('match')
  })

  it('catches a special-weapon Sister key mapped without the meltagun her model key adds', () => {
    const wrong = withValue({
      'adepta-sororitas.battle-sisters-squad.battle-sister-loadout': { 'adepta-sororitas.battle-sisters-squad.ministorum-flamer': 1 },
    })
    expect(confirm(wrong, sisters, special).reading.status).toBe('differs')
  })

  // The Dominions' special weapons share one group across up to four carriers, so a pick that fields one more Dominion
  // gives her the key's weapon in place of her storm bolter, not beside it.
  describe('a special-weapon Dominion', () => {
    const dominion = '1695-8d01-1159-9a13'
    const weapon = 'f4c7-9742-3061-53a2/4230-7ed8-fd90-b9b6/277d-c75c-b09c-4dec|'
    const swap = (to: string) => ({
      'adepta-sororitas.dominion-squad.dominion-loadout': {
        'adepta-sororitas.dominion-squad.artificer-crafted-storm-bolter': -1,
        [`adepta-sororitas.dominion-squad.${to}`]: 1,
      },
    })
    const entry = {
      ...options[dominion]!,
      choices: {
        ...options[dominion]!.choices,
        [`${weapon}3ef3-5f25-c32b-6555`]: { options: {} },
        [`${weapon}f7e0-497c-c3-ca00`]: { options: swap('ministorum-flamer') },
        [`${weapon}fc05-599e-2f63-d4e4`]: { options: swap('meltagun') },
      },
    }

    it('reads her flamer key, which swaps the storm bolter her model key adds, matching BSData', () => {
      expect(confirm(entry, dominion, `${weapon}f7e0-497c-c3-ca00`).reading.status).toBe('match')
    })

    it('reads her storm bolter key, which her model key already gives, matching BSData', () => {
      expect(confirm(entry, dominion, `${weapon}3ef3-5f25-c32b-6555`).reading.status).toBe('match')
    })
  })

  // BSData's Novitiate Superior lacks the close combat weapon VS Data gives her (build 995 card), so her first fielding,
  // read with no base, differs by it at every size.
  describe('a base', () => {
    const novitiates = '5a25-df80-8da1-cad9'
    const { base: _, ...unbased } = options[novitiates]!
    const ruling = { entry: novitiates, detail: /^\+1x close-combat-weapon$/, why: 'fixture' }

    it('reads differing where its first fielding differs from BSData', () => {
      expect(readBase(unbased, novitiates, []).status).toBe('differs')
    })

    it('reads ruled where a ruling names its entry and difference', () => {
      expect(readBase(unbased, novitiates, [ruling]).status).toBe('ruled')
    })

    it('still reads differing where its difference is not the ruled one', () => {
      const wrong = {
        ...unbased,
        base: {
          options: {
            'adepta-sororitas.sisters-novitiate-squad.sister-novitiate-autogun': {
              'adepta-sororitas.sisters-novitiate-squad.ministorum-flamer': 1,
            },
          },
        },
      }
      expect(readBase(wrong, novitiates, [ruling]).status).toBe('differs')
    })
  })

  it('reads a key under a model the first fielding fields none of, as a Dominion flamer that adds beside her storm bolter', () => {
    const dominion = '1695-8d01-1159-9a13'
    const key = 'f4c7-9742-3061-53a2/4230-7ed8-fd90-b9b6/277d-c75c-b09c-4dec|f7e0-497c-c3-ca00'
    const entry = {
      ...options[dominion]!,
      choices: {
        ...options[dominion]!.choices,
        [key]: {
          options: { 'adepta-sororitas.dominion-squad.dominion-loadout': { 'adepta-sororitas.dominion-squad.ministorum-flamer': 1 } },
        },
      },
    }
    expect(read(entry, dominion, key).status).toBe('differs')
  })

  // VS Data fields Renegade Ogryn Beast Handlers only at 4 models, BSData at 4 to 7; sizes VS Data lacks are not compared.
  it('reads a base only at the sizes VS Data fields', () => {
    const handlers = '6587-d4be-c1ff-6ad7'
    expect(readBase(options[handlers]!, handlers, []).status).toBe('match')
  })

  const withKey = (mapKey: string, key: string, value: Record<string, Record<string, number>>) => ({
    ...options[mapKey]!,
    choices: { ...options[mapKey]!.choices, [key]: { options: value } },
  })

  it('reads a key the first fielding offers, as the Chaos Biker Champion chainsword mapped to nothing', () => {
    const bikers = '90c7-ee07-eb33-7df4'
    const key = '949e-a880-28b3-bc9b/f645-cac3-1ad6-e9b4/4a22-5287-4358-314f|3bad-55f3-c2d1-65aa'
    expect(read(withKey(bikers, key, {}), bikers, key).status).toBe('differs')
  })

  it('reads a key of an entry whose base stays unmatched, as the Novitiate flamer mapped to nothing', () => {
    const novitiates = '5a25-df80-8da1-cad9'
    const key = '8918-877c-c5da-24ac|e575-fde2-a41b-f778'
    expect(read(withKey(novitiates, key, {}), novitiates, key).status).toBe('differs')
  })

  it('does not confirm a key whose option already fills its group, which its pick leaves unchanged', () => {
    const tzaangors = '1ba0-1223-9d11-a596'
    const key = '4e4e-d54e-2597-521e|5b9-7d59-48fd-b485'
    const wrong = withKey(tzaangors, key, { 'thousand-sons.tzaangors.tzaangor-blades': { 'thousand-sons.tzaangors.autopistol': 1 } })
    expect(confirm(wrong, tzaangors, key).reading.status).not.toBe('match')
  })

  it('calls a key unsure where it passes a group the builder guesses, though it maps to nothing', () => {
    expect(unsure('cd88-5a62-bbb7-eb2a/69a7-c81b-197a-68af/562f-efdd-36e3-881d|b684-2f1c-016f-4369')).toBe(true)
  })

  it('calls a key sure where no group it passes is guessed', () => {
    expect(unsure('949e-a880-28b3-bc9b/f645-cac3-1ad6-e9b4/4a22-5287-4358-314f|3bad-55f3-c2d1-65aa')).toBe(false)
  })

  // A Mortifier's sarcophagus is a single pick on the entry both Mortifiers of a pair share: the app gives both one, while
  // the reader applies the key once, so a saved pair reads one sarcophagus.
  it('shows a single pick on an entry of several copies, which the reader applies once, as a Mortifier sarcophagus', () => {
    const mortifiers = 'c17e-9345-c79b-ce1'
    const key = 'd974-8966-7e4c-f3f7/f027-a14f-7bcb-90fd/b7f3-d0d1-889d-17d9|e8dd-ba31-be8a-ef32'
    const sarcophagus = { 'adepta-sororitas.mortifiers.mortifier-wargear': { 'adepta-sororitas.mortifiers.anchorite-sarcophagus': 1 } }
    expect(read(withKey(mortifiers, key, sarcophagus), mortifiers, key)).toMatchObject({ status: 'copies', size: 2 })
  })

  // The builder fills a Grot Tank with an additional weapon with both its shootas once the squad fields her; handing
  // it that group again drops her, so the gate builds her from the spread that fields her.
  it('reads a key that is the fill of a model the pick fields, as a Grot Tank shoota', () => {
    const tanks = 'b8ac-a1b4-9950-8d39'
    const key = 'ecdf-ba8b-e77f-cd26/8754-700f-73fd-23a9/1aa3-1f32-d7ce-bc99/e7e8-6c37-15ab-5b3b|b170-ceb8-c1cc-10eb'
    expect(read(withKey(tanks, key, {}), tanks, key).status).toBe('match')
  })

  it('catches a key whose option the fielding already holds where it maps something, which the base would cancel', () => {
    const tzaangors = '1ba0-1223-9d11-a596'
    const key = '4e4e-d54e-2597-521e|5b9-7d59-48fd-b485'
    const mapped = withKey(tzaangors, key, { 'thousand-sons.tzaangors.tzaangor-blades': { 'thousand-sons.tzaangors.autopistol': 1 } })
    expect(read(mapped, tzaangors, key).status).toBe('differs')
  })

  // A Vespid Stingwing's neutron blaster key, given a grenade launcher VS Data never offers her, reads the group only at
  // ten models, where the squad has room to take one; a gate that read the first size alone would leave it unread.
  it('reads a key at the largest other size VS Data fields, as a Vespid Stingwing neutron blaster at ten models', () => {
    const vespids = 'fd16-3705-d392-a163'
    const key = '6a68-08c0-278b-2b74|27c5-aeb2-dfed-057c'
    const wrong = {
      'tau-empire.vespid-stingwings.vespid-stingwing-neutron-blaster': { 'tau-empire.vespid-stingwings.neutron-grenade-launcher': 1 },
    }
    expect(read(withKey(vespids, key, wrong), vespids, key)).toMatchObject({ status: 'differs', size: 10 })
  })

  // A saved pick holds only the group a player touched, so a model key that leaves out her default weapon reads short
  // where the default-weapon key would add it back.
  it('catches a default-weapon key of a model the pick fields that maps something, as a Dominion storm bolter', () => {
    const dominion = '1695-8d01-1159-9a13'
    const model = 'f4c7-9742-3061-53a2|4230-7ed8-fd90-b9b6'
    const bolter = 'f4c7-9742-3061-53a2/4230-7ed8-fd90-b9b6/277d-c75c-b09c-4dec|3ef3-5f25-c32b-6555'
    const loadout = 'adepta-sororitas.dominion-squad.dominion-loadout'
    const entry = {
      ...options[dominion]!,
      choices: {
        ...options[dominion]!.choices,
        [model]: { options: {} },
        [bolter]: { options: { [loadout]: { 'adepta-sororitas.dominion-squad.artificer-crafted-storm-bolter': 1 } } },
      },
    }
    expect(read(entry, dominion, bolter).status).toBe('differs')
  })

  it('catches a key read against a group the first fielding does not field, as the Furioso Blood Talons heavy flamer', () => {
    const key = '88d7-4674-b197-cb6c/e057-c5ab-9725-96f1/d791-6eef-d06b-c1b3/d9c1-a524-2dae-d8d8|ed1d-60bf-ee8e-f5e6'
    const furioso = options['e2d6-f4d8-8388-2312']!
    const entry = {
      ...furioso,
      choices: {
        ...furioso.choices,
        [key]: {
          options: {
            'blood-angels.furioso-dreadnought.furioso-dreadnought-storm-bolter': { 'blood-angels.furioso-dreadnought.heavy-flamer': 1 },
          },
        },
      },
    }
    expect(read(entry, 'e2d6-f4d8-8388-2312', key).status).toBe('differs')
  })
})
