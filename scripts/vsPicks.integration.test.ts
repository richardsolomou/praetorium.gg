import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import { priceVsRoster } from '../src/core/vsDataRoster'
import { hasWarlordToggle } from '../src/core/unitChoices'
import { datasheetsOf, type LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice, SAVED_DATASHEET_UNAVAILABLE } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { isOfferedDatasheetIn } from '../src/shared/catalogueUnit'
import { isOfferedToLists, isVsUnoffered, vsFirstPickOf } from '../src/shared/vsDataPicks'
import { nameOf, targetOf } from '../src/core/catalogue'
import { nonMatchedPlayKind } from '../src/core/name'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../src/shared/rosterReads'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import { isWeaponProfile } from '../src/core/combatLoadouts'
import type { Datasheet } from '../src/contracts/catalogue'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { completeSteps } from '../src/shared/steps'
import type { VsDataUnits } from '../src/shared/vsData'
import { unitsInBook } from '../src/shared/vsDataAbilities'
import { baseLabel, baseNeeds, pickKinds } from '../src/client/features/rosters/builder/baseNeeds'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const terminators = '13d8-1933-472c-80ed'
const captain = '91e3-a419-8c58-98f5'
const legends = '1bb6-f47f-34a2-7796'
const guilliman = '49fb-cb39-f830-9ee'
const legionaries = 'db9f-5b64-ba4-dcd7'
const immortals = '821d-665-499f-e895'
const lychguard = '902b-16a7-8dcf-af6c'
const sorcerousChampion = '3a0b-a1e5-8fed-038f'
const voidreavers = '94d7-39fb-35da-3a39'
const apothecary = 'a74c-27a6-a054-e13c'
const assaultBrethren = '549e-86b2-b786-c802'
const squad = 'space-marines.terminator-squad'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a pick fielded by VS Data IDs', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let list: { catalogueId: string; detachmentIds: string[] }
  const priced = (...units: RosterPick[]) => calculateRosterPrice({ ...list, disposition: null, limit: 2000, units }, loaded, rules)!.units
  const heavyFlamer = {
    models: { [`${squad}.terminator`]: 9, [`${squad}.terminator-sergeant`]: 1 },
    options: { [`${squad}.terminator-loadout`]: { [`${squad}.heavy-flamer`]: 1 } },
  }

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
    const catalogueId = loaded.factions.find((faction) => faction.name === 'Imperium - Adeptus Astartes - Space Marines')!.id
    list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
  })

  it('costs what VS Data prices its loadout at', () => {
    const vs = priceVsRoster(vsDefinitionsOf(loaded)!, {
      faction: 'space-marines',
      detachments: [loaded.vsRoster!.detachments[list.detachmentIds[0]!]!],
      units: [{ unit: squad, ...heavyFlamer }],
    })
    expect(priced({ entryId: terminators, vs: heavyFlamer })[0]!.points).toBe(vs.units[0]!.points)
  })

  it('fields the size its models add up to', () => {
    expect(priced({ entryId: terminators, vs: heavyFlamer })[0]!.size.models).toBe(10)
  })

  it('carries the wargear its selections give', () => {
    expect(priced({ entryId: terminators, vs: heavyFlamer })[0]!.wargear).toContainEqual({ name: 'Heavy Flamer', count: 1 })
  })

  it('lines up the model that took the swap apart from the rest', () => {
    expect(priced({ entryId: terminators, vs: heavyFlamer })[0]!.modelLines?.map((line) => line.models)).toEqual([8, 1, 1])
  })

  it('holds the Warlord its Warlord model names', () => {
    const vs = { models: {}, options: {}, warlord: 'space-marines.captain.captain' }
    expect(hasWarlordToggle(priced({ entryId: captain, vs })[0]!.toggles)).toBe(true)
  })

  it('keeps the keyword naming its datasheet', () => {
    expect(priced({ entryId: terminators, vs: heavyFlamer })[0]!.keywords).toContain('Terminator Squad')
  })

  it('names an Enhancement of a Detachment the list does not take', () => {
    const vs = { models: {}, options: {}, enhancement: 'space-marines.assault-brethren.imperiums-sword' }
    const other = loaded.detachments.get(list.catalogueId)!.options.find((option) => option.name !== 'Assault Brethren')!
    const errors = calculateRosterPrice(
      { ...list, detachmentIds: [other.id], disposition: null, limit: 2000, units: [{ entryId: captain, vs }] },
      loaded,
      rules,
    )!.errors
    // The list doesn't buy it, so it is named in what it needs rather than built (`boughtEnhancements`).
    expect(errors).toContainEqual(
      expect.objectContaining({ entryId: captain, message: 'Imperium’s Sword needs the Assault Brethren Detachment' }),
    )
  })

  it('offers its options as VS Data writes them', () => {
    const loadout = priced({ entryId: terminators, vs: heavyFlamer })[0]!.choices.find(
      (choice) => choice.key === `${squad}.terminator-loadout`,
    )
    expect(loadout?.options.find((option) => option.id === `${squad}.heavy-flamer`)?.count).toBe(1)
  })

  it('hands the device the records its edits are made against', () => {
    expect(priced({ entryId: terminators, vs: heavyFlamer })[0]!.vs?.unit.id).toBe(squad)
  })

  it('names its allegiance beside its wargear', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith('Chaos Space Marines'))!.id
    const pactbound = loaded.detachments.get(catalogueId)!.options.find((option) => option.name === 'Pactbound Zealots')!
    const vs = {
      models: { 'chaos-space-marines.legionaries.aspiring-champion': 1, 'chaos-space-marines.legionaries.legionary': 4 },
      options: {},
      allegiance: 'chaos-space-marines.pactbound-zealots.nurgle',
    }
    const units = calculateRosterPrice(
      { catalogueId, detachmentIds: [pactbound.id], disposition: null, limit: 2000, units: [{ entryId: legionaries, vs }] },
      loaded,
      rules,
    )!.units
    expect(units[0]!.wargear).toContainEqual({ name: 'Nurgle', count: 1 })
  })

  it('must be the Warlord where its datasheet says so', () => {
    expect(priced({ entryId: guilliman, vs: { models: {}, options: {} } })[0]!.toggles[0]?.required).toBe(true)
  })

  it('simulates the wargear its selections give', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith('Necrons'))!.id
    const vs = {
      models: { 'necrons.immortals.immortal': 5 },
      options: { 'necrons.immortals.immortal-gauss-blaster': { 'necrons.immortals.tesla-carbine': 5 } },
    }
    const unit = rosterCombatant(loaded, rules, { catalogueId, detachmentIds: [], picks: [{ entryId: immortals, vs }], pickIndex: 0 })!
    expect(unit.selected.profiles.some((profile) => profile.name === 'Tesla carbine')).toBe(true)
  })

  // A core ability VS Data types on the datasheet prints no words, so only VS Data's shared record of it gives its effect.
  it('fights with a core ability its datasheet types, as Rangers’ Stealth gives cover', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith('Aeldari'))!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === 'Rangers')!
    const vs = vsFirstPickOf(loaded, { catalogueId, detachmentIds: [] }, entryId)
    // A catalogue pick reads Stealth from BSData's words, with the same effect.
    expect(vs).toBeDefined()
    const unit = rosterCombatant(loaded, rules, { catalogueId, detachmentIds: [], picks: [{ entryId, vs }], pickIndex: 0 })!
    expect(unit.rules.find((rule) => rule.name === 'Stealth')?.reading?.compiled?.choices[0]?.effects).toEqual([
      { role: 'defender', phases: ['ranged'], options: { cover: true } },
    ])
  })

  // A VS line pairs with the printed profile of its own phase, so a weapon printing a ranged and a melee profile of one
  // name keeps one of each, in the order VS Data prints them for a VS pick.
  it('pairs a weapon’s ranged and melee profiles of one name each in its own phase, as Hellflayers’ Lashes of torment', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith('Chaos Daemons'))!.id
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === 'Hellflayers')!
    const vs = vsFirstPickOf(loaded, { catalogueId, detachmentIds: [] }, entryId)
    expect(vs).toBeDefined()
    const lashes = (pick: RosterPick) =>
      rosterCombatant(loaded, rules, { catalogueId, detachmentIds: [], picks: [pick], pickIndex: 0 })!
        .selected.profiles.filter((profile) => profile.name.toLowerCase() === 'lashes of torment')
        .map((profile) => profile.type)
    expect(lashes({ entryId, vs }).toSorted()).toEqual(['Melee Weapons', 'Ranged Weapons'])
    expect(lashes({ entryId })).toEqual(['Ranged Weapons', 'Melee Weapons'])
  })

  // A VS pick fights on the sheet VS Data's records make (`vsOnlySheet`), and its panel reads that sheet, so each takes
  // what the pick's wargear gives from VS Data's records alone (`combatSheetIn`, `vsOwnViews`).
  describe('with what its wargear gives', () => {
    const pickOf = (faction: string, entryId: string, options: Record<string, Record<string, number>>) => {
      const catalogueId = loaded.factions.find((each) => each.name.endsWith(faction))!.id
      const first = vsFirstPickOf(loaded, { catalogueId, detachmentIds: [] }, entryId)
      expect(first).toBeDefined()
      return {
        catalogueId,
        detachmentIds: [],
        entryId,
        picks: [{ entryId, vs: { ...first!, options: { ...first!.options, ...options } } }],
        pickIndex: 0,
      }
    }
    const entryNamed = (faction: string, name: string) => {
      const catalogueId = loaded.factions.find((each) => each.name.endsWith(faction))!.id
      return [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === name)!
    }

    it('fights with an ability it gives, as a Craftworld Warleader’s Cameleoline Cloak gives Stealth', () => {
      const warleader = 'aeldari-2.craftworld-warleader'
      const data = pickOf('Aeldari', entryNamed('Aeldari', 'Craftworld Warleader [Crucible]'), {
        [`${warleader}.specialisms`]: { [`${warleader}.cameleoline-cloak`]: 1 },
      })
      expect(
        rosterCombatant(loaded, rules, data)!.rules.find((rule) => rule.name === 'Stealth')?.reading?.compiled?.choices[0]?.effects,
      ).toEqual([{ role: 'defender', phases: ['ranged'], options: { cover: true } }])
    })

    it('fights on the characteristics it changes, as a Captain’s Relic Shield gives him a sixth wound', () => {
      const data = pickOf('Space Marines', captain, {
        'space-marines.captain.captain-master-crafted-bolter': { 'space-marines.captain.relic-shield': 1 },
      })
      const lines = rosterCombatant(loaded, rules, data)!.selected.profiles.filter((profile) => profile.type === 'Unit')
      expect(lines.map((line) => `${line.name} W ${line.values.find((value) => value.name === 'W')?.value}`)).toEqual(['Captain W 6'])
    })

    it('shows on its panel what it gives its unit, as an Archaeopter Fusilave’s Chaff Launcher gives Smoke', () => {
      const fusilave = 'adeptus-mechanicus.archaeopter-fusilave'
      const data = pickOf('Adeptus Mechanicus', entryNamed('Adeptus Mechanicus', 'Archaeopter Fusilave'), {
        [`${fusilave}.archaeopter-fusilave-command-uplink`]: { [`${fusilave}.chaff-launcher`]: 1 },
      })
      // SMOKE is a keyword, so the panel lists it among the unit's keywords rather than as an ability without text.
      expect(rosterLoadoutDatasheets(loaded, data, rules).selected?.grantedKeywords?.map(({ keyword }) => keyword)).toContain('Smoke')
    })
  })

  describe('with a choice no catalogue option stands for', () => {
    const shownFor = (faction: string, entryId: string, vs: RosterPick['vs']) => {
      const catalogueId = loaded.factions.find((each) => each.name.endsWith(faction))!.id
      const data = { catalogueId, entryId, detachmentIds: [], picks: [{ entryId, vs }], pickIndex: 0 }
      return [
        rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, rules),
        rosterLoadoutDatasheets(loaded, data, rules).selected,
      ]
    }

    it('prints the weapons it gives on its datasheet', () => {
      const vs = {
        models: { 'necrons.lychguard.lychguard': 5 },
        options: { 'necrons.lychguard.lychguard-warscythe': { 'necrons.lychguard.dispersion-shield-and-hyperphase-sword': 5 } },
      }
      const weapons = (sheet: Datasheet | null) =>
        sheet?.profiles.flatMap((profile) => (isWeaponProfile(profile) ? [`${profile.count}x ${profile.name}`] : []))
      expect(shownFor('Necrons', lychguard, vs).map(weapons)).toEqual([['5x Hyperphase sword'], ['5x Hyperphase sword']])
    })

    it('prints one profile of a weapon the datasheet prints for each option, the one its wargear has', () => {
      const vs = {
        models: { 'chaos-space-marines.sorcerous-champion.sorcerous-champion': 1 },
        options: { 'chaos-space-marines.sorcerous-champion.ranged-weapons': { 'chaos-space-marines.sorcerous-champion.combi-bolter': 1 } },
      }
      const combiBolters = (sheet: Datasheet | null) =>
        sheet?.profiles.flatMap((profile) =>
          profile.name === 'Combi-bolter' ? [`${profile.count}x ${profile.values.map(({ value }) => value).join(' ')}`] : [],
        )
      expect(shownFor('Chaos Space Marines', sorcerousChampion, vs).map(combiBolters)).toEqual([
        ['1x 24" 2 2+ 4 0 1 Rapid Fire 2'],
        ['1x 24" 2 2+ 4 0 1 Rapid Fire 2'],
      ])
    })

    // The Voidreaver and the Felarch keep their power swords from different entries, but the pick's sheet is VS Data's,
    // which prints the sword once, carried by both.
    it('prints one power sword line for the models of both kinds that keep one', () => {
      const unit = 'aeldari.corsair-voidreavers'
      const vs = {
        models: { [`${unit}.corsair-voidreaver`]: 4, [`${unit}.voidreaver-felarch`]: 1 },
        options: { [`${unit}.corsair-voidreaver-power-sword-and-shuriken-pistol`]: { [`${unit}.shuriken-rifle`]: 3 } },
      }
      const swords = (sheet: Datasheet | null) =>
        sheet?.profiles.flatMap((profile) => (profile.name === 'Power sword' ? [profile.count] : []))
      expect(shownFor('Aeldari', voidreavers, vs).map(swords)).toEqual([[2], [2]])
    })
  })

  describe('with the weapon its Enhancement gives', () => {
    const vs = {
      models: { 'space-marines.apothecary.apothecary': 1 },
      options: {},
      enhancement: 'space-marines.assault-brethren.imperiums-sword',
    }
    const apothecaryWithSword = () =>
      rosterCombatant(loaded, rules, { ...list, detachmentIds: [assaultBrethren], picks: [{ entryId: apothecary, vs }], pickIndex: 0 })!

    it('carries it', () => {
      expect(apothecaryWithSword().carriers.flatMap((carrier) => carrier.weapons.map((weapon) => weapon.name))).toContain(
        'Imperium’s Sword',
      )
    })

    it('prints its profile', () => {
      expect(apothecaryWithSword().selected.profiles.some((profile) => profile.name === 'Imperium’s Sword')).toBe(true)
    })
  })

  it('names the Enhancement its Detachment gives it beside the points it costs', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith('Necrons'))!.id
    const pantheon = loaded.detachments.get(catalogueId)!.options.find((option) => option.name === 'Pantheon of Woe')!
    const voidDragon = Object.entries(loaded.vsRoster!.units).find(([, unit]) => unit === 'necrons.ctan-shard-of-the-void-dragon')![0]
    const units = calculateRosterPrice(
      { catalogueId, detachmentIds: [pantheon.id], disposition: null, limit: 2000, units: [{ entryId: voidDragon }] },
      loaded,
      rules,
    )!.units
    expect(units[0]!.fixedEnhancements).toContainEqual(expect.objectContaining({ name: 'Animus Damper', points: 35 }))
  })

  describe('the keywords its wargear and upgrades grant', () => {
    const unitOf = (faction: string, unit: string, vs: RosterPick['vs'], detachment?: string) => {
      const catalogueId = loaded.factions.find((candidate) => candidate.name.endsWith(faction))!.id
      const entryId = Object.entries(loaded.vsRoster!.units).find(([, id]) => id === unit)![0]
      const options = loaded.detachments.get(catalogueId)!.options
      const detachmentIds = [(detachment ? options.find((option) => option.name === detachment) : options[0])!.id]
      const roster = { catalogueId, detachmentIds, disposition: null, limit: 2000, units: [{ entryId, vs }] }
      return calculateRosterPrice(roster, loaded, rules)!.units[0]!
    }
    const keywordsOf = (...args: Parameters<typeof unitOf>) => unitOf(...args).keywords

    it('gives a Broadside with a Marker Drone Markerlight', () => {
      const vs = {
        models: {},
        options: { 'tau-empire.broadside-battlesuits.broadside-shasvre-wargear': { 'tau-empire.broadside-battlesuits.marker-drone': 1 } },
      }
      expect(keywordsOf("T'au Empire", 'tau-empire.broadside-battlesuits', vs)).toContain('Markerlight')
    })

    it('gives Hellions with a Phantasm Grenade Launcher Smoke and Grenades', () => {
      const vs = { models: {}, options: { 'drukhari.hellions.helliarch-wargear-2': { 'drukhari.hellions.phantasm-grenade-launcher': 1 } } }
      expect(keywordsOf('Drukhari', 'drukhari.hellions', vs)).toEqual(expect.arrayContaining(['Smoke', 'Grenades']))
    })

    it('gives Achilles Ridgerunners carrying a Spotter in place of the Flare Launcher no Smoke', () => {
      const ridgerunners = 'genestealer-cults.achilles-ridgerunners'
      const vs = { models: {}, options: { [`${ridgerunners}.achilles-ridgerunner-flare-launcher`]: { [`${ridgerunners}.spotter`]: 1 } } }
      expect(unitOf('Genestealer Cults', ridgerunners, vs)).toMatchObject({
        wargear: expect.arrayContaining([{ name: 'Spotter', count: 1 }]),
        keywords: expect.not.arrayContaining(['Smoke']),
      })
    })

    it('gives a Wazbom Blastajet with the Flyboss upgrade Character', () => {
      const vs = { models: {}, options: {}, enhancement: 'orks.flyboyz.flyboss-upgrade' }
      expect(keywordsOf('Orks', 'orks.wazbom-blastajet', vs, 'Flyboyz')).toContain('Character')
    })
  })

  describe('the points of wargear a datasheet carries by default', () => {
    const pointsOf = (faction: string, unit: string, pick: Omit<RosterPick, 'entryId'> = {}) => {
      const catalogueId = loaded.factions.find((candidate) => candidate.name.endsWith(faction))!.id
      const entryId = Object.entries(loaded.vsRoster!.units).find(([, id]) => id === unit)![0]
      const detachmentIds = [loaded.detachments.get(catalogueId)!.options[0]!.id]
      const roster = { catalogueId, detachmentIds, disposition: null, limit: 2000, units: [{ entryId, ...pick }] }
      return calculateRosterPrice(roster, loaded, rules)!.units[0]!.points
    }
    const valiant = 'black-templars.gladiator-valiant'
    const thirdMelta = { [`${valiant}.gladiator-valiant-wargear`]: { [`${valiant}.multi-melta`]: 1 } }

    // MFM 1.7's app build charges the Valiant's two standard multi-meltas, which MFM 1.6's left free.
    it('charges a Black Templars Gladiator Valiant built from the catalogue for its two standard multi-meltas', () => {
      expect(pointsOf('Black Templars', valiant)).toBe(165)
    })

    it('charges a Black Templars Gladiator Valiant fielded by VS Data IDs for its two standard multi-meltas', () => {
      expect(pointsOf('Black Templars', valiant, { vs: { models: {}, options: {} } })).toBe(165)
    })

    it('charges a Black Templars Gladiator Valiant built from the catalogue for a third multi-melta', () => {
      expect(pointsOf('Black Templars', valiant, { spreads: { '4e12-0e6e-622d-3914': { '8968-b002-7d15-3ab0': 3 } } })).toBe(175)
    })

    it('charges a Black Templars Gladiator Valiant fielded by VS Data IDs for a third multi-melta', () => {
      expect(pointsOf('Black Templars', valiant, { vs: { models: {}, options: thirdMelta } })).toBe(175)
    })

    it('still charges a Ravager for the dark lances it carries by default', () => {
      expect(pointsOf('Drukhari', 'drukhari.ravager', { vs: { models: {}, options: {} } })).toBe(125)
    })
  })

  it('builds from the catalogue where VS Data does not field the datasheet', () => {
    const vs = { models: { nothing: 3 }, options: {} }
    expect(priced({ entryId: legends, vs })[0]!.size.models).toBe(priced({ entryId: legends })[0]!.size.models)
  })
})

