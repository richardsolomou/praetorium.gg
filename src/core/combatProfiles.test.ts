import { describe, expect, it } from 'vitest'
import type { Datasheet } from '../contracts/catalogue'
import { combatSurvivorSheet } from './combatSurvivors'
import { DEFAULT_COMBAT_OPTIONS } from './combat'
import { D3, profileValues } from './combat.fixtures'
import type { CombatCarrier } from './combatLoadout'
import { combatPlan, combatTarget, combatWeapons, keywordEffectsNotModelled, weaponInShootingType } from './combatProfiles'
import { combatAttackInput } from './combatScenario'
import { wargearKey } from './wargearNames'
import { datasheetFixture } from './datasheet.fixtures'

const sheet = (keywords = ''): Datasheet =>
  datasheetFixture({
    profiles: [
      {
        id: 'model',
        name: 'Model',
        type: 'Unit',
        values: profileValues({ T: '4', Sv: '3+', W: '2' }),
      },
      {
        id: 'weapon',
        name: 'Weapon',
        type: 'Ranged Weapons',
        count: 5,
        values: profileValues({ A: 'D6', BS: '3+', S: '4', AP: '-1', D: '2', Keywords: keywords }),
      },
    ],
  })
/** The sheet's one weapon as fired at a target with these keywords. */
const fired = (data: string | Datasheet, target: string[] = []) =>
  combatWeapons(typeof data === 'string' ? sheet(data) : data, target, 'ranged')[0]
/** A squad whose every model carries the weapon. */
const squad = (models: number, weapon = 'Weapon') => [{ name: 'Model', models, weapons: [{ name: weapon, count: models }] }]

const conversionWeapon = (
  halfRange: boolean,
  keywordRules: Datasheet['keywordRules'] = [],
  keywordRecords?: Record<string, string>,
  { distance, conversion }: { distance?: number; conversion?: Datasheet['profiles'][number]['conversion'] } = {},
) => {
  const printed = sheet('Conversion, Lethal Hits')
  const profiles = printed.profiles.map((profile) =>
    profile.id === 'weapon'
      ? { ...profile, ...(keywordRecords ? { keywordRecords } : {}), ...(conversion ? { conversion } : {}) }
      : profile,
  )
  const weapon = combatWeapons({ ...printed, profiles, keywordRules }, [], 'ranged')[0]!.weapon!
  const target = { groups: [{ models: 3, toughness: 7, save: 2, invulnerable: 4, wounds: 4 }], feelNoPain: null }
  const base = { weapons: [weapon], mortalWounds: [], profileIds: [] }
  return combatAttackInput({ base }, target, { ...DEFAULT_COMBAT_OPTIONS, halfRange, ...(distance ? { distance } : {}) }, {})!.weapons[0]!
}

