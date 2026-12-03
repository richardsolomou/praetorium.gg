import { describe, expect, it } from 'vitest'
import type { VsDataConstruction } from '../core/vsDataConstruction'
import { vsUnitProblems } from '../core/vsDataUnit'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const unit = 'astra-militarum.cadian-recon-squad'
const id = (name: string) => `${unit}.${name}`
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** The release's records for a Cadian Recon Squad (v0.18.28): IDs, names and numbers. */
const reconRecords: VsDataConstruction['definitions'] = {
  faction: { 'astra-militarum': record('Astra Militarum') },
  unit: {
    [unit]: record('Cadian Recon Squad', {
      faction: 'astra-militarum',
      keywords: ['INFANTRY', 'GRENADES', 'SMOKE', 'IMPERIUM', 'REGIMENT', 'CADIAN RECON SQUAD', 'ASTRA MILITARUM'],
      optionGroups: [
        {
          carrier: id('recon-trooper'),
          max: 1,
          options: [{ option: id('recon-trooper-lasgun') }, { option: id('recon-trooper-loadout') }],
          per: 'carrier',
        },
        {
          max: 4,
          options: [
            { choices: [id('laspistol')], option: id('recon-trooper-lasgun') },
            { choices: [id('long-las')], option: id('recon-trooper-lasgun'), weight: 2 },
          ],
        },
      ],
      sizes: [10],
    }),
  },
  model: {
    [id('recon-sergeant')]: record('Recon Sergeant', {
      max: 1,
      min: 1,
      unit: 'astra-militarum.cadian-recon-squad',
      wargear: { [id('close-combat-weapon')]: 1, [id('lasgun')]: 1 },
    }),
    [id('recon-trooper')]: record('Recon Trooper', {
      max: 9,
      min: 9,
      unit: 'astra-militarum.cadian-recon-squad',
      wargear: { [id('close-combat-weapon')]: 1, [id('lasgun')]: 1 },
    }),
  },
  'roster-option': {
    [id('recon-trooper-lasgun')]: record('Recon Trooper Lasgun', {
      caps: [
        { choices: [id('plasma-gun'), id('meltagun')], max: 1 },
        { choices: [id('autostubber')], max: 1 },
        { choices: [id('laspistol-and-missile-launcher')], max: 1 },
        { choices: [id('laspistol-and-missile-launcher'), id('long-las')], max: 2 },
        { choices: [id('laspistol')], max: 1 },
      ],
      carrier: id('recon-trooper'),
      choices: [id('laspistol'), id('laspistol-and-missile-launcher'), id('plasma-gun'), id('long-las'), id('meltagun'), id('autostubber')],
      choose: { max: 1, min: 0 },
      per: 'carrier',
      replaces: { [id('lasgun')]: 1 },
      unit: 'astra-militarum.cadian-recon-squad',
    }),
    [id('recon-trooper-loadout')]: record('Recon Trooper wargear', {
      caps: [{ choices: [id('vox-caster-and-vox-relay-beacon')], max: 1 }],
      carrier: id('recon-trooper'),
      choices: [id('vox-caster-and-vox-relay-beacon')],
      choose: { max: 1, min: 0 },
      per: 'carrier',
      unit: 'astra-militarum.cadian-recon-squad',
    }),
  },
  wargear: {
    [id('autostubber')]: record('Autostubber'),
    [id('close-combat-weapon')]: record('Close combat weapon'),
    [id('lasgun')]: record('Lasgun'),
    [id('laspistol')]: record('Laspistol'),
    [id('laspistol-and-missile-launcher')]: record('Laspistol and Missile launcher', {
      includes: { [id('laspistol')]: 1, [id('missile-launcher')]: 1 },
    }),
    [id('long-las')]: record('Long-las'),
    [id('meltagun')]: record('Meltagun'),
    [id('missile-launcher')]: record('Missile launcher'),
    [id('plasma-gun')]: record('Plasma gun'),
    [id('vox-caster')]: record('Vox-caster'),
    [id('vox-caster-and-vox-relay-beacon')]: record('Vox-caster and Vox\u2011relay Beacon', {
      includes: { [id('vox-caster')]: 1, [id('vox-relay-beacon')]: 1 },
    }),
    [id('vox-relay-beacon')]: record('Vox\u2011relay Beacon'),
  },
}

/** An Astra Militarum list, and the saved datasheet entry the frozen maps read as the squad. */
const list = { catalogueId: 'b0ae-12a5-c84-ea45', detachmentIds: [] }
const entryId = '39a7-1ea5-9552-d4ba'
const loaded = vsOnlyCatalogue(vsOnlyLoaded({ definitions: reconRecords }))
const definitions = vsDefinitionsOf(loaded)!
const lasgun = id('recon-trooper-lasgun')
const weaponsTeam = { [id('laspistol-and-missile-launcher')]: 1, [id('laspistol')]: 1 }

/** A new squad, as the builder adds it, with its troopers' lasguns swapped for `swaps`. */
function armed(swaps: Record<string, number>) {
  const first = vsFirstPickOf(loaded, list, entryId)
  expect(first, 'a new Cadian Recon Squad starts as a VS Data pick').toBeDefined()
  const picked = { unit, ...first!, options: { ...first!.options, [lasgun]: swaps } }
  return vsUnitProblems(definitions, picked).map((problem) => problem.message)
}

describe('a Cadian Recon Squad added to a list', () => {
  it('takes a weapons team alongside a long-las, as the official app does', () => {
    expect(armed({ ...weaponsTeam, [id('long-las')]: 1 })).toEqual([])
  })

  it('takes two long-las without a weapons team', () => {
    expect(armed({ [id('long-las')]: 2 })).toEqual([])
  })

  // Each refusal breaks one limit alone, so losing any one of them fails its own test.
  it('refuses a second missile launcher', () => {
    expect(armed({ [id('laspistol-and-missile-launcher')]: 2 })).toHaveLength(1)
  })

  it('refuses a second long-las beside the missile launcher', () => {
    expect(armed({ [id('laspistol-and-missile-launcher')]: 1, [id('long-las')]: 2 })).toHaveLength(1)
  })
})