/**
 * The current rules version offers no list a datasheet without a VS Data unit (`isOfferedDatasheetIn`, `isOfferedToLists`),
 * so one a catalogue refresh adds or gives a new ID before `catalogue/legacy-ids/units.json` maps it would leave the picker
 * unnoticed. What the catalogue offers is read from the same snapshot's BSData alone: a datasheet neither it nor its target
 * hides, no Reference page, and none of the mission-only battlefield assets Unaligned Forces files.
 */
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the datasheets the current rules version offers a list', () => {
  let loaded: LoadedCatalogue

  beforeAll(() => {
    loaded = sharedSnapshot(directory).catalogue
  })

  it('hold every datasheet the catalogue offers, unless its VS Data unit is left out on purpose', () => {
    expect(loaded.vs).toBeDefined()
    const catalogueOffers = (entry: NonNullable<ReturnType<typeof loaded.index.definitions.get>>) => {
      const target = targetOf(entry, loaded.index.definitions)
      const owner = loaded.index.catalogueOf.get(target.id)
      return (
        !entry.hidden &&
        !target.hidden &&
        // Unaligned Forces' mission-only battlefield assets; its Legends fortifications count, as their names mark them.
        !(
          owner &&
          loaded.index.catalogues.get(owner)?.name === 'Unaligned Forces' &&
          !nonMatchedPlayKind(nameOf(entry, loaded.index.definitions))
        ) &&
        ![...(entry.categoryLinks ?? []), ...(target.categoryLinks ?? [])].some((link) => link.primary && link.name === 'Reference')
      )
    }
    const dropped = loaded.factions.flatMap((book) =>
      [...datasheetsOf(loaded.index, book.id)].flatMap((entryId) => {
        const entry = loaded.index.definitions.get(entryId)
        if (!entry || !catalogueOffers(entry)) return []
        if (isOfferedDatasheetIn(loaded, book.id, entryId, entry, true) && isOfferedToLists(loaded, book.id, entryId)) return []
        return isVsUnoffered(loaded, loaded.vs?.saved.unit(book.id, entryId))
          ? []
          : [`${book.name}: ${nameOf(entry, loaded.index.definitions)}`]
      }),
    )
    expect(dropped).toEqual([])
  })
})

