import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CombatAnswer, CombatantSnapshot } from '../../../core/combatMatchup'
import { CombatMatchup } from './CombatMatchup'
import { withManualModifiers, withPenalisedHitRoll } from './PhaseWeapons'
import { combatOutcomeEvent } from './useCombatOutcome'
import { matchupModifiers, type MatchupModifiers, withAttackerCommandReroll, withDefenderCommandReroll } from './matchupModifiers'
import type { CombatAdjustments } from '../../../core/combatAdjustments'
import { ignoredAdjustments } from '../../../core/combatAdjustmentEffects'
import { combatMatchup } from '../../../core/combatMatchup'
import { datasheetFixture } from '../../../core/datasheet.fixtures'

it('records a partial estimate as a completion with its available phase', () => {
  const answer = { ranged: { result: {} }, melee: { error: 'unsupported weapon details' } } as CombatAnswer
  expect(combatOutcomeEvent(answer, 'roster')).toEqual({
    name: 'combat_simulation_completed',
    properties: { source: 'roster', shooting: true, melee: false, combined: 'none' },
  })
})

it('records a refused combined estimate apart from a failed one', () => {
  const answer = { ranged: { result: {} }, melee: { result: {} }, combined: { error: 'refused' } } as CombatAnswer
  expect(combatOutcomeEvent(answer, 'standalone', true)?.properties.combined).toBe('refused')
  expect(combatOutcomeEvent(answer, 'standalone')?.properties.combined).toBe('failed')
})

it('records a failed estimate without its error message', () => {
  const answer: CombatAnswer = { ranged: { error: 'weapon details' }, melee: { error: 'target details' } }
  expect(combatOutcomeEvent(answer, 'battle')).toEqual({
    name: 'combat_simulation_failed',
    properties: { source: 'battle', reason: 'calculation' },
  })
})

it('does not report an estimate when neither phase was requested', () => {
  expect(combatOutcomeEvent({ ranged: null, melee: null }, 'standalone')).toBeNull()
})

const slots = { attackerControl: null, defenderControl: null, attackerBuffs: null, defenderBuffs: null, invalidAttachments: {} }

const unit: CombatantSnapshot = {
  models: 1,
  carriers: [],
  sheet: datasheetFixture({
    profiles: [
      {
        id: 'model',
        name: 'Model',
        type: 'Unit',
        values: [
          { name: 'T', value: '4' },
          { name: 'Sv', value: '3+' },
          { name: 'W', value: '2' },
        ],
      },
    ],
  }),
}

it('calculates zero-attack phases when no weapons are equipped', () => {
  const markup = renderToStaticMarkup(
    createElement(CombatMatchup, { attacker: unit, defender: unit, preferences: {}, onPreferencesChange: () => {}, ...slots }),
  )
  expect([...markup.matchAll(/aria-label="(?:Shooting|Melee) results" aria-busy="([^"]+)"/g)].map((match) => match[1])).toEqual([
    'true',
    'true',
  ])
})

it('does not promise a calculation against unsupported defensive characteristics', () => {
  const defender = {
    ...unit,
    sheet: {
      ...unit.sheet,
      profiles: unit.sheet.profiles.map((profile) => ({
        ...profile,
        values: profile.values.map((value) => (value.name === 'T' ? { ...value, value: '?' } : value)),
      })),
    },
  }
  const markup = renderToStaticMarkup(
    createElement(CombatMatchup, { attacker: unit, defender, preferences: {}, onPreferencesChange: () => {}, ...slots }),
  )
  expect([...markup.matchAll(/aria-label="(?:Shooting|Melee) results" aria-busy="([^"]+)"/g)].map((match) => match[1])).toEqual([
    'false',
    'false',
  ])
})

it('includes evaluated companion profile sources in the visible calculation summary', () => {
  const companion = {
    ...unit,
    sheet: {
      ...unit.sheet,
      profiles: unit.sheet.profiles.map((profile) => ({
        ...profile,
        values: profile.values.map((value) => ({ ...value, modifiers: ['Companion equipment'] })),
      })),
    },
  }
  const markup = renderToStaticMarkup(
    createElement(CombatMatchup, {
      attacker: { ...unit, companions: [companion] },
      defender: unit,
      preferences: {},
      onPreferencesChange: () => {},
      ...slots,
    }),
  )
  expect(markup.slice(markup.indexOf('aria-label="Applied modifiers"'))).toContain('Profile changes: Companion equipment.')
})

