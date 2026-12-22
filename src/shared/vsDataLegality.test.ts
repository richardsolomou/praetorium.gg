import { describe, expect, it } from 'vitest'
import {
  abilityRecordFacts,
  vsDataChecks,
  vsDataDetachmentsOffering,
  vsRosterData,
  vsDataErrors,
  vsDataWithoutDetachments,
  vsPickErrors,
  vsRosterDefinitions,
  vsRuleCombatOf,
  type CheckedUnit,
  vsDataCheck,
} from './vsDataLegality'
import { factsKey } from '../core/textFacts'
import { textToken } from '../core/sourceText'
import { textFactsOfVsData } from './vsDataEffects'
import { checkVsRoster, keywordsOf, vsUnitAllowance, type VsRoster } from '../core/vsDataRoster'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const data = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      faction: {
        host: record('Host', {
          allies: [
            { units: ['other.scout'], points: [{ battleSize: 'small', max: 100 }] },
            { units: ['other.warden', 'host.seer'], detachments: ['host.vigil'] },
          ],
        }),
        other: record('Other', {}),
        titan: record('Titan', {}),
        engines: record('Engines', { withoutDetachments: { warlords: [], dispositions: ['pack.take-and-hold'] } }),
        relics: record('Relics', { withoutDetachments: { warlords: [], dispositions: [] } }),
      },
      'battle-size': { small: record('Small', { points: 1000, enhancements: 1 }) },
      detachment: {
        'host.guard': record('Guard', { faction: 'host', group: 'SHIELD HOST' }),
        'host.vigil': record('Vigil', { faction: 'host' }),
        'host.watch': record('Watch', { faction: 'host', group: 'SHIELD HOST' }),
        'other.raid': record('Raid', { faction: 'other' }),
      },
      allegiance: { 'host.mark.fire': record('Fire', {}) },
      unit: {
        'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [10, 20] }),
        'host.lord': record('Lord', {
          faction: 'host',
          keywords: ['CHARACTER', 'INFANTRY'],
          sizes: [1],
          allegiances: [{ choices: ['host.mark.fire'], required: true }],
        }),
        'engines.walker': record('Walker', { faction: 'engines', keywords: ['TITANIC'], sizes: [1] }),
        'other.fort': record('Fort', { faction: 'other', keywords: ['FORTIFICATION'], sizes: [1], legends: true }),
        'titan.walker': record('Walker', { faction: 'titan', keywords: ['TITANIC'], sizes: [1] }),
        'host.squad': record('Squad', {
          faction: 'host',
          keywords: ['INFANTRY'],
          sizes: [5, 10],
          uniformOptions: [['host.squad.trooper-carbines', 'host.squad.sergeant-carbine']],
          optionGroups: [
            {
              max: 1,
              options: [
                { option: 'host.squad.guns', choices: ['host.squad.melta'] },
                { option: 'host.squad.rokkits', choices: ['host.squad.melta'] },
              ],
            },
          ],
        }),
        'host.chariot': record('Chariot', {
          faction: 'host',
          keywords: ['MOUNTED'],
          sizes: [1],
          optionGroups: [
            {
              max: 2,
              options: [
                { option: 'host.chariot.patron', choices: ['host.chariot.blood'], weight: 2 },
                { option: 'host.chariot.weapons', choices: ['host.chariot.axle', 'host.chariot.tongue'] },
              ],
            },
          ],
        }),
        // VS Data marks a Crucible copy on its record, which is what leaves it to the catalogue, not its name.
        'other.agent': record('Agent', { faction: 'other', keywords: ['INFANTRY'], sizes: [1], crucible: true }),
        'other.envoy': record('Envoy', { faction: 'other', keywords: ['INFANTRY'], sizes: [1] }),
        'other.warden': record('Warden', { faction: 'other', keywords: ['INFANTRY'], sizes: [1] }),
        'host.seer': record('Seer', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }),
        // The army's own Crucible datasheets, which share no keyword; the Hermit also has a copy limit of its own.
        'host.champion': record('Champion', { faction: 'host', keywords: ['INFANTRY'], sizes: [1], crucible: true }),
        'host.duelist': record('Duelist', { faction: 'host', keywords: ['MOUNTED'], sizes: [1], crucible: true }),
        'host.hermit': record('Hermit', { faction: 'host', keywords: ['INFANTRY'], sizes: [1], crucible: true, perRoster: 1 }),
        'host.zealot': record('Zealot', { faction: 'host', keywords: ['BEASTS'], sizes: [1], crucible: true }),
        'other.scout': record('Scout', { faction: 'other', keywords: ['INFANTRY'], sizes: [1] }),
      },
      'roster-option': {
        'host.squad.guns': record('Trooper guns', {
          unit: 'host.squad',
          carrier: 'host.squad.trooper',
          per: 'carrier',
          choose: { min: 0, max: 1 },
          choices: ['host.squad.plasma', 'host.squad.melta'],
          caps: [{ choices: ['host.squad.plasma'], max: 1 }],
        }),
        'host.squad.rokkits': record('Rokkits', {
          unit: 'host.squad',
          carrier: 'host.squad.trooper',
          per: 'carrier',
          choose: { min: 0, max: 1 },
          choices: ['host.squad.pulsa', 'host.squad.melta'],
          caps: [{ choices: ['host.squad.pulsa', 'host.squad.melta'], max: 1 }],
        }),
        'host.squad.trooper-carbines': record('Trooper carbines', {
          unit: 'host.squad',
          carrier: 'host.squad.trooper',
          per: 'carrier',
          uniform: true,
          choose: { min: 0, max: 1 },
          choices: ['host.squad.ember', 'host.squad.ash'],
        }),
        'host.squad.sergeant-carbine': record('Sergeant carbine', {
          unit: 'host.squad',
          carrier: 'host.squad.sergeant',
          per: 'carrier',
          uniform: true,
          choose: { min: 0, max: 1 },
          choices: ['host.squad.ember', 'host.squad.ash'],
        }),
        'host.chariot.patron': record('Patron', {
          unit: 'host.chariot',
          choose: { min: 0, max: 1 },
          choices: ['host.chariot.blood'],
        }),
        'host.chariot.weapons': record('Melee weapons', {
          unit: 'host.chariot',
          choose: { min: 0, max: 2 },
          choices: ['host.chariot.axle', 'host.chariot.tongue'],
        }),
        'host.squad.scope': record('Scope', {
          unit: 'host.squad',
          choose: { min: 0, max: 1 },
          choices: ['host.squad.sight'],
          requires: { option: 'host.squad.guns', choices: ['host.squad.plasma'] },
        }),
        'host.squad.oath': record('Oath', {
          unit: 'host.squad',
          choose: { min: 0, max: 1 },
          choices: ['host.squad.vow'],
          requires: { factions: ['other'] },
        }),
      },
      wargear: {
        'host.squad.plasma': record('Plasma gun', {}),
        'host.squad.melta': record('Meltagun', {}),
        'host.squad.sight': record('Sight', {}),
        'host.squad.vow': record('Vow', {}),
        'host.squad.ember': record('Ember carbine', {}),
        'host.squad.ash': record('Ash carbine', {}),
        'host.squad.pulsa': record('Pulsa Rokkit (Once per battle, per unit)', {}),
        'host.chariot.blood': record('Daemon of Blood', {}),
        'host.chariot.axle': record('Bladed axle', {}),
        'host.chariot.tongue': record('Lashing tongue', {}),
      },
      model: {
        'host.mob.grunt': record('Grunt', { unit: 'host.mob', min: 10, max: 20, wargear: {} }),
        'host.lord.lord': record('Lord', { unit: 'host.lord', min: 1, max: 1, wargear: {} }),
        'host.squad.sergeant': record('Sergeant', { unit: 'host.squad', min: 1, max: 1, wargear: {} }),
        'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 4, max: 9, wargear: {} }),
        'host.chariot.chariot': record('Chariot', { unit: 'host.chariot', min: 1, max: 1, wargear: {} }),
      },
      enhancement: {
        'host.guard.crown': record('Crown', {
          detachment: 'host.guard',
          type: 'model',
          eligibility: { anyOf: [{ keywords: ['CHARACTER'] }] },
        }),
      },
    },
  },
  {
    books: { 'bs-host': 'host', 'bs-titan': 'titan', 'bs-engines': 'engines', 'bs-relics': 'relics' },
    detachments: { 'bs-guard': 'host.guard', 'bs-vigil': 'host.vigil', 'bs-watch': 'host.watch', 'bs-raid': 'other.raid' },
    units: {
      'bs-mob': 'host.mob',
      'bs-lord': 'host.lord',
      'bs-fort': 'other.fort',
      'bs-titan/bs-mob': 'titan.walker',
      'bs-walker': 'engines.walker',
      'bs-squad': 'host.squad',
      'bs-chariot': 'host.chariot',
      'bs-agent': 'other.agent',
      'bs-envoy': 'other.envoy',
      'bs-scout': 'other.scout',
      'bs-warden': 'other.warden',
      'bs-seer': 'host.seer',
      'bs-champion': 'host.champion',
      'bs-duelist': 'host.duelist',
      'bs-hermit': 'host.hermit',
      'bs-zealot': 'host.zealot',
    },
    enhancements: {
      'host.guard/bs-crown': 'host.guard.crown',
      'host.guard/bs-fire': 'host.guard.crown',
      'host.guard/bs-gone': 'host.guard.gone',
    },
  },
  null,
  (id) =>
    ({
      'bs-mob': 'Mob',
      'bs-lord': 'Lord',
      'bs-fort': 'Fort [Legends]',
      'bs-walker': 'Walker',
      'bs-squad': 'Squad',
      'bs-chariot': 'Chariot',
      'bs-agent': 'Agent',
      'bs-envoy': 'Envoy [Crucible]',
      'bs-scout': 'Scout',
      'bs-warden': 'Warden',
      'bs-seer': 'Seer',
      'bs-champion': 'Champion [Crucible]',
      'bs-duelist': 'Duelist [Crucible]',
      'bs-hermit': 'Hermit [Crucible]',
      'bs-zealot': 'Zealot [Crucible]',
    })[id],
)
const unit = (over: Partial<CheckedUnit> & Pick<CheckedUnit, 'entryId'>): CheckedUnit => ({
  key: 0,
  name: over.entryId,
  size: { models: 1, min: 1, max: 1 },
  toggles: [],
  choices: [],
  ...over,
})
const option = (id: string, name: string) => ({ name: 'Choice', options: [{ id, name, count: 1 }] as never })
const errors = (units: CheckedUnit[], detachmentIds = ['bs-guard']) =>
  vsDataErrors(data, { catalogueId: 'bs-host', detachmentIds, limit: 1000 }, units)

