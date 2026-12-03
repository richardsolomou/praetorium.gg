import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { vsFirstFielding, vsUnitRecords } from '../../../core/vsDataUnit'
import { definitions } from '../../../core/vsUnit.fixtures'
import { CarrierCheckNotice, CarrierCheckStrip, carrierChecks } from './carrierCheck'

const records = vsUnitRecords(definitions, 'host.squad')!
const { unit: _unit, ...fielded } = vsFirstFielding(definitions, 'host.squad')
const guessed = {
  entryId: 'squad',
  catalogueId: 'host',
  translatedVs: {
    models: fielded.models ?? {},
    options: fielded.options ?? {},
    carrierGuessed: { item: 'host.cannon', kind: 'host.squad.trooper' },
  },
}
const check = { item: 'Cannon', kind: 'Trooper' }

describe('a unit whose carrier a translation guessed', () => {
  it('asks its owner about the item and the kind of model it went on, by name', () => {
    expect(carrierChecks([guessed], [{ vs: records }], true)).toEqual([check])
  })

  it('asks nothing of a reader who cannot change the list', () => {
    expect(carrierChecks([guessed], [{ vs: records }], false)).toEqual([])
  })

  it('is named in the list header', () => {
    expect(renderToStaticMarkup(createElement(CarrierCheckNotice, { checks: [{ unit: 'Squad', check }] }))).toContain(
      'Check which model carries the Cannon in Squad',
    )
  })

  it('offers to keep the item where it went', () => {
    expect(renderToStaticMarkup(createElement(CarrierCheckStrip, { check, onKeep: () => {} }))).toContain('keep it there')
  })
})