describe('combat profiles', () => {
  it('scores successful Critical Hits on 4+ with Conversion beyond half range', () => {
    expect(conversionWeapon(false).successfulCriticalHit).toBe(4)
  })
  it('keeps Critical Hits on 6s with Conversion at half range', () => {
    expect(conversionWeapon(true).successfulCriticalHit).toBeUndefined()
  })
  it('scores Critical Hits on failed 4s with the Thunderkyn printing of Conversion', () => {
    expect(conversionWeapon(false, [{ name: 'Conversion (Thunderkyn)', description: '⟦token⟧' }]).criticalHit).toBe(4)
  })
  it.each([
    ['conversion-12-without-success', 'criticalHit'],
    ['conversion', 'successfulCriticalHit'],
  ])('scores Critical Hits on 4s by the Conversion record %s a VS Data line reads', (record, crit) => {
    expect(conversionWeapon(false, [], { CONVERSION: record })[crit as 'criticalHit']).toBe(4)
  })
  // A variant VS Data types reads its own distance and roll, whatever the weapon's Range or the record its keyword names.
  it.each([
    [18, undefined],
    [19, 5],
  ])('scores Critical Hits on unmodified 5s beyond the 18" a typed Conversion variant states, at %i"', (distance, crit) => {
    const conversion = { beyondInches: 18, criticalHit: 5, successfulRequired: false }
    expect(conversionWeapon(false, [], { CONVERSION: 'conversion' }, { distance, conversion }).criticalHit).toBe(crit)
  })
  it('loses Conversion when shooting a unit it is engaged with', () => {
    const vehicle = { ...sheet('Conversion'), keywords: ['Vehicle'] }
    const { profile, weapon } = combatWeapons(vehicle, [], 'ranged')[0]!
    expect(weaponInShootingType(vehicle, profile, weapon!, 'close-quarters')?.conversion).toBeUndefined()
  })
  it('uses the typed dice and the chosen Anti occurrence after the labels change', () => {
    const data = sheet('Additional shots, First target, Second target')
    data.profiles[1]!.values.find(({ name }) => name === 'Keywords')!.mechanics = [
      { mechanic: 'rapid-fire', rule: 'rapid-fire', amount: { dice: 1, sides: 6, bonus: 3 } },
      { mechanic: 'anti', rule: 'anti', threshold: 2, target: { anyOf: ['INFANTRY'] } },
      { mechanic: 'anti', rule: 'anti', threshold: 4, target: { noneOf: ['MONSTER', 'VEHICLE'] } },
    ]
    const key = 'ranged:ability:weapon:anti'
    const plan = combatPlan(data, squad(5), ['Infantry'], 'ranged', { [key]: 'Second target' })
    const chosen = plan.choices.find((choice) => choice.key === key)!
    expect(chosen.value).toBe(chosen.options[1]!.value)
    expect(plan.used[0]?.weapon).toMatchObject({ rapidFire: { dice: 1, sides: 6, bonus: 3 }, criticalWound: 4 })
    data.profiles[1]!.values.find(({ name }) => name === 'Keywords')!.value = 'Additional shots, Same target, Same target'
    const renamed = combatPlan(data, squad(5), ['Infantry'], 'ranged', { [key]: chosen.value })
    expect(renamed.choices.find((choice) => choice.key === key)?.options.map(({ value }) => value)).toEqual(
      chosen.options.map(({ value }) => value),
    )
    expect(renamed.used[0]?.weapon).toEqual(plan.used[0]?.weapon)
    expect(fired(data, ['Vehicle'])?.weapon?.criticalWound).toBe(6)
  })
  it('keeps an unresolved occurrence uncalculated even when its label is recognised', () => {
    const data = sheet('Twin-linked')
    data.profiles[1]!.values.find(({ name }) => name === 'Keywords')!.mechanics = [{ unresolved: true }]
    expect(fired(data)).toMatchObject({ weapon: null, error: 'Unsupported: Twin-linked.' })
  })
  it('reads an AP printed as a dash as 0', () => {
    const dashed = sheet()
    dashed.profiles[1]!.values.find(({ name }) => name === 'AP')!.value = '-'
    expect(fired(dashed)?.weapon?.ap).toBe(0)
  })
  it.each([
    ['Sustained Hits D3', 'sustained', D3],
    ['Rapid Fire D6+3', 'rapidFire', { dice: 1, sides: 6, bonus: 3 }],
    ['Melta D3', 'melta', D3],
    ['Cleave 2', 'cleave', 2],
    ['Twin Linked', 'twinLinked', true],
    ['One Shot', 'oneShot', true],
    ['Indirect Fire', 'indirectFire', true],
  ] as const)('reads %s', (keyword, ability, value) => {
    expect(fired(keyword)?.weapon?.[ability]).toEqual(value)
  })
  it.each([
    ['Anti-Monster/Vehicle 3+', ['Vehicle'], 3],
    ['Anti-Monster/Vehicle 3+', ['Infantry'], 6],
    ['Anti-non-Monster/Vehicle 3+', ['Infantry'], 3],
    ['Anti-non-Monster/Vehicle 3+', ['Vehicle'], 6],
    ['Anti Vehicle 3+', ['Vehicle'], 3],
    ['Anti-fly 2', ['Fly'], 2],
    ['Anti‑Vehicle 4+', ['Vehicle'], 4],
    ['Anti‑Vehicle 4+', ['Infantry'], 6],
  ])('resolves %s against %j', (keyword, targets, critical) => {
    expect(fired(keyword, targets)?.weapon?.criticalWound).toBe(critical)
  })
  it.each([
    ['Lethal Hits: non-Monster/Vehicle', 'Monster', false],
    ['Lethal Hits: non-Monster/Vehicle', 'Vehicle', false],
    ['Lethal Hits: non-Monster/Vehicle', 'Infantry', true],
    ['Lethal Hits: Vehicle', 'Vehicle', true],
    ['Lethal Hits: Vehicle', 'Infantry', false],
  ])('limits %s against %s', (keyword, target, lethal) => {
    expect(fired(keyword, [target])?.weapon?.lethal).toBe(lethal)
  })
  it('does not silently discard a malformed target condition', () => {
    expect(fired('Lethal Hits: non-', ['Infantry'])?.error).toContain('Unsupported')
  })
  it('calculates a Harpooned weapon and names its charge bonus as not modelled', () => {
    const harpoon = fired('Harpooned')
    expect({
      error: harpoon?.error,
      notModelled: harpoon && keywordEffectsNotModelled(harpoon.profile).map(({ keyword }) => keyword),
    }).toEqual({ error: null, notModelled: ['Harpooned'] })
  })
  it('excludes a One Shot weapon when the player marks it already fired', () => {
    const result = combatPlan(sheet('One Shot'), squad(5), [], 'ranged')
    const spent = combatPlan(sheet('One Shot'), squad(5), [], 'ranged', { [result.choices[0]!.key]: 'spent' })
    expect({ count: result.weapons[0]?.count, spent: spent.weapons, errors: spent.errors }).toEqual({ count: 5, spent: [], errors: [] })
  })
  it('offers mutually exclusive fixed and variable instances of the same weapon ability', () => {
    const data = sheet('Sustained Hits D3, Sustained Hits 2')
    const initial = combatPlan(data, squad(5), [], 'ranged')
    const fixed = combatPlan(data, squad(5), [], 'ranged', { [initial.choices[0]!.key]: 'Sustained Hits 2' })
    expect({ initial: initial.weapons[0]?.sustained, fixed: fixed.weapons[0]?.sustained, errors: fixed.errors }).toEqual({
      initial: D3,
      fixed: 2,
      errors: [],
    })
  })
  it('offers no choice between instances of a weapon ability that do the same against the target', () => {
    expect(combatPlan(sheet('Lethal Hits: Non-Monster/Vehicle, Lethal Hits'), squad(5), ['Infantry'], 'ranged').choices).toEqual([])
  })
  it('uses surviving weapon counts for both projection and attack selection', () => {
    const survivors = squad(3)
    const result = combatPlan(combatSurvivorSheet(sheet(), squad(5), survivors), survivors, [], 'ranged')
    expect({ counts: result.weapons.map((weapon) => weapon.count), errors: result.errors }).toEqual({ counts: [3], errors: [] })
  })
  it('does not conceal an unmatched original profile when reducing casualties', () => {
    expect(combatPlan(combatSurvivorSheet(sheet(), squad(5, 'Unknown'), []), [], [], 'ranged').errors).toContain(
      'Weapon: equipped weapons could not be matched to their models.',
    )
  })
  it('removes a dead specialist weapon from attack selection', () => {
    expect(combatPlan(combatSurvivorSheet(sheet(), squad(5), []), [], [], 'ranged').used).toEqual([])
  })
  it.each(['Pistol', '[PISTOL]', 'Pistol, Close-Quarters'])(
    'accepts %s as a close-quarters ability without losing damage rules',
    (keywords) => {
      expect(fired(`Devastating Wounds, ${keywords}`)?.weapon?.devastating).toBe(true)
    },
  )
  it('uses the selected weapon count rather than the squad size', () => {
    expect(fired(sheet())?.weapon?.count).toBe(5)
  })
  it('does not offer ranged weapons in melee', () => expect(combatWeapons(sheet(), [], 'melee')).toEqual([]))
  it.each<[string, (weapon: Datasheet['profiles'][number]) => void]>([
    ['an unknown attack value instead of approximating it', (weapon) => (weapon.values[0]!.value = 'D6+special')],
    ['a missing weapon count', (weapon) => delete weapon.count],
  ])('refuses %s', (_, change) => {
    const data = sheet()
    change(data.profiles[1]!)
    expect(fired(data)?.weapon).toBeNull()
  })
  it('accepts a homogeneous target with several model names', () => {
    const data = sheet()
    data.profiles.push({ ...data.profiles[0]!, id: 'sergeant', name: 'Sergeant' })
    expect(combatTarget(data, 5).target).toEqual({
      groups: [{ models: 5, toughness: 4, save: 3, wounds: 2, invulnerable: null }],
      feelNoPain: null,
    })
  })
  const core = { id: 'fnp', kind: 'core' as const, description: null }
  const granted = { ...core, name: 'Feel No Pain 5+', source: 'Armour' }
  it.each<[string, Datasheet['abilities'], number | null, number?, number?]>([
    ['reads the printed core ability', [{ ...core, name: 'Feel No Pain 4+' }], 4],
    ['reads the core ability printed in brackets', [{ ...core, name: '[FEEL NO PAIN 4+]' }], 4],
    [
      "reads VS Data's typed roll over the one its name prints",
      [{ ...core, name: 'Feel No Pain 6+', core: { ability: 'feel-no-pain', threshold: 5 } }],
      5,
    ],
    [
      'uses the best roll without stacking multiple abilities',
      [6, 4].map((roll) => ({ ...core, id: `fnp-${roll}`, name: `Feel No Pain ${roll}+` })),
      4,
    ],
    ['uses a granted ability for a single model', [granted], 5, 1],
    ['does not spread a grant with unknown bearer ownership across a squad', [granted], null],
    ['does not give a bearer-only defence to an unidentified last survivor', [granted], null, 1, 5],
    [
      'does not apply a roll restricted to specific wounds to all damage',
      [{ ...core, name: 'Feel No Pain 4+ against mortal wounds' }],
      null,
    ],
    [
      'does not treat a grant in ability prose as an intrinsic rule',
      [{ id: 'aura', name: 'Aura', kind: 'datasheet', description: 'Nearby models have the Feel No Pain 4+ ability.' }],
      null,
    ],
    [
      'does not interpret an upgrade title as a core ability',
      [{ id: 'upgrade', name: 'Feel No Pain 4+', kind: 'upgrade', description: null }],
      null,
    ],
  ])('Feel No Pain: %s', (_, abilities, value, models = 5, startingModels) => {
    expect(combatTarget({ ...sheet(), abilities }, models, startingModels).target?.feelNoPain).toBe(value)
  })
  const mixed = () => {
    const data = sheet()
    data.profiles.push({
      ...data.profiles[0]!,
      id: 'leader',
      name: 'Leader',
      values: profileValues({ T: '5', W: '3', Sv: '2+' }),
    })
    return data
  }
  it('uses authoritative model profile identities when equipment changes the carrier’s name', () => {
    expect(
      combatTarget(mixed(), 2, 2, [
        { name: 'Model with equipment', modelProfileIds: ['model'], models: 1, weapons: [] },
        { name: 'Leader with equipment', modelProfileIds: ['leader'], models: 1, weapons: [] },
      ]).target?.groups.map((group) => [group.models, group.wounds]),
    ).toEqual([
      [1, 2],
      [1, 3],
    ])
  })
  it.each<[string, number, Partial<CombatCarrier>]>([
    ['an ambiguous defensive profile identity', 1, { modelProfileIds: ['model', 'leader'] }],
    ['a matching name when the authoritative model identity is missing', 1, { modelProfileIds: ['missing'] }],
    ['mixed defences when a carrier matches no model profile', 5, { name: 'Stranger' }],
    ['mixed defences when the carriers do not account for every model', 5, { models: 4 }],
  ])('refuses %s', (_, models, change) => {
    expect(combatTarget(mixed(), models, models, [{ name: 'Model', models, weapons: [], ...change }]).target).toBeNull()
  })
  it('splits mixed defences into allocation groups counted from the carriers', () => {
    expect(
      combatTarget(mixed(), 5, 5, [
        { name: 'Model', models: 4, weapons: [] },
        { name: 'Leader', models: 1, weapons: [] },
      ]),
    ).toMatchObject({
      target: {
        groups: [
          { models: 4, toughness: 4, wounds: 2 },
          { models: 1, toughness: 5, wounds: 3, save: 2 },
        ],
      },
      labels: ['Model', 'Leader'],
    })
  })
  it('leaves a group with no surviving models out of the allocation order', () => {
    expect(
      combatTarget(mixed(), 4, 5, [
        { name: 'Model', models: 4, weapons: [] },
        { name: 'Leader', models: 0, weapons: [] },
      ]).labels,
    ).toEqual(['Model'])
  })
  it.each<[string, Profile['values']]>([
    ['missing target stats', []],
    [
      'an unfamiliar invulnerable save rather than removing it',
      [...sheet().profiles[0]!.values, { name: 'InSv', value: '4+ against ranged attacks' }],
    ],
  ])('refuses %s', (_, values) => {
    const data = sheet()
    data.profiles[0]!.values = values
    expect(combatTarget(data, 5).target).toBeNull()
  })
})