describe('vsDataErrors', () => {
  it('refuses a size the player chose that VS Data does not field', () => {
    expect(errors([unit({ entryId: 'bs-mob', size: { models: 15, min: 10, max: 20 } })])).toEqual([
      { entryId: 'bs-mob', entryName: 'bs-mob', message: 'fields 10 or 20 models, has 15' },
    ])
  })

  it('reads an option VS Data offers as an allegiance as that allegiance, not an Enhancement', () => {
    expect(errors([unit({ entryId: 'bs-lord', choices: [option('bs-fire', 'Mark of Fire')] })])).toEqual([])
  })

  it('asks for an allegiance the builder offers', () => {
    expect(
      errors([
        unit({ entryId: 'bs-lord', choices: [{ name: 'Mark', options: [{ id: 'bs-fire', name: 'Mark of Fire', count: 0 }] as never }] }),
      ]),
    ).toEqual([{ entryId: 'bs-lord', entryName: 'bs-lord', message: 'needs an allegiance' }])
  })

  it('does not ask for an allegiance the builder cannot offer', () => {
    expect(errors([unit({ entryId: 'bs-lord' })])).toEqual([])
  })

  it('refuses a list with no Detachment', () => {
    expect(errors([unit({ entryId: 'bs-mob', size: { models: 10, min: 10, max: 20 } })], [])).toEqual([
      { entryId: 'army', entryName: 'Army', message: 'needs one to three Detachments' },
    ])
  })

  it('refuses allies costing more than their points limit, at what each costs the list', () => {
    expect(errors([unit({ entryId: 'bs-scout', points: 60 }), unit({ entryId: 'bs-scout', points: 60 })])).toContainEqual({
      entryId: 'army',
      entryName: 'Army',
      message: 'allied Other units cost at most 100 points, cost 120',
    })
  })

  it('names the group two Detachments share', () => {
    expect(errors([], ['bs-guard', 'bs-watch'])).toContainEqual({
      entryId: 'army',
      entryName: 'Army',
      message: 'Watch cannot be taken with Guard, as both are SHIELD HOST',
    })
  })

  it('refuses a Detachment to a faction that takes none', () => {
    expect(vsDataErrors(data, { catalogueId: 'bs-engines', detachmentIds: ['bs-raid'], limit: 1000 }, [])).toContainEqual({
      entryId: 'army',
      entryName: 'Army',
      message: 'takes no Detachment',
    })
  })

  it('refuses a borrowed Detachment to a faction that takes none', () => {
    expect(
      vsDataErrors(data, { catalogueId: 'bs-engines', detachmentIds: [], borrowedDetachmentId: 'bs-raid', limit: 1000 }, []),
    ).toContainEqual({ entryId: 'army', entryName: 'Army', message: 'takes no Detachment' })
  })

  it('leaves a list to the catalogue when none of its book’s datasheets reads as its faction’s', () => {
    expect(vsDataErrors(data, { catalogueId: 'bs-relics', detachmentIds: ['bs-raid'], limit: 1000 }, [])).toBeNull()
  })

  it('leaves a list of a faction VS Data gives no Detachments to the catalogue', () => {
    expect(vsDataErrors(data, { catalogueId: 'bs-titan', detachmentIds: [], limit: 1000 }, [])).toBeNull()
  })

  it('leaves a Legends datasheet VS Data files under a faction the army does not ally with to the catalogue', () => {
    expect(errors([unit({ entryId: 'bs-fort' })])).toEqual([])
  })

  it('leaves a Crucible datasheet VS Data files under a faction the army does not ally with to the catalogue', () => {
    // The record marks it Crucible; its name says nothing.
    expect(errors([unit({ entryId: 'bs-agent', name: 'Agent' })])).toEqual([])
  })

  it('leaves a Titan VS Data files under a faction the army does not ally with to the catalogue', () => {
    expect(errors([unit({ entryId: 'bs-walker' })])).toEqual([])
  })

  it('refuses a datasheet of a faction the army does not ally with', () => {
    // Its name claims Crucible; its record does not, so it is refused as any other faction's datasheet.
    expect(errors([unit({ entryId: 'bs-envoy', name: 'Envoy [Crucible]' })])).toEqual([
      { entryId: 'bs-envoy', entryName: 'Envoy [Crucible]', message: 'cannot be taken by this army' },
    ])
  })

  describe('Crucible units', () => {
    const crucible = (...entryIds: string[]) => entryIds.map((entryId) => unit({ entryId }))
    const cap = (entryId: string) => ({
      entryId,
      entryName: entryId,
      message: 'a roster holds at most 3 Crucible units across all datasheets',
    })

    it('takes three from different Crucible datasheets', () => {
      expect(errors(crucible('bs-champion', 'bs-duelist', 'bs-hermit'))).toEqual([])
    })

    it('refuses a fourth, whether from another Crucible datasheet or one already taken', () => {
      expect(errors(crucible('bs-champion', 'bs-duelist', 'bs-hermit', 'bs-zealot'))).toEqual([cap('bs-zealot')])
      expect(errors(crucible('bs-champion', 'bs-duelist', 'bs-zealot', 'bs-champion'))).toEqual([cap('bs-champion')])
    })

    it('counts only Crucible units towards the cap', () => {
      // The Seer needs the Vigil Detachment, so the list takes it to field one legal non-Crucible unit.
      expect(errors([...crucible('bs-champion', 'bs-duelist', 'bs-hermit'), unit({ entryId: 'bs-seer' })], ['bs-vigil'])).toEqual([])
    })

    it('keeps a Crucible datasheet’s own copy limit apart from the cap', () => {
      expect(errors(crucible('bs-hermit', 'bs-hermit', 'bs-champion'))).toEqual([
        { entryId: 'bs-hermit', entryName: 'bs-hermit', message: 'is limited to 1 per roster' },
      ])
    })

    it('allows each Crucible datasheet as many copies in all as the cap leaves, its own held copies included', () => {
      const list = { catalogueId: 'bs-host', detachmentIds: ['bs-guard'], limit: 1000 }
      const checked = vsDataCheck(data, list, crucible('bs-champion', 'bs-duelist'))!
      expect(vsUnitAllowance(checked.definitions, checked.roster, 'host.champion').limit).toBe(2)
      expect(vsUnitAllowance(checked.definitions, checked.roster, 'host.zealot').limit).toBe(1)
    })

    it('offers no further Crucible unit once three are taken', () => {
      const list = { catalogueId: 'bs-host', detachmentIds: ['bs-guard'], limit: 1000 }
      const checked = vsDataCheck(data, list, crucible('bs-champion', 'bs-duelist', 'bs-hermit'))!
      expect(vsUnitAllowance(checked.definitions, checked.roster, 'host.zealot').limit).toBe(0)
      expect(vsUnitAllowance(checked.definitions, checked.roster, 'host.seer').limit).toBeNull()
    })
  })

  it('leaves a list with another faction’s Detachment to the catalogue', () => {
    expect(errors([unit({ entryId: 'bs-mob', size: { models: 15, min: 10, max: 20 } })], ['bs-raid'])).toBeNull()
  })

  describe('a unit fielded by VS Data IDs', () => {
    const squad = (vs: Partial<NonNullable<CheckedUnit['vs']>>) =>
      unit({
        entryId: 'bs-squad',
        name: 'Squad',
        vs: { unit: 'host.squad', models: { 'host.squad.sergeant': 1, 'host.squad.trooper': 4 }, options: {}, ...vs },
      })

    it('is checked on its own model counts', () => {
      expect(errors([squad({ models: { 'host.squad.sergeant': 1, 'host.squad.trooper': 10 } })])).toContainEqual({
        entryId: 'bs-squad',
        entryName: 'Squad',
        message: 'fields at most 9 Trooper models, has 10',
      })
    })

    it('is checked on a cap its wargear breaks', () => {
      expect(errors([squad({ options: { 'host.squad.guns': { 'host.squad.plasma': 2 } } })])).toEqual([
        { entryId: 'bs-squad', entryName: 'Squad', message: 'takes at most 1 Plasma gun, has 2' },
      ])
    })

    it('names each capped wargear whole, commas and all', () => {
      expect(errors([squad({ options: { 'host.squad.rokkits': { 'host.squad.pulsa': 1, 'host.squad.melta': 1 } } })])).toEqual([
        { entryId: 'bs-squad', entryName: 'Squad', message: 'takes at most 1 Pulsa Rokkit (Once per battle, per unit) or Meltagun, has 2' },
      ])
    })

    it('names each choice a weighted limit counts, with its weight', () => {
      const chariot = unit({
        entryId: 'bs-chariot',
        name: 'Chariot',
        vs: {
          unit: 'host.chariot',
          models: { 'host.chariot.chariot': 1 },
          options: { 'host.chariot.patron': { 'host.chariot.blood': 1 }, 'host.chariot.weapons': { 'host.chariot.axle': 1 } },
        },
      })
      expect(errors([chariot])).toEqual([
        {
          entryId: 'bs-chariot',
          entryName: 'Chariot',
          message: 'takes at most 2 Daemon of Blood (counts as 2), Bladed axle or Lashing tongue, has 3',
        },
      ])
    })

    it('names the wargear a limit across options counts, not the options', () => {
      const options = { 'host.squad.guns': { 'host.squad.melta': 1 }, 'host.squad.rokkits': { 'host.squad.melta': 1 } }
      expect(errors([squad({ options })])).toContainEqual({
        entryId: 'bs-squad',
        entryName: 'Squad',
        message: 'takes at most 1 Meltagun, has 2',
      })
    })

    it('takes one choice across options its datasheet ties together', () => {
      const options = { 'host.squad.trooper-carbines': { 'host.squad.ember': 4 }, 'host.squad.sergeant-carbine': { 'host.squad.ash': 1 } }
      expect(errors([squad({ options })])).toEqual([
        { entryId: 'bs-squad', entryName: 'Squad', message: 'takes the same choice for Trooper carbines and Sergeant carbine, or none' },
      ])
    })

    it('lets tied options take the same choice', () => {
      const options = { 'host.squad.trooper-carbines': { 'host.squad.ember': 4 }, 'host.squad.sergeant-carbine': { 'host.squad.ember': 1 } }
      expect(errors([squad({ options })])).toEqual([])
    })

    it('is told which wargear an option needs', () => {
      expect(errors([squad({ options: { 'host.squad.scope': { 'host.squad.sight': 1 } } })])).toEqual([
        { entryId: 'bs-squad', entryName: 'Squad', message: 'needs Plasma gun to take Scope' },
      ])
    })

    it('is told it cannot take an option another army takes', () => {
      expect(errors([squad({ options: { 'host.squad.oath': { 'host.squad.vow': 1 } } })])).toEqual([
        { entryId: 'bs-squad', entryName: 'Squad', message: 'cannot take Oath in this army' },
      ])
    })

    it('is told to reselect a choice its datasheet no longer offers', () => {
      expect(errors([squad({ options: { 'host.squad.gone': { 'host.squad.plasma': 1 } } })])).toEqual([
        { entryId: 'bs-squad', entryName: 'Squad', message: 'a saved choice is no longer available; reselect this unit’s options' },
      ])
    })

    it('takes the Enhancement it names, whatever its catalogue choices say', () => {
      expect(
        errors([
          unit({
            entryId: 'bs-mob',
            vs: { unit: 'host.mob', models: { 'host.mob.grunt': 10 }, options: {}, enhancement: 'host.guard.crown' },
          }),
        ]),
      ).toEqual([{ entryId: 'bs-mob', entryName: 'bs-mob', message: 'cannot take Crown' }])
    })

    it('leaves an Enhancement VS Data does not define on a unit it reads by size to the catalogue', () => {
      expect(errors([unit({ entryId: 'bs-lord', choices: [option('bs-gone', 'Gone')] })])).toEqual([])
    })

    it('is checked on its Enhancement in a list VS Data cannot place', () => {
      const lord = unit({ entryId: 'bs-lord', vs: { unit: 'host.lord', models: {}, options: {}, enhancement: 'host.guard.crown' } })
      expect(vsPickErrors(data, { catalogueId: 'bs-titan', detachmentIds: [], limit: 1000 }, [lord])).toContainEqual({
        entryId: 'bs-lord',
        entryName: 'bs-lord',
        message: 'Crown belongs to another detachment',
      })
    })

    it('is checked on its wargear in a list VS Data cannot place', () => {
      expect(
        vsPickErrors(data, { catalogueId: 'bs-titan', detachmentIds: [], limit: 1000 }, [
          squad({ options: { 'host.squad.guns': { 'host.squad.plasma': 2 } } }),
        ]),
      ).toEqual([{ entryId: 'bs-squad', entryName: 'Squad', message: 'takes at most 1 Plasma gun, has 2' }])
    })
  })
})