describe.skipIf(!fs.existsSync(path.join(directory, 'summaries')))('the bases a saved VS pick needs', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let served: VsDataUnits

  // Run alone, this suite loads the catalogue cold, and VS Data summaries keep their own cache whatever ran before it: either
  // load inside the test can exceed the 30s test timeout.
  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
    served = completeSteps(vsDataSummariesSteps(directory, []))!.unitsIn(null)
  }, 180_000)

  // A list's Boyz as the roster editor saves them, read as it counts their bases: the pinned release gives a Boy and a Nob
  // one size each, where an older one offered every model a choice of two.
  it('stands each Boy on 32mm and the Nob on 40mm', () => {
    const catalogueId = 'a55f-b7b3-6c65-a05f'
    const pick = { entryId: '187-93d6-1ac7-dbde', vs: { models: { 'orks.boyz.boy': 9, 'orks.boyz.nob': 1 }, options: {} } }
    const list = { catalogueId, detachmentIds: [], picks: [pick] }
    const unit = calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: list.picks }, loaded, rules)!.units[0]!
    const sheets = rosterLoadoutDatasheets(loaded, { ...list, entryId: pick.entryId, pickIndex: 0 }, rules)
    // The editor's own read of the pick's VS Data unit: the served units by datasheet entry, as its book reads them.
    const units = unitsInBook(served, catalogueId)
    const needs = baseNeeds(units.units[pick.entryId]!.bases, pickKinds(unit, sheets, true), unit.size.models)
    expect(needs?.map((need) => [need.count, need.sizes.map((size) => baseLabel(size).size), need.who])).toEqual([
      [9, ['32mm'], 'Boy ×9'],
      [1, ['40mm'], 'Nob'],
    ])
  })
})