it('separates sourced re-rolls from explicit manual adjustments in the calculation summary', () => {
  const attacker: CombatantSnapshot = {
    ...unit,
    rules: [{ name: 'Source re-roll', effects: [{ role: 'attacker', phases: ['ranged'], options: { woundReroll: 'ones' } }] }],
  }
  const markup = renderToStaticMarkup(
    createElement(CombatMatchup, {
      attacker,
      defender: unit,
      preferences: {},
      onPreferencesChange: () => {},
      ...slots,
      settings: () => ({ adjustments: { all: { hitModifier: 1 } }, preferences: {}, excluded: { ranged: [], melee: [] }, allocation: [] }),
    }),
  )
  expect(markup.slice(markup.indexOf('aria-label="Applied modifiers"'))).toContain(
    '<li>Attacker rules: Source re-roll</li><li>No defender rules</li><li>Re-roll wound 1s from rules</li><li>Manual: +1 to hit (All)</li>',
  )
})

it('leaves out Sustained Hits a Torrent weapon never scores a Critical Hit for, and keeps it on a weapon that rolls', () => {
  const gunner = (keywords: string): CombatantSnapshot => ({
    ...unit,
    sheet: datasheetFixture({
      profiles: [
        ...unit.sheet.profiles,
        {
          id: 'gun',
          name: 'Gun',
          type: 'Ranged Weapons',
          count: 1,
          values: Object.entries({ Range: '12"', A: '3', BS: '3+', S: '4', AP: '0', D: '1', Keywords: keywords }).map(([name, value]) => ({
            name,
            value,
          })),
        },
      ],
    }),
    carriers: [{ name: 'Model', models: 1, weapons: [{ name: 'Gun', count: 1, profileIds: ['gun'] }] }],
  })
  const shooting = (attacker: CombatantSnapshot) => {
    // The weapon's keywords render with their summaries, which come through a query.
    const markup = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(CombatMatchup, {
          attacker,
          defender: unit,
          preferences: {},
          onPreferencesChange: () => {},
          ...slots,
          settings: () => ({
            adjustments: { weapons: { ranged: { sustained: 1 } } },
            preferences: {},
            excluded: { ranged: [], melee: [] },
            allocation: [],
          }),
        }),
      ),
    )
    const applied = markup.slice(markup.indexOf('aria-label="Applied modifiers"'))
    return applied.slice(applied.indexOf('Shooting'), applied.indexOf('Melee'))
  }
  expect(shooting(gunner('Torrent'))).toContain('<li>No manual overrides</li>')
  expect(shooting(gunner('-'))).toContain('<li>Manual: Sustained Hits 1 (Shooting)</li>')
})

const torrentSplit = 'The ranged attacks all have Torrent, which hits without a roll, so none scores a Critical Hit for Sustained Hits'
it.each([
  {
    melee: 'prints Sustained Hits',
    keywords: 'Sustained Hits 1',
    adjustments: { weapons: { all: { sustained: 1 } } },
    reason: `${torrentSplit}, and the melee weapons already have equal or better Sustained Hits.`,
  },
  {
    melee: 'has its own Off choice',
    keywords: '-',
    adjustments: { weapons: { all: { sustained: 1 }, melee: { sustained: 0 } } },
    reason: `${torrentSplit}, and the melee choice replaces this one.`,
  },
] satisfies { melee: string; keywords: string; adjustments: CombatAdjustments; reason: string }[])(
  'says why an All Sustained Hits changes nothing where Torrent leaves out the ranged phase and melee $melee, as simulate_combat does',
  ({ keywords, adjustments, reason }) => {
    const values = (entries: Record<string, string>) => Object.entries(entries).map(([name, value]) => ({ name, value }))
    const attacker: CombatantSnapshot = {
      ...unit,
      sheet: datasheetFixture({
        profiles: [
          ...unit.sheet.profiles,
          {
            id: 'flamer',
            name: 'Flamer',
            type: 'Ranged Weapons',
            count: 1,
            values: values({ Range: '12"', A: '3', BS: '3+', S: '4', AP: '0', D: '1', Keywords: 'Torrent' }),
          },
          {
            id: 'claws',
            name: 'Claws',
            type: 'Melee Weapons',
            count: 1,
            values: values({ Range: 'Melee', A: '3', WS: '3+', S: '4', AP: '0', D: '1', Keywords: keywords }),
          },
        ],
      }),
      carriers: [
        {
          name: 'Model',
          models: 1,
          weapons: [
            { name: 'Flamer', count: 1, profileIds: ['flamer'] },
            { name: 'Claws', count: 1, profileIds: ['claws'] },
          ],
        },
      ],
    }
    const matchup = combatMatchup(attacker, unit, { preferences: {}, excluded: { ranged: [], melee: [] }, allocation: [] })
    expect(matchupModifiers(matchup, adjustments, matchup.request(adjustments)).noEffect('all', 'weapon', 'sustained', 1)).toBe(reason)
    expect(ignoredAdjustments(adjustments, matchup.scenario)).toContainEqual({ modifier: 'weapons.all.sustained', value: 1, reason })
  },
)