type Profile = Datasheet['profiles'][number]
const gun = (id: string, count = 1, keywords = ''): Profile => ({
  id,
  name: id,
  type: 'Ranged Weapons',
  count,
  values: profileValues({ A: '2', BS: '3+', S: '4', AP: '-1', D: '1', Keywords: keywords }),
})
const blade = (id: string, count = 1, keywords = ''): Profile => ({
  ...gun(id, count),
  type: 'Melee Weapons',
  values: profileValues({ A: '2', WS: '3+', S: '4', AP: '-1', D: '1', Keywords: keywords }),
})
const carrier = (models: number, ...weapons: [string, number][]) => ({
  name: 'Models',
  models,
  weapons: weapons.map(([name, count]) => ({ name, count })),
})
/** One model carrying one of each. */
const armed = (...weapons: string[]) => [carrier(1, ...weapons.map((name): [string, number] => [name, 1]))]
type Plan = Parameters<typeof combatPlan>
const plan = (
  profiles: Profile[],
  carriers: Plan[1],
  {
    phase = 'ranged',
    keywords = [],
    target = [],
    preferences,
    excluded,
    shootingType,
  }: { phase?: Plan[3]; keywords?: string[]; target?: string[]; preferences?: Plan[4]; excluded?: Plan[5]; shootingType?: Plan[6] } = {},
) => combatPlan({ ...sheet(), profiles, keywords }, carriers, target, phase, preferences, excluded, shootingType)
const selected = (result: ReturnType<typeof combatPlan>) => result.used.map(({ profile, count }) => [profile.name, count])
const melee = { phase: 'melee' } as const