describe('vsDataChecks', () => {
  it('checks a datasheet as the unit its list’s book reads it as', () => {
    expect([
      vsDataChecks(data, 'bs-titan', { entryId: 'bs-mob', name: 'Mob' }),
      vsDataChecks(data, 'bs-host', { entryId: 'bs-mob', name: 'Mob' }),
    ]).toEqual(['titan.walker', 'host.mob'])
  })
})

describe('vsDataWithoutDetachments', () => {
  it('names the force dispositions of a faction that takes no Detachment', () => {
    expect(vsDataWithoutDetachments(data, 'bs-engines')).toEqual(['take-and-hold'])
  })
})

describe('vsDataDetachmentsOffering', () => {
  const offering = (entryId: string, detachmentIds: string[]) =>
    vsDataDetachmentsOffering(data, { catalogueId: 'bs-host', detachmentIds }, { entryId, name: entryId })

  it('names the Detachment whose ally entry offers an ally the list’s own do not', () => {
    expect(offering('bs-warden', ['bs-guard'])).toEqual(['host.vigil'])
  })

  it('names it for a unit of the army’s own faction that an ally entry binds', () => {
    expect(offering('bs-seer', ['bs-guard'])).toEqual(['host.vigil'])
  })

  it('is null once the list takes that Detachment', () => {
    expect(offering('bs-warden', ['bs-vigil'])).toBeNull()
  })
})

