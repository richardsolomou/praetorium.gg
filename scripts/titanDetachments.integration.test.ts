import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice, unavailablePriceSelections } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { savedVersionOf } from '../src/shared/vsDataBuild'
import { vsRosterDefinitions } from '../src/shared/vsDataLegality'
import type { RosterPick } from '../src/core/roster'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a Titan army holding a Detachment', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === name)!.id

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // A Titan army takes no Detachment, so it buys none it holds, and a VS Data pick names its Enhancement itself.
  it('pays for no Enhancement of it on a VS Data pick, which resets without it', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const bloodLegion = loaded.detachments.get(titans)!.options.find((option) => option.name === 'Blood Legion')!.id
    const reaver = pickerUnitsFor(loaded, rules, titans, '').find((unit) => unit.name === 'Reaver Titan')!.id
    const vs = vsFirstPickOf(loaded, { catalogueId: titans, detachmentIds: [] }, reaver)!
    const held = { ...vs, enhancement: 'chaos-daemons.blood-legion.brazenmaw' }
    const list = {
      catalogueId: titans,
      detachmentIds: [bloodLegion],
      disposition: null,
      limit: 3000,
      units: [{ entryId: reaver, vs: held }],
    }
    const price = calculateRosterPrice(list, loaded, rules)!
    expect([
      price.units[0]?.enhancements,
      unavailablePriceSelections(list, loaded),
      // It says which Detachment the Enhancement needs, by the records' names, rather than to reselect it.
      price.errors.filter((error) => error.entryId === reaver).map((error) => error.message),
    ]).toEqual([[], [{ pickIndex: 0, entryId: reaver, kind: 'vs', vs }], ['Brazenmaw needs the Blood Legion Detachment']])
  })

  // Blade Imperator is an Auric Champions Enhancement only the earlier release knows, so a pick stamped with it is built
  // there, and read there: its Detachment isn't one the list buys.
  it('reads a stamped VS Data pick’s Enhancement in the release that builds it', { timeout: 60_000 }, () => {
    const custodes = book('Imperium - Adeptus Custodes')
    const aquilan = loaded.detachments.get(custodes)!.options.find((option) => option.name === 'Aquilan Shield')!.id
    const shieldCaptain = pickerUnitsFor(loaded, rules, custodes, '').find((unit) => unit.name === 'Shield-Captain')!.id
    const vs = vsFirstPickOf(loaded, { catalogueId: custodes, detachmentIds: [aquilan] }, shieldCaptain)!
    const list = { catalogueId: custodes, detachmentIds: [aquilan], disposition: null, limit: 2000 }
    const stamped = calculateRosterPrice(
      {
        ...list,
        units: [
          {
            entryId: shieldCaptain,
            rulesVersion: 'current-rosters',
            vs: { ...vs, enhancement: 'adeptus-custodes.auric-champions.blade-imperator' },
          },
        ],
      },
      loaded,
      rules,
    )!
    const inThatRelease = calculateRosterPrice(
      { ...list, units: [{ entryId: shieldCaptain, vs }] },
      savedVersionOf(loaded, 'current-rosters'),
      rules,
    )!
    expect([
      stamped.points,
      stamped.units[0]?.enhancements,
      stamped.errors.filter((error) => error.entryId === shieldCaptain).map((error) => error.message),
    ]).toEqual([inThatRelease.points, [], ['Blade Imperator needs the Auric Champions Detachment']])
  })

  // A Dark Angels list's Deathwing Knights with Furious Assault, which only Assault Brethren files, beside Gladius.
  it(
    'drops an Upgrade of a Detachment the list doesn’t hold from a spread, and says so beside a retired one in its group',
    { timeout: 60_000 },
    () => {
      const darkAngels = book('Imperium - Adeptus Astartes - Dark Angels')
      const option = (name: string) => loaded.detachments.get(darkAngels)!.options.find((candidate) => candidate.name === name)!.id
      const knights = 'f474-4b0b-6292-38aa'
      const furiousAssault = 'b681-8092-2465-7ba0'
      const priced = (detachment: string, pick: Omit<RosterPick, 'entryId'>) =>
        calculateRosterPrice(
          {
            catalogueId: darkAngels,
            detachmentIds: [option(detachment)],
            disposition: null,
            limit: 2000,
            units: [{ entryId: knights, ...pick }],
          },
          loaded,
          rules,
        )!
      const group = priced('Assault Brethren', {}).units[0]!.choices.find((choice) =>
        choice.options.some((held) => held.id === furiousAssault),
      )!.key
      const held = priced('Gladius Task Force', { spreads: { [group]: { [furiousAssault]: 1, 'retired-option': 1 } } })
      const without = priced('Gladius Task Force', {})
      // A count of none selects nothing, so it neither fails the list nor names the Detachment.
      const none = priced('Gladius Task Force', { spreads: { [group]: { [furiousAssault]: 0 } } })
      expect([
        held.points,
        held.units[0]?.upgrades,
        held.errors.map((error) => error.message),
        none.errors.map((error) => error.message),
      ]).toEqual([
        without.points,
        [],
        [
          'a saved choice is no longer available; reselect this unit’s options',
          'Furious Assault (Upgrade) needs the Assault Brethren Detachment',
        ],
        without.errors.map((error) => error.message),
      ])
    },
  )

  // The Ultramarines' Gladius Task Force and another chapter's copy of it, which the frozen maps read as the same VS Data
  // Detachment and the book doesn't offer.
  const gladius = 'd2dc-693e-b491-b16d'
  const otherChaptersGladius = 'profile-detachment-option-14f0-2e5f-1ef8-7d6a-f367-3240-47c1-7e1a'
  const captainWith = (detachmentIds: string[], enhancement?: string) => {
    const ultramarines = book('Imperium - Adeptus Astartes - Ultramarines')
    const captain = pickerUnitsFor(loaded, rules, ultramarines, '', 2000, [], [gladius]).find(
      (unit) => unit.name === 'Captain in Gravis Armour',
    )!.id
    const vs = vsFirstPickOf(loaded, { catalogueId: ultramarines, detachmentIds: [gladius] }, captain)!
    const list = {
      catalogueId: ultramarines,
      detachmentIds,
      disposition: null,
      limit: 2000,
      units: [{ entryId: captain, vs: { ...vs, enhancement } }],
    }
    return calculateRosterPrice(list, loaded, rules)!
  }

  const offered = (price: ReturnType<typeof captainWith>) =>
    price.units[0]!.choices.filter((choice) => choice.key === 'enhancement').flatMap((choice) => choice.options.map((held) => held.name))

  it('keeps and offers an Enhancement of a Detachment the list buys, and of no copy the book doesn’t offer', { timeout: 60_000 }, () => {
    const standard = 'space-marines.gladius-task-force.standard-of-the-emperor-ascendant'
    expect([
      captainWith([gladius, otherChaptersGladius], standard).units[0]?.enhancements,
      offered(captainWith([gladius])).includes('Artificer Armour'),
      offered(captainWith([otherChaptersGladius])),
    ]).toEqual([['Standard of the Emperor Ascendant'], true, []])
  })

  it('builds no Enhancement of a Detachment the list doesn’t hold', { timeout: 60_000 }, () => {
    expect(captainWith([gladius], 'chaos-daemons.blood-legion.brazenmaw').units[0]?.enhancements).toEqual([])
  })

  // The Agents' Veiled Blade Elimination Force prices a Callidus Assassin apart; an Ultramarines list holds it but can't buy it.
  it('prices a VS Data pick under the Detachments the list buys, not one it only holds', { timeout: 60_000 }, () => {
    const ultramarines = book('Imperium - Adeptus Astartes - Ultramarines')
    const callidus = pickerUnitsFor(loaded, rules, ultramarines, '').find((unit) => unit.name === 'Callidus Assassin')!.id
    const vs = vsFirstPickOf(loaded, { catalogueId: ultramarines, detachmentIds: [gladius] }, callidus)!
    const priced = (detachmentIds: string[]) =>
      calculateRosterPrice(
        { catalogueId: ultramarines, detachmentIds, disposition: null, limit: 2000, units: [{ entryId: callidus, vs }] },
        loaded,
        rules,
      )!.units[0]?.points
    expect([priced([gladius, 'e203-73dc-18d9-f390']), priced([gladius])]).toEqual([100, 100])
  })

  // A Raven Guard Captain in Gravis Armour kept from a retired rules version, with a loadout only that release has, whose
  // saved choice d20d-ff22-a3e1-e78 is Hunter's Instincts there, a Shadowmark Talon Enhancement, and a Stormlance Upgrade now.
  it('reads a kept pick’s catalogue choices in the release that builds it', { timeout: 60_000 }, () => {
    const ravenGuard = book('Imperium - Adeptus Astartes - Raven Guard')
    const unit = 'space-marines.captain-in-gravis-armour'
    const option = `${unit}.captain-in-gravis-armour-master-crafted-power-weapon-and-master-crafted-heavy-bolt-rifle`
    const choice = (vsRosterDefinitions(loaded.vsRosterIn!('legacy-rosters')!).get('roster-option', option)!.data as { choices: string[] })
      .choices[0]!
    const pick = {
      entryId: '152d-fdb1-dfcd-2251',
      rulesVersion: 'legacy-rosters',
      vs: { models: { [`${unit}.captain-in-gravis-armour`]: 1 }, options: { [option]: { [choice]: 1 } } },
    }
    const priced = (held: RosterPick) =>
      calculateRosterPrice(
        { catalogueId: ravenGuard, detachmentIds: ['dd81-2af4-e7d9-bd07'], disposition: null, limit: 2000, units: [held] },
        loaded,
        rules,
      )!.errors.map((error) => error.message)
    expect(priced({ ...pick, choices: { enhancement: 'd20d-ff22-a3e1-e78' } })).toEqual(priced(pick))
  })
})