describe('a Conversion weapon whose Range was changed, so its own distance is not half of it', () => {
  const values = (entries: Record<string, string>) => Object.entries(entries).map(([name, value]) => ({ name, value }))
  const nothing = 'Every included weapon reaches this far, and Rapid Fire, Melta or Conversion changes nothing here.'
  const at = (inches: number, keywords: string, adjustments: CombatAdjustments = {}) => {
    const profile = {
      id: 'beam',
      name: 'Beam',
      type: 'Ranged Weapons',
      count: 1,
      values: values({ Range: '30"', A: '3', BS: '3+', S: '8', AP: '-2', D: '2', Keywords: keywords }),
      conversion: { beyondInches: 18, criticalHit: 4, successfulRequired: true },
    }
    const attacker: CombatantSnapshot = {
      ...unit,
      sheet: datasheetFixture({ profiles: [...unit.sheet.profiles, profile] }),
      carriers: [{ name: 'Model', models: 1, weapons: [{ name: 'Beam', count: 1, profileIds: ['beam'] }] }],
    }
    const matchup = combatMatchup(attacker, unit, { preferences: {}, excluded: { ranged: [], melee: [] }, allocation: [] })
    return matchupModifiers(matchup, adjustments, matchup.request(adjustments)).noEffect('ranged', 'attack', 'distance', inches)
  }

  it('counts a distance that takes its better Critical Hit away, and none beyond it', () => {
    expect(at(18, 'Conversion, Lethal Hits')).toBeUndefined()
    expect(at(19, 'Conversion, Lethal Hits')).toBe(nothing)
  })

  it('counts none where a better Critical Hit gains it nothing', () => {
    expect(at(18, 'Conversion')).toBe(nothing)
    expect(at(18, 'Conversion, Lethal Hits', { weapons: { all: { criticalHit: 4 } } })).toBe(nothing)
  })
})

it('gives an attached unit one set of single-die re-rolls however many members field the rule', () => {
  const rules = [
    {
      name: 'Magna Imperator',
      effects: [{ role: 'attacker' as const, phases: ['ranged' as const], options: { singleRerolls: ['hit' as const, 'wound' as const] } }],
    },
  ]
  const markup = renderToStaticMarkup(
    createElement(CombatMatchup, {
      attacker: { ...unit, rules, companions: [{ ...unit, rules }] },
      defender: unit,
      preferences: {},
      onPreferencesChange: () => {},
      ...slots,
    }),
  )
  expect(markup.slice(markup.indexOf('aria-label="Applied modifiers"'))).toContain(
    '<li>Re-roll one hit roll and one wound roll from rules</li>',
  )
})

it('says which attacks the defender’s rules change to Damage 0', () => {
  const rules = [
    {
      name: 'Ward',
      effects: [{ role: 'defender' as const, phases: ['ranged' as const], zeroDamage: { when: 'failed-save' as const, attacks: 2 } }],
    },
  ]
  const values = Object.entries({ A: '3', BS: '3+', S: '4', AP: '0', D: '1' }).map(([name, value]) => ({ name, value }))
  const attacker: CombatantSnapshot = {
    ...unit,
    sheet: datasheetFixture({
      profiles: [...unit.sheet.profiles, { id: 'gun', name: 'Gun', type: 'Ranged Weapons', count: 1, values }],
    }),
    carriers: [{ name: 'Model', models: 1, weapons: [{ name: 'Gun', count: 1, profileIds: ['gun'] }] }],
  }
  const matchup = combatMatchup(attacker, { ...unit, rules }, { preferences: {}, excluded: { ranged: [], melee: [] }, allocation: [] })
  const { phaseSummary } = matchupModifiers(matchup, {}, matchup.request({}))
  expect([phaseSummary('ranged'), phaseSummary('melee')]).toEqual([
    ['First 2 failed saves do 0 damage from rules', 'No manual overrides'],
    ['No manual overrides'],
  ])
})