describe('the keywords a rule a unit holds grants', () => {
  const construction = {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}) },
      unit: { 'host.rider': record('Rider', { faction: 'host', keywords: ['INFANTRY'], sizes: [1], wargear: { 'host.rider.flare': 1 } }) },
      model: { 'host.rider.rider': record('Rider', { unit: 'host.rider', min: 1, max: 1, wargear: {} }) },
      wargear: { 'host.rider.flare': record('Flare launcher', { rules: ['host.rider.flare-rule'] }) },
    },
  }
  const picked = { unit: 'host.rider', models: { 'host.rider.rider': 1 } }
  const keywords = (qualifiers: Record<string, unknown>) => {
    const grant = { written: 'Smoke', recipient: 'unit', keyword: true, ...qualifiers }
    const facts = { 'ability:host.rider.flare-rule': { abilityGrants: { matched: true, grants: [grant] } } }
    return keywordsOf(vsRosterDefinitions({ construction, facts } as never), { faction: 'host', detachments: [], units: [picked] }, picked)
  }

  it('gives the unit a keyword the rule grants outright', () => {
    expect(keywords({})).toContain('SMOKE')
  })

  it('keeps off a keyword the rule grants only under a condition', () => {
    expect(keywords({ conditional: true })).not.toContain('SMOKE')
  })
})

