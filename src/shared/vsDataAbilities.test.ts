import { expect, it } from 'vitest'
import type { VsDataUnits } from './vsData'
import { abilityParts, abilitySummaryIn, datasheetAbilitySummary, unitsInBook } from './vsDataAbilities'
import { VS_DATA_INDEX, vsDataPart } from './vsDataParts'

const said = (text: string) => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
const grinder = said('Soul Grinder Scuttling Walker')
const onager = said('Onager Scuttling Walker')
const warptime = said('Warptime')
const chaosFire = said('Chaos Titanic Fire Support')
const units: VsDataUnits = {
  units: {
    'grinder-entry': { id: 'chaos-daemons.soul-grinder', sizes: [], models: [], options: [] },
    'karanak-entry': { id: 'chaos-daemons.karanak', sizes: [], models: [], options: [] },
  },
  aliases: {
    'walker-profile': 'adeptus-mechanicus.onager-dunecrawler.scuttling-walker',
    'grinder-entry/walker-profile': 'chaos-daemons.soul-grinder.scuttling-walker',
  },
  abilities: {
    'adeptus-mechanicus.onager-dunecrawler.scuttling-walker': onager,
    'chaos-daemons.soul-grinder.scuttling-walker': grinder,
    'chaos-daemons.soul-grinder.transport': said('Transport'),
    'chaos-space-marines.sorcerer-in-terminator-armour.warptime': warptime,
    'chaos-daemons.shadow-of-chaos': said('Shadow of Chaos'),
  },
}

it('reads a datasheet ability as the record VS Data aliases its BSData profile to', () =>
  expect(datasheetAbilitySummary(units, 'onager-entry', 'walker-profile')).toBe(onager))

it('reads a profile another unit’s record is aliased to as its own unit’s record of that rule', () =>
  expect(
    datasheetAbilitySummary(
      {
        ...units,
        units: { 'titan-entry': { id: 'chaos-titan-legions.chaos-warbringer', sizes: [], models: [], options: [] } },
        aliases: { 'fire-profile': 'titan-legions.warbringer.titanic-fire-support' },
        abilities: {
          'titan-legions.warbringer.titanic-fire-support': said('Imperial Titanic Fire Support'),
          'chaos-titan-legions.chaos-warbringer.titanic-fire-support': chaosFire,
        },
      },
      'titan-entry',
      'fire-profile',
    ),
  ).toBe(chaosFire))

it('reads a profile several datasheets share as the record its own datasheet has', () =>
  expect(datasheetAbilitySummary(units, 'grinder-entry', 'walker-profile')).toBe(grinder))

it('finds a unit’s own record of a name, as its Transport', () =>
  expect(abilitySummaryIn(units, 'grinder-entry', 'Transport')).toBe(units.abilities['chaos-daemons.soul-grinder.transport']))

it('reads a datasheet as the unit its book’s own key names, as a chaos book’s Titan', () =>
  expect(
    unitsInBook(
      {
        ...units,
        units: {
          titan: { id: 'titan-legions.warlord-titan', sizes: [], models: [], options: [] },
          'chaos-book/titan': { id: 'chaos-titan-legions.chaos-warlord-titan', sizes: [], models: [], options: [] },
        },
      },
      'earlier~chaos-book',
    ).units.titan?.id,
  ).toBe('chaos-titan-legions.chaos-warlord-titan'))

it('reads its own faction’s rule of the exact name a datasheet prints, as an army rule’s chip', () =>
  expect(datasheetAbilitySummary(units, 'karanak-entry', undefined, 'Shadow of Chaos')).toBe(
    units.abilities['chaos-daemons.shadow-of-chaos'],
  ))

const upgrade = 'necrons.skyshroud-spearhead.recursive-reanimation-upgrade'
const necrons: VsDataUnits = {
  units: { 'blades-entry': { id: 'necrons.tomb-blades', sizes: [], models: [], options: [] } },
  aliases: {},
  abilities: { [upgrade]: warptime },
}

it('reads an ability by the VS Data id an alert keys it by, where no alias names it', () =>
  expect(datasheetAbilitySummary(necrons, 'blades-entry', upgrade)).toBe(warptime))

it('reads no record for a VS Data id its frozen alias withholds', () =>
  expect(datasheetAbilitySummary({ ...necrons, aliases: { [`blades-entry/${upgrade}`]: '' } }, 'blades-entry', upgrade)).toBeNull())

it('reads each ability from the parts it names as from the whole, one another faction holds included', () => {
  const index = vsDataPart(units, VS_DATA_INDEX)
  const fromParts = (subject: string, id?: string, name?: string) => {
    const parts = abilityParts(index, subject, id).map((part) => vsDataPart(units, part).abilities)
    return datasheetAbilitySummary({ ...index, abilities: Object.assign({}, ...parts) }, subject, id, name)
  }
  const asked: [string, string?, string?][] = [
    ['karanak-entry', 'walker-profile'],
    ['grinder-entry', 'walker-profile'],
    ['grinder-entry', undefined, 'Shadow of Chaos'],
    ['karanak-entry', 'chaos-space-marines.sorcerer-in-terminator-armour.warptime'],
    ['@chaos-daemons', undefined, 'Shadow of Chaos'],
    ['no-entry', 'no-profile', 'Transport'],
  ]
  expect(asked.map((rule) => fromParts(...rule))).toEqual(
    asked.map(([subject, id, name]) => datasheetAbilitySummary(units, subject, id, name)),
  )
  expect(fromParts('karanak-entry', 'walker-profile')).toBe(onager)
})