it('shows the roll Fire Overwatch hits on, and why modifiers to it do nothing', () => {
  const attacker = (keywords: string[], snapShooting?: number, weapons = ['Gun']): CombatantSnapshot => ({
    ...unit,
    sheet: datasheetFixture({
      keywords,
      profiles: [
        ...unit.sheet.profiles,
        {
          id: 'gun',
          name: 'Gun',
          type: 'Ranged Weapons',
          count: 1,
          values: Object.entries({ Range: '24"', A: '3', BS: '3+', S: '4', AP: '0', D: '1', Keywords: 'Lethal Hits' }).map(
            ([name, value]) => ({ name, value }),
          ),
        },
        {
          id: 'sword',
          name: 'Sword',
          type: 'Melee Weapons',
          count: 1,
          values: Object.entries({ A: '3', WS: '3+', S: '4', AP: '0', D: '1' }).map(([name, value]) => ({ name, value })),
        },
      ],
    }),
    carriers: [{ name: 'Model', models: 1, weapons: weapons.map((name) => ({ name, count: 1, profileIds: [name.toLowerCase()] })) }],
    rules: snapShooting ? [{ name: 'Fire Overwatch', effects: [{ role: 'attacker', phases: ['ranged'], options: { snapShooting } }] }] : [],
  })
  const adjustments: CombatAdjustments = { ranged: { plungingFire: true, hitModifier: 1 }, weapons: { all: { sustained: 1 } } }
  const page = (side: CombatantSnapshot) => {
    const markup = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(CombatMatchup, {
          attacker: side,
          defender: unit,
          preferences: {},
          onPreferencesChange: () => {},
          ...slots,
          // Only shooting modifiers, so the page opens on the Shooting tab, which holds Decline Lethal Hits.
          settings: () => ({
            adjustments: { ranged: { hitModifier: 1 } },
            preferences: {},
            excluded: { ranged: [], melee: [] },
            allocation: [],
          }),
        }),
      ),
    )
    const uses = markup.slice(markup.indexOf('aria-label="Applied modifiers"'))
    return {
      card: markup.slice(markup.indexOf('data-weapon-card'), markup.indexOf('aria-label="Melee results"')),
      shooting: uses.slice(uses.indexOf('>Shooting<'), uses.indexOf('>Melee<')),
      declines: markup.includes('Decline Lethal Hits'),
    }
  }
  const overwatched = page(attacker(['Infantry'], 5))
  expect(overwatched.card).toMatch(/>5\+<.*Fire Overwatch hits on this unmodified roll/s)
  expect(overwatched.shooting).toContain('<li>No manual overrides</li>')
  expect(overwatched.declines).toBe(false)
  const normal = page(attacker(['Infantry']))
  expect(normal.shooting).toContain('<li>Manual: +1 to hit (Shooting)</li>')
  expect(normal.declines).toBe(true)
  const reasonOn = (side: CombatantSnapshot, set: CombatAdjustments, ...asked: Parameters<MatchupModifiers['noEffectReason']>) => {
    const matchup = combatMatchup(side, unit, { preferences: {}, excluded: { ranged: [], melee: [] }, allocation: [] })
    return matchupModifiers(matchup, set, matchup.request(set)).noEffectReason(...asked)
  }
  const overwatch = 'Fire Overwatch hits on its own unmodified roll, with no re-rolls or Critical Hits, whatever the BS or modifiers.'
  expect(reasonOn(attacker(['Infantry'], 5), adjustments, 'all', 'weapon', 'sustained', 1)).toBe(overwatch)
  expect(reasonOn(attacker(['Aircraft']), adjustments, 'ranged', 'attack', 'plungingFire')).toContain('AIRCRAFT')
  const overridden: CombatAdjustments = { all: { hitReroll: 'failed' }, ranged: { hitReroll: 'ones' }, melee: { hitReroll: 'none' } }
  expect(reasonOn(attacker(['Infantry'], 5, ['Gun', 'Sword']), overridden, 'all', 'attack', 'hitReroll', 'failed')).toBe(
    `${overwatch} The melee choice replaces this All choice.`,
  )
  // The player set a Melee choice and cleared it, so the All one still reaches melee.
  const cleared: CombatAdjustments = { all: { hitReroll: 'ones' }, melee: { hitReroll: undefined } }
  expect(reasonOn(attacker(['Infantry'], 5, ['Gun', 'Sword']), cleared, 'all', 'attack', 'hitReroll', 'ones')).not.toContain('replaces')
})