describe('automatic combat loadouts', () => {
  const cannonModes = [gun('Cannon (focused)'), gun('Cannon (dispersed)')]
  it('refuses unit-level melee equipment without individual model ownership', () => {
    const equipment = { ...carrier(0, ['Blade', 1]), name: 'Unit equipment', unitWide: true }
    expect(plan([blade('Blade')], [equipment], melee).errors).toEqual([
      'Unit equipment: melee allocation needs individual model ownership.',
    ])
  })
  it('refuses a matching equipment label whose authoritative profile identity differs', () => {
    const carriers = [{ name: 'Model', models: 1, weapons: [{ name: 'Rifle', count: 1, profileIds: ['other'] }] }]
    expect(plan([gun('Rifle')], carriers).errors).toEqual(['Rifle: equipped weapons could not be matched to their models.'])
  })
  it.each(['-', '–', '—'])('selects one unmarked %s-separated weapon mode and preserves exclusion across modes', (separator) => {
    const strike = `Claws ${separator} strike`
    const sweep = `Claws ${separator} sweep`
    const profiles = [blade(strike), blade(sweep)]
    const carriers = armed('Claws')
    const initial = plan(profiles, carriers, melee)
    const preferences = { 'melee:0:claws': sweep }
    const switched = plan(profiles, carriers, { ...melee, preferences })
    const excluded = plan(profiles, carriers, { ...melee, preferences, excluded: new Set([wargearKey(strike, true)]) })
    expect({ initial: selected(initial), switched: selected(switched), excluded: excluded.weapons, errors: initial.errors }).toEqual({
      initial: [[strike, 1]],
      switched: [[sweep, 1]],
      excluded: [],
      errors: [],
    })
  })
  it.each(['Close-Quarters', 'Pistol'])('uses rifles without also adding the same models’ %s attacks', (keyword) => {
    expect(selected(plan([gun('Rifle', 5), gun('Sidearm', 5, keyword)], [carrier(5, ['Rifle', 5], ['Sidearm', 5])]))).toEqual([
      ['Rifle', 5],
    ])
  })
  it.each(['Close-Quarters', 'Pistol'])('uses %s attacks when they are the only ranged weapons', (keyword) => {
    expect(selected(plan([gun('Sidearm', 5, keyword)], [carrier(5, ['Sidearm', 5])]))).toEqual([['Sidearm', 5]])
  })
  it.each(['Close-Quarters', 'Pistol'])('allows a vehicle to use %s and other ranged weapons together', (keyword) => {
    expect(selected(plan([gun('Cannon'), gun('Sidearm', 1, keyword)], armed('Cannon', 'Sidearm'), { keywords: ['Vehicle'] }))).toEqual([
      ['Cannon', 1],
      ['Sidearm', 1],
    ])
  })
  it('can switch from a rifle to the pistol group', () => {
    const profiles = [gun('Rifle'), gun('Sidearm', 1, 'Pistol')]
    expect(selected(plan(profiles, armed('Rifle', 'Sidearm'), { preferences: { 'ranged:0:group': 'close' } }))).toEqual([['Sidearm', 1]])
  })
  it('offers firing modes only for the weapons the model is shooting', () => {
    const profiles = [...cannonModes, gun('Sidearm', 1, 'Pistol')]
    const keys = (group: string) =>
      plan(profiles, armed('Cannon', 'Sidearm'), { preferences: { 'ranged:0:group': group } }).choices.map((choice) => choice.key)
    expect({ ordinary: keys('ordinary'), close: keys('close') }).toEqual({
      ordinary: ['ranged:0:cannon', 'ranged:0:group'],
      close: ['ranged:0:group'],
    })
  })
  // #3552: catalogue profiles print a Hunter mode's targets in brackets or after the name, so the simulator's mode labels
  // once read "➤Multi-melta (HUNTER:Monster/Vehicle)" beside "➤ Melta rifle HUNTER:Monster/Vehicle".
  it('labels the Hunter modes of different weapons one way', () => {
    const named = (name: string) => ({ ...gun(name), id: name.replace(/\W+/g, '-') })
    const profiles = [
      named('➤ Multi-melta'),
      named('➤Multi-melta (HUNTER:Monster/Vehicle)'),
      named('➤ Melta rifle'),
      named('➤ Melta rifle HUNTER:Monster/Vehicle'),
      named('➤ Smash hammer - Hunter (Hunter: MONSTER/VEHICLE)'),
      named('➤ Smash hammer'),
    ]
    // A Hunter mode is offered only against a target it names.
    const labels = plan(profiles, armed('Multi-melta', 'Melta rifle', 'Smash hammer'), { target: ['Vehicle'] })
      .choices.flatMap((choice) => choice.options.map((option) => option.label))
      .filter((label) => /hunter/i.test(label))
    expect(labels).toEqual([
      '➤ Multi-melta HUNTER: MONSTER/VEHICLE',
      '➤ Melta rifle HUNTER: MONSTER/VEHICLE',
      '➤ Smash hammer HUNTER: MONSTER/VEHICLE',
    ])
  })
  it('fires a Hunter mode at the targets VS Data types for it, though its name prints none', () => {
    const profiles = [gun('➤ Melta rifle'), { ...gun('➤ Melta rifle - Hunter'), onlyAgainst: ['MONSTER', 'VEHICLE'] }]
    const against = (target: string[]) => selected(plan(profiles, armed('Melta rifle'), { target }))
    expect([against(['Infantry']), against(['Vehicle'])]).toEqual([[['➤ Melta rifle', 1]], [['➤ Melta rifle - Hunter', 1]]])
  })
  it('fires a typed unrestricted profile even if its name looks like a Hunter profile', () => {
    const profile = gun('Rifle HUNTER:Monster')
    const carriers = [{ ...armed('Rifle')[0]!, weapons: [{ name: 'Rifle', count: 1, profileIds: [profile.id] }] }]
    expect(selected(plan([{ ...profile, unrestrictedTargets: true }], carriers, { target: ['Infantry'] }))).toEqual([[profile.name, 1]])
    expect(selected(plan([profile], carriers, { target: ['Infantry'] }))).toEqual([])
  })
  it('limits assault shooting to assault weapons', () => {
    const profiles = [gun('Rifle'), gun('Bolter', 1, 'Assault'), gun('Sidearm', 1, 'Pistol')]
    const carriers = armed('Rifle', 'Bolter', 'Sidearm')
    expect(selected(plan(profiles, carriers, { shootingType: 'assault' }))).toEqual([['Bolter', 1]])
  })
  it('limits other models to close-quarters weapons while engaged, with nothing left to choose', () => {
    const profiles = [gun('Rifle'), gun('Sidearm', 1, 'Pistol')]
    const engaged = plan(profiles, armed('Rifle', 'Sidearm'), { shootingType: 'close-quarters' })
    expect({ weapons: selected(engaged), choices: engaged.choices }).toEqual({ weapons: [['Sidearm', 1]], choices: [] })
  })
  it('lets a Monster fire all but Blast weapons while engaged, at -1 unless close-quarters', () => {
    const profiles = [gun('Cannon'), gun('Mortar', 1, 'Blast'), gun('Sidearm', 1, 'Pistol')]
    const engaged = plan(profiles, armed('Cannon', 'Mortar', 'Sidearm'), { keywords: ['Monster'], shootingType: 'close-quarters' })
    expect(engaged.used.map(({ profile, weapon }) => [profile.name, weapon?.hitModifier ?? 0])).toEqual([
      ['Cannon', -1],
      ['Sidearm', 0],
    ])
  })
  it('leaves out Blast and takes -1 from every weapon when shooting at an engaged Monster or Vehicle', () => {
    const profiles = [gun('Rifle'), gun('Mortar', 1, 'Blast')]
    const shot = plan(profiles, armed('Rifle', 'Mortar'), { target: ['Monster'], shootingType: 'engaged-target' })
    expect(shot.used.map(({ profile, weapon }) => [profile.name, weapon?.hitModifier ?? 0])).toEqual([['Rifle', -1]])
  })
  it('keeps a disabled weapon visible while omitting its attacks', () => {
    const profiles = [gun('Rifle'), gun('Grenade')]
    const selection = plan(profiles, armed('Rifle', 'Grenade'), { excluded: new Set([wargearKey('Grenade')]) })
    expect({
      shown: selection.used.map((entry) => entry.profile.name),
      active: selection.active.map((entry) => entry.profile.name),
    }).toEqual({
      shown: ['Rifle', 'Grenade'],
      active: ['Rifle'],
    })
  })
  it('keeps the same weapon disabled when its profile mode changes', () => {
    const selection = plan(cannonModes, armed('Cannon'), {
      preferences: { 'ranged:0:cannon': 'Cannon (dispersed)' },
      excluded: new Set([wargearKey('Cannon')]),
    })
    expect({ shown: selection.used[0]?.profile.name, weapons: selection.weapons }).toEqual({ shown: 'Cannon (dispersed)', weapons: [] })
  })
  it('does not let an excluded unsupported weapon block another weapon', () => {
    const profiles = [gun('Rifle'), gun('Grenade', 1, 'Unknown')]
    const selection = plan(profiles, armed('Rifle', 'Grenade'), { excluded: new Set([wargearKey('Grenade')]) })
    expect(selection.errors).toEqual([])
  })
  it('combines a specialist with the other models’ melee weapons', () => {
    expect(selected(plan([blade('Fist'), blade('Blade', 4)], [carrier(1, ['Fist', 1]), carrier(4, ['Blade', 4])], melee))).toEqual([
      ['Fist', 1],
      ['Blade', 4],
    ])
  })
  it("uses one normal melee weapon per model, the carrier's first, plus Extra Attacks", () => {
    expect(
      selected(
        plan(
          [blade('Sword', 2), blade('Axe', 2), blade('Tail', 2, 'Extra Attacks')],
          [carrier(2, ['Sword', 2], ['Axe', 2], ['Tail', 2])],
          melee,
        ),
      ),
    ).toEqual([
      ['Sword', 2],
      ['Tail', 2],
    ])
  })
  it('fills remaining models with their shared melee weapon', () => {
    expect(selected(plan([blade('Fist'), blade('Blade', 5)], [carrier(5, ['Fist', 1], ['Blade', 5])], melee))).toEqual([
      ['Fist', 1],
      ['Blade', 4],
    ])
  })
  it('does not guess which models share multiple partial melee allocations', () => {
    expect(plan([blade('Fist', 2), blade('Sword', 2)], [carrier(5, ['Fist', 2], ['Sword', 2])], melee).errors).toEqual([
      'Models: melee allocation needs individual model ownership.',
    ])
  })
  it('does not silently drop weapons whose carrier is missing', () => {
    expect(plan([gun('Rifle', 5)], []).errors).toEqual(['Rifle: equipped weapons could not be matched to their models.'])
  })
  it("chooses only one mode of the same weapon, the carrier's first", () => {
    expect(selected(plan(cannonModes, armed('Cannon')))).toEqual([['Cannon (focused)', 1]])
  })
  it('honours a chosen alternate profile', () => {
    expect(selected(plan(cannonModes, armed('Cannon'), { preferences: { 'ranged:0:cannon': 'Cannon (dispersed)' } }))).toEqual([
      ['Cannon (dispersed)', 1],
    ])
  })
  it('passes inherited profile characteristics and granted abilities into the calculation', () => {
    const data = sheet('Lethal Hits')
    data.profiles[1]!.values[0] = { name: 'A', value: '4', baseValue: '2', modifiers: ['Detachment'] }
    expect(combatPlan(data, [carrier(5, ['Weapon', 5])], [], 'ranged').weapons[0]).toMatchObject({ attacks: { bonus: 4 }, lethal: true })
  })
})
