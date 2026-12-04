import { describe, expect, it } from 'vitest'
import { vsCurrentOf } from './vsCurrent'
import { vsRosterData } from './vsDataLegality'
import { vsDefinitionsOf } from './vsDataBuild'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const roster = () =>
  vsRosterData(
    {
      release: 'v0.1.0',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}), other: record('Other', {}) },
        unit: {
          'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
          'other.squad': record('Squad', { faction: 'other', keywords: ['INFANTRY'], sizes: [5] }),
          'host.beast': record('Beast', { faction: 'host', keywords: ['MONSTER'], sizes: [1] }),
        },
        detachment: { 'host.vanguard': record('Vanguard', { faction: 'host' }), 'host.wall': record('Wall', { faction: 'host' }) },
      },
    },
    {
      books: { 'cat-host': 'host', 'cat-other': 'other' },
      // A Detachment can be filed under its own ID and under IDs scoped to a book, as BSData copies one into each chapter.
      detachments: {
        'det-vanguard': 'host.vanguard',
        'profile-detachment-option-cat-host-vanguard': 'host.vanguard',
        'profile-detachment-option-cat-host-wall': 'host.wall',
        'profile-detachment-option-cat-other-wall': 'host.wall',
      },
      // The squad entry is the other faction's own unit in its book.
      units: { squad: 'host.squad', 'cat-other/squad': 'other.squad' },
      // The frozen map files an Enhancement option under its Detachment; one option ID stands for one record in each.
      enhancements: { 'host.vanguard/opt-banner': 'host.vanguard.banner', 'other.raid/opt-banner': 'other.raid.banner' },
    },
    null,
    (id) => ({ squad: 'Squad' })[id],
  )

describe('the current rules version by VS Data IDs', () => {
  const current = vsCurrentOf(roster(), 'mfm-1-6')

  it('names its release and rules version', () => {
    expect([current.release, current.rulesVersion]).toEqual(['v0.1.0', 'mfm-1-6'])
  })

  it('reads a saved datasheet as its unit, as its own book reads it where that differs', () => {
    expect([
      current.saved.unit('cat-host', 'squad'),
      current.saved.unit('cat-other', 'squad'),
      current.saved.unit('cat-host', 'gone'),
    ]).toEqual(['host.squad', 'other.squad', undefined])
  })

  it('reads a unit only VS Data defines by the ID a saved pick names it with', () => {
    expect(current.saved.unit('cat-host', 'vs:host.beast')).toBe('host.beast')
  })

  it("reads a saved book, a rules version's book key and Detachment by their VS Data IDs", () => {
    expect([
      current.saved.faction('cat-host'),
      current.saved.faction('marine-main~cat-other'),
      current.saved.detachment('det-vanguard'),
      current.saved.faction('cat-gone'),
    ]).toEqual(['host', 'other', 'host.vanguard', undefined])
  })

  it('reads a Detachment back as the option IDs lists store, and as the one a book offers', () => {
    expect([
      current.saved.detachmentOptions('host.vanguard').toSorted(),
      current.saved.detachmentOption('cat-host', 'host.vanguard'),
      current.saved.detachmentOption('cat-host', 'host.wall'),
      current.saved.detachmentOption('cat-gone', 'host.wall'),
    ]).toEqual([
      ['det-vanguard', 'profile-detachment-option-cat-host-vanguard'],
      'det-vanguard',
      'profile-detachment-option-cat-host-wall',
      undefined,
    ])
  })

  it('reads a saved Enhancement option under the Detachment it was taken in, as one option stands for one record in each', () => {
    expect([
      current.saved.enhancement('host.vanguard', 'opt-banner'),
      current.saved.enhancement('other.raid', 'opt-banner'),
      current.saved.enhancement('host.vanguard', 'opt-gone'),
    ]).toEqual(['host.vanguard.banner', 'other.raid.banner', undefined])
  })

  it('shares the definitions every other reader of the roster data reads, with the effect facts laid on it after', () => {
    const data = roster()
    const later = vsCurrentOf(data, 'mfm-1-6')
    Object.assign(data, { facts: { 'ability:host.squad.mount': { keywordRemovals: [{ keyword: 'INFANTRY', recipient: 'unit' }] } } })
    expect(later.definitions).toBe(vsDefinitionsOf({ vsRoster: data }))
    expect(later.definitions.keywordChangesOf('host.squad.mount')?.removed).toEqual([{ keyword: 'INFANTRY', recipient: 'unit' }])
  })
})