it('explains when equipment invalidates a previously selected weapon profile', () => {
  const markup = renderToStaticMarkup(
    createElement(CombatMatchup, {
      attacker: unit,
      defender: unit,
      preferences: {},
      onPreferencesChange: () => {},
      ...slots,
      invalidatedPreferences: true,
    }),
  )
  expect(markup).toContain('Some previous weapon choices no longer apply to this equipment. Current profiles are used.')
})

const rifle: CombatantSnapshot['sheet']['profiles'][number] = {
  id: 'rifle',
  name: 'Rifle',
  type: 'Ranged Weapons',
  values: [
    { name: 'BS', value: '3+' },
    { name: 'S', value: '5' },
  ],
}

it('shows the hit roll a penalised weapon needs in place of its BS', () => {
  expect(withPenalisedHitRoll(rifle, { needed: 4, moved: true }).values[0]).toEqual({
    name: 'BS',
    value: '4+',
    baseValue: '3+',
    modifiers: ['−1 to hit from this shooting type'],
  })
})

it('says other modifiers also moved the hit roll when it is more than one worse', () => {
  expect(withPenalisedHitRoll(rifle, { needed: 5, moved: true }).values[0]?.modifiers).toEqual([
    '−1 to hit from this shooting type',
    'other modifiers',
  ])
})

it('leaves the BS alone when the weapon still hits on it', () => {
  expect(withPenalisedHitRoll(rifle, { needed: 3, moved: true }).values[0]).toEqual(rifle.values[0])
})

it('credits other modifiers alone when the penalty did not move the roll', () => {
  expect(withPenalisedHitRoll(rifle, { needed: 4, moved: false }).values[0]).toMatchObject({ value: '4+', modifiers: ['other modifiers'] })
})

it('shows a manual skill bonus as a better BS on the weapon card', () => {
  expect(withManualModifiers(rifle, { skill: 1, strength: 2 }).values.map(({ value }) => value)).toEqual(['2+', '7'])
})

it('keeps a dice Damage at its dice when a minus outweighs its bonus', () => {
  const melta = { ...rifle, values: [{ name: 'D', value: 'D6+1' }] }
  expect(withManualModifiers(melta, { damage: -2 }).values[0]?.value).toBe('D6')
})

it('leaves a card unmarked when a modifier cannot move its value', () => {
  const best = { ...rifle, values: [{ name: 'BS', value: '2+' }] }
  expect(withManualModifiers(best, { skill: 1 }).values[0]).toEqual({ name: 'BS', value: '2+' })
})

// Settings saved before the save Command Re-roll moved to the defender hold it among the attacker's choices.
it('keeps an old save Command Re-roll for each phase that spent it when the attacker picks another', () => {
  const both: CombatAdjustments = { ranged: { commandReroll: 'save' }, melee: { commandReroll: 'save' } }
  expect(withAttackerCommandReroll(both, 'ranged', 'hit')).toMatchObject({
    ranged: { commandReroll: 'hit' },
    target: { commandReroll: true },
  })
  // Both phases already override a save on All, so it stays off.
  const dormant: CombatAdjustments = { all: { commandReroll: 'save' }, ranged: { commandReroll: 'hit' }, melee: { commandReroll: 'wound' } }
  expect(withAttackerCommandReroll(dormant, 'all', 'hit').target).toBeUndefined()
})

it('turns off an old save Command Re-roll without handing its phase the attacker re-roll it overrode', () => {
  expect(withDefenderCommandReroll({ all: { commandReroll: 'hit' }, ranged: { commandReroll: 'save' } }, undefined)).toEqual({
    all: { commandReroll: undefined },
    ranged: { commandReroll: undefined },
    melee: { commandReroll: 'hit' },
    target: { commandReroll: undefined },
  })
})