// A Detachment rule's keyword grants, read by the rule's VS Data ID from the effect blocks VS Data publishes for it.
describe('the keywords a Detachment rule grants', () => {
  const hostUnit = (name: string, fields: Record<string, unknown>) => record(name, { faction: 'host', sizes: [1], ...fields })
  const construction = {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      faction: { host: record('Host', {}) },
      'battle-size': { 'strike-force': record('Strike Force', { points: 2000, duplicates: 3, enhancements: 4 }) },
      detachment: {
        'host.horde': record('Horde', { faction: 'host', rules: ['host.horde.mob-rule'] }),
        'host.forge': record('Forge', { faction: 'host', rules: ['host.forge.boons'] }),
        'host.court': record('Court', { faction: 'host', rules: ['host.court.chosen'] }),
        'host.hammer': record('Hammer', { faction: 'host', rules: ['host.hammer.command'] }),
        'host.plain': record('Plain', { faction: 'host' }),
      },
      allegiance: { 'host.hammer.character': record('Command tank', {}) },
      unit: {
        // Battleline in the Horde by its own conditional keyword too, as VS Data's units name it beside the rule.
        'host.grunts': hostUnit('Grunts', {
          keywords: ['INFANTRY', 'HOST', 'GRUNTS'],
          conditionalKeywords: [{ keywords: ['BATTLELINE'], when: { detachment: 'host.horde' } }],
          limits: [
            { battleSize: 'strike-force', perRoster: 6, when: { detachment: 'host.horde' } },
            { battleSize: 'strike-force', perRoster: 3 },
          ],
        }),
        'host.brutes': hostUnit('Brutes', { keywords: ['INFANTRY', 'HOST', 'BRUTES'] }),
        // A keyword VS Data spells in another case than the grant's.
        'host.ogres': hostUnit('Ogres', { keywords: ['INFANTRY', 'HOST', 'OGRES', 'Battleline'] }),
        'host.engine': hostUnit('Engine', { keywords: ['VEHICLE', 'HOST', 'ENGINE'] }),
        'host.seer': hostUnit('Seer', {
          keywords: ['INFANTRY', 'CHARACTER', 'HOST'],
          conditionalKeywords: [{ keywords: ['CHOSEN'], when: { detachment: 'host.court' } }],
        }),
        'host.hero': hostUnit('Hero', { keywords: ['INFANTRY', 'CHARACTER', 'EPIC HERO', 'HOST'] }),
        'host.tank': hostUnit('Tank', {
          keywords: ['VEHICLE', 'TITANIC', 'HOST'],
          allegiances: [{ detachment: 'host.hammer', choices: ['host.hammer.character'] }],
          conditionalKeywords: [{ keywords: ['CHARACTER'], when: { allegiance: 'host.hammer.character' } }],
        }),
      },
      model: Object.fromEntries(
        ['grunts', 'brutes', 'ogres', 'engine', 'seer', 'hero', 'tank'].map((name) => [
          `host.${name}.${name}`,
          record(name, { unit: `host.${name}`, min: 1, max: 1, wargear: {} }),
        ]),
      ),
    },
  }
  const facts = {
    'ability:host.horde.mob-rule': textFactsOfVsData({
      grants: { keywords: [{ keyword: 'BATTLELINE', recipientKeywords: ['GRUNTS', 'BRUTES', 'OGRES'], to: 'unit' }] },
    }),
    'ability:host.forge.boons': textFactsOfVsData({
      grants: { keywords: [{ keyword: 'SOUL FORGE', recipientKeywords: ['HOST VEHICLE'], to: 'unit' }] },
    }),
    'ability:host.court.chosen': textFactsOfVsData({
      grants: { keywords: [{ conditional: true, keyword: 'CHOSEN', recipientKeywords: ['HOST'], to: 'unit' }] },
    }),
    'ability:host.hammer.command': textFactsOfVsData({
      grants: { keywords: [{ conditional: true, keyword: 'CHARACTER', recipientKeywords: ['HOST TITANIC'], to: 'unit' }] },
    }),
  }
  const definitions = vsRosterDefinitions({ construction, facts } as never)
  const picked = (name: string, more: Partial<VsRoster['units'][number]> = {}) => ({
    unit: `host.${name}`,
    models: { [`host.${name}.${name}`]: 1 },
    ...more,
  })
  const list = (detachment: string, units: VsRoster['units']): VsRoster => ({
    faction: 'host',
    detachments: [detachment],
    battleSize: 'strike-force',
    units,
  })
  const keywords = (detachment: string, name: string) => keywordsOf(definitions, list(detachment, [picked(name)]), picked(name))
  const codes = (detachment: string, units: VsRoster['units']) =>
    checkVsRoster(definitions, list(detachment, units)).map(({ code }) => code)

  it('makes the units its rule names Battleline, once beside a Battleline keyword of their own in any case, and no other', () => {
    expect(keywords('host.horde', 'brutes')).toContain('BATTLELINE')
    expect(keywords('host.horde', 'grunts').filter((keyword) => keyword === 'BATTLELINE')).toHaveLength(1)
    expect(keywords('host.horde', 'ogres').filter((keyword) => keyword.toUpperCase() === 'BATTLELINE')).toHaveLength(1)
    expect(keywords('host.horde', 'engine')).not.toContain('BATTLELINE')
    expect(keywords('host.plain', 'brutes')).not.toContain('BATTLELINE')
  })

  it('keeps a Battleline unit to six copies in its Detachment and three outside it', () => {
    const grunts = (copies: number) => Array.from({ length: copies }, () => picked('grunts'))
    expect(codes('host.horde', grunts(6))).not.toContain('roster-limit')
    expect(codes('host.horde', grunts(7))).toContain('roster-limit')
    expect(codes('host.plain', grunts(4))).toContain('roster-limit')
  })

  it("gives nothing from a Detachment a list stores but doesn't buy, which the checker still reads", () => {
    // A stale list storing the horde's Detachment while buying none of it.
    const unbought = (units: VsRoster['units']): VsRoster => ({ ...list('host.horde', units), grantingDetachments: [] })
    const grunts = (copies: number) => Array.from({ length: copies }, () => picked('grunts'))
    expect([
      keywordsOf(definitions, unbought([picked('brutes')]), picked('brutes')).includes('BATTLELINE'),
      keywordsOf(definitions, unbought([picked('grunts')]), picked('grunts')).includes('BATTLELINE'),
      checkVsRoster(definitions, unbought(grunts(4))).some(({ code }) => code === 'roster-limit'),
    ]).toEqual([false, false, true])
  })

  it('reaches a unit holding every keyword of a recipient its rule names', () => {
    expect(keywords('host.forge', 'engine')).toContain('SOUL FORGE')
    expect(keywords('host.forge', 'brutes')).not.toContain('SOUL FORGE')
  })

  it('leaves a conditional grant to the units VS Data names it on, never an Epic Hero it leaves out', () => {
    expect(keywords('host.court', 'seer')).toContain('CHOSEN')
    expect(keywords('host.court', 'hero')).not.toContain('CHOSEN')
  })

  it('makes a unit a Character for its Warlord only once it takes the allegiance the conditional grant offers', () => {
    expect(keywords('host.hammer', 'tank')).not.toContain('CHARACTER')
    expect(codes('host.hammer', [picked('tank', { warlord: 'host.tank.tank' })])).toContain('warlord-ineligible')
    const sworn = picked('tank', { warlord: 'host.tank.tank', allegiance: 'host.hammer.character' })
    expect(codes('host.hammer', [sworn])).not.toContain('warlord-ineligible')
  })
})

