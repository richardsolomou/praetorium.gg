import { type Element, Window } from 'happy-dom'
import { describe, expect, it } from 'vitest'
import type { ExportRosterInput } from '../contracts/schemas'
import { structuredRosterFile } from '../core/structuredRosterFile'
import { pricedRosterExport } from '../shared/rosterFiles'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()
const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
/** One Intercessor Squad as the builder first adds it. */
const intercessors = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }

/** The Gladius list of one Intercessor Squad, exported in `format`. */
const exported = (format: ExportRosterInput['format']) =>
  pricedRosterExport({ ...list, name: 'Gladius', disposition: null, units: [intercessors], format }, loaded, null)

/** The elements directly under `parent` called `tag`. */
const under = (parent: Element, tag: string) => [...parent.children].filter((child) => child.tagName.toLowerCase() === tag)
/** The selections directly under `parent`'s own `<selections>`. */
const selectionsOf = (parent: Element) => under(parent, 'selections').flatMap((selections) => under(selections, 'selection'))

/** Each unit the Tabletop Simulator file holds, with its points and its models' counts and wargear. */
const unitsIn = (xml: string) => {
  const roster = new new Window().DOMParser().parseFromString(xml, 'application/xml')
  return [...roster.querySelectorAll('roster > forces > force > selections > selection')].map((unit) => ({
    entryId: unit.getAttribute('entryId'),
    name: unit.getAttribute('name'),
    points: under(unit, 'costs')
      .flatMap((costs) => under(costs, 'cost'))[0]
      ?.getAttribute('value'),
    models: selectionsOf(unit)
      .filter((model) => model.getAttribute('type') === 'model')
      .map((model) => ({
        name: model.getAttribute('name'),
        number: model.getAttribute('number'),
        wargear: selectionsOf(model).map((wargear) => `${wargear.getAttribute('number')}x ${wargear.getAttribute('name')}`),
      })),
  }))
}

describe('a list exported with no BSData definitions', () => {
  it('names its book in the Tabletop Simulator file as BSData last named it, which Yellowscribe reads', () => {
    const xml = exported('ros')?.file.text ?? ''
    expect(xml.match(/<force [^>]*catalogueName="([^"]*)"/)?.[1]).toBe('Imperium - Adeptus Astartes - Space Marines')
  })

  it('writes each unit from VS Data in a well-formed Tabletop Simulator file: its points, models and what each carries', () => {
    const file = exported('ros')?.file
    const roster = new new Window().DOMParser().parseFromString(file?.text ?? '', 'application/xml')
    const carried = (count: number) => [`${count}x Bolt Pistol`, `${count}x Bolt Rifle`, `${count}x Knives and Fists`]
    expect({
      format: structuredRosterFile(file?.text ?? ''),
      error: roster.querySelector('parsererror')?.textContent ?? null,
      units: unitsIn(file?.text ?? ''),
      leftOutOfFile: file?.leftOutOfFile,
    }).toEqual({
      format: 'ros',
      error: null,
      units: [
        {
          entryId: intercessorSquad.entryId,
          name: 'Intercessor Squad',
          points: '85',
          models: [
            { name: 'Intercessor', number: '4', wargear: carried(4) },
            { name: 'Intercessor Sergeant', number: '1', wargear: carried(1) },
          ],
        },
      ],
      leftOutOfFile: [],
    })
  })

  it('names a unit only the release its pick was saved in still fields as left out of the Tabletop Simulator file, and keeps the rest', () => {
    const captain = { entryId: '152d-fdb1-dfcd-2251', unit: 'space-marines.captain-in-gravis-armour' }
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    const earlier = vsOnlyLoaded({
      definitions: {
        unit: {
          [captain.unit]: record('Captain in Gravis Armour', {
            faction: spaceMarines.faction,
            keywords: ['CHARACTER', 'INFANTRY', 'ADEPTUS ASTARTES'],
            sizes: [1],
          }),
        },
        model: {
          [`${captain.unit}.captain`]: record('Captain in Gravis Armour', { unit: captain.unit, min: 1, max: 1, wargear: {} }),
        },
      },
    })
    const kept = { ...loaded, vsRosterIn: (version: string) => (version === 'earlier' ? (earlier.vsRoster ?? null) : null) }
    const retired = { entryId: captain.entryId, rulesVersion: 'earlier', vs: { models: { [`${captain.unit}.captain`]: 1 }, options: {} } }
    const file = pricedRosterExport(
      { ...list, name: 'Gladius', disposition: null, units: [retired, intercessors], format: 'ros' },
      kept,
      null,
    )?.file
    expect([file?.leftOutOfFile, unitsIn(file?.text ?? '').map((unit) => unit.name)]).toEqual([
      ['Captain in Gravis Armour'],
      ['Intercessor Squad'],
    ])
  })
})