// An allied pick saved under a retired rules version names its book with that version's prefix in a list of the bare
// book, and its datasheet only that version's key maps (`retiredUnitKeys`). It holds no tree build, so it runs on a
// VS-only catalogue too.
describe.skipIf(!fs.existsSync(directory))('a pick of a retired version’s datasheet in its own book', () => {
  const custodes = '1f19-6509-d906-ca10'

  it.each([
    ['5874-5546-e4b2-4724', 'adeptus-custodes.aquilon-terminators-with-solarite-power-gauntlets', 'aquilon-custodians'],
    ['15e2-1903-8d94-f574', 'adeptus-custodes.venatari-with-verutum-lances', 'venatari'],
  ])('builds and prices %s as its current unit', (entryId, unit, model) => {
    const { catalogue: loaded, rules } = sharedSnapshot(directory)
    const priced = calculateRosterPrice(
      {
        catalogueId: custodes,
        detachmentIds: [loaded.detachments.get(custodes)!.options[0]!.id],
        disposition: null,
        limit: 2000,
        units: [{ entryId, catalogueId: `marine-points-1013~${custodes}`, vs: { models: { [`${unit}.${model}`]: 3 }, options: {} } }],
      },
      loaded,
      rules,
    )!
    expect(priced.units[0]?.vs?.unit.id).toBe(unit)
    expect(priced.units[0]?.points).toBeGreaterThan(0)
    expect(priced.errors.map((error) => error.message)).not.toContain(SAVED_DATASHEET_UNAVAILABLE)
  })
})