// A VS pick read in its saved rules version is checked by its datasheet, its Warlord toggle keyed by the model holding it:
// here a SUPREME COMMANDER whose unit's first Character is its herald.
describe('a Warlord a unit checked by its datasheet holds', () => {
  const court = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        // VS Data checks a book only where its faction has a Detachment (`vsDataBook`).
        detachment: { 'host.court': record('Court', { faction: 'host' }) },
        unit: { 'host.throne': record('Throne', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [2] }) },
        model: {
          'host.throne.herald': record('Herald', { unit: 'host.throne', min: 1, max: 1, keywords: ['CHARACTER'], wargear: {} }),
          'host.throne.king': record('King', { unit: 'host.throne', min: 1, max: 1, wargear: {}, warlord: 'required' }),
        },
      },
    },
    { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-throne': 'host.throne' }, enhancements: {} },
    null,
    () => 'Throne',
  )
  const bound = (warlord: string) =>
    vsDataErrors(court, { catalogueId: 'bs-host', detachmentIds: [], limit: 1000 }, [
      unit({ entryId: 'bs-throne', size: { models: 2, min: 2, max: 2 }, toggles: [{ key: warlord, name: 'Warlord', selected: true }] }),
    ])?.filter((error) => error.message.endsWith('must be the warlord'))

  it('is the model its toggle names, so a SUPREME COMMANDER holding it is not told to', () => {
    expect(bound('host.throne.king')).toEqual([])
  })
})

// A Detachment card or an Enhancement option the rules know by its VS Data ID reads its combat by that record, as a
// datasheet's rule does (`heldRecordCombat`): words it prints alike with another record never bring that record's calculation.
describe('vsRuleCombatOf', () => {
  const words = textToken({ file: '0123abcd', transform: 'prose', hash: '0123456789abcdef' })
  const calculated = textFactsOfVsData({
    combat: {
      readings: [
        { choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['melee'], rolls: { hitReroll: 'ones' } }] }], default: 1 },
      ],
      trees: [[{ reading: 0 }]],
      contexts: { 'own.many.known': 0, 'aura.many.known': 0 },
    },
  }).combat!
  const loaded = (own: Record<string, unknown>) => ({
    vsRoster: { facts: { 'ability:own': textFactsOfVsData(own) } } as never,
    index: { textFacts: new Map([[factsKey(words), { combat: calculated }]]) },
  })
  const calculates = (combat: ReturnType<typeof vsRuleCombatOf>) =>
    Boolean(combat?.leaves.some((leaf) => leaf.compiled?.choices.some((choice) => choice.effects.length)))

  it('gives a Detachment card whose own record states no combat block no calculation its shared words join', () => {
    expect(calculates(vsRuleCombatOf(loaded({ references: ['Save Rolls'] }), 'ability:own', words))).toBe(false)
  })

  it('gives an Enhancement option known by its VS Data ID no calculation another record its words join, though its words alone would', () => {
    const own = loaded({ invulnerableSave: { conditional: true, roll: 3 } })
    expect({
      known: calculates(vsRuleCombatOf(own, 'ability:own', words)),
      unknown: calculates(vsRuleCombatOf(own, undefined, words)),
    }).toEqual({
      known: false,
      unknown: true,
    })
  })
})

describe('abilityRecordFacts', () => {
  const facts = (extra: number) => textFactsOfVsData({ options: { allowances: [{ options: 'Contracts', extra }] } })
  const loaded = {
    vsRoster: {
      ...data,
      facts: { 'ability:host.own': facts(1), 'ability:host.sheet': facts(2), 'ability:host.alias': facts(3) },
      abilities: {
        records: {
          byId: { ambitious: 'ability:host.alias' },
          bySheet: { 'warrior/ambitious': 'ability:host.sheet', 'guard/ambitious': null },
        },
        names: {},
      },
    },
  }
  it.each([
    {
      case: 'its own VS Data id, over any record its profile is',
      ability: { id: 'ambitious', vsDataId: 'host.own' },
      sheet: 'warrior',
      held: 'ability:host.own',
    },
    { case: 'the record its profile is on this datasheet', ability: { id: 'ambitious' }, sheet: 'warrior', held: 'ability:host.sheet' },
    { case: 'the record its profile is elsewhere', ability: { id: 'ambitious' }, sheet: 'scout', held: 'ability:host.alias' },
    { case: 'no record where this datasheet holds none', ability: { id: 'ambitious' }, sheet: 'guard', held: undefined },
  ] as const)('reads $case', ({ ability, sheet, held }) =>
    expect(abilityRecordFacts(loaded, ability, sheet)).toBe(held && loaded.vsRoster.facts[held]),
  )
})
