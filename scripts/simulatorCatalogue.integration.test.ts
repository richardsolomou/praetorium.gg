import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { calculateCombat, DEFAULT_COMBAT_OPTIONS, type CombatOptions, type CombatPhase } from '../src/core/combat'
import type { CombatAdjustments } from '../src/core/combatAdjustments'
import { combatMatchup, noExclusions, resolveCombatRequest, type CombatantSnapshot } from '../src/core/combatMatchup'
import { unquotedLabel, type CombatFacts } from '../src/core/combatReading'
import {
  combatDamageStateSelections,
  combatRuleAppliesTo,
  combatRuleChoices,
  combatRuleSelections,
  type CombatRule,
} from '../src/core/combatRules'
import { combatAttacks } from '../src/core/combatScenario'
import { combatUnitKeywords, combatUnitTarget } from '../src/core/combatUnit'
import { buildUnit, type RosterPick, type VsPick } from '../src/core/roster'
import { combatantSnapshot } from '../src/shared/combatSnapshots'
import { combatUnitsFor } from '../src/shared/combatUnits'
import { combatLoadoutCandidates, EXHAUSTIVE_STATES } from '../src/shared/combatLoadouts'
import { calculateRosterPrice } from '../src/shared/pricing'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { vsFirstPickOf, vsOfferedPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { unitSearchKey } from './lib/referenceDatasheets'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
/** Whether the snapshot holds BSData's catalogue tree, whose Feel No Pain rows are rules. */
const treed = fs.existsSync(path.join(directory, 'definitions'))

describe.skipIf(!fs.existsSync(directory))('simulator catalogue projections', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let index: ReturnType<typeof combatUnitsFor>

  // About 15 seconds alone, but CI runs it beside every other integration suite on a shared runner.
  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
    index = combatUnitsFor(snapshot.catalogue, snapshot.rules)
  }, 180_000)

  type Book = (typeof index)[number]
  const bookNamed = (faction: string) => index.find((candidate) => candidate.name === faction)!
  /** A book's unit by its name in the unit search, however VS Data spells it (`unitSearchKey`). */
  const entryNamed = (book: Book, name: string) => book.units.find((candidate) => unitSearchKey(candidate.name) === unitSearchKey(name))!
  /**
   * A unit as the builder adds it to a list: by the VS pick the unit search offers it with, as a rules version with no
   * catalogue tree offers every unit, at `models` models, or else as its catalogue tree builds it.
   */
  const pickOf = (book: Book, name: string, detachmentIds: readonly string[] = [], models?: number): RosterPick => {
    const entry = entryNamed(book, name)
    const vs = entry.vs && vsOfferedPickOf(snapshot.catalogue, { catalogueId: book.catalogueId, detachmentIds }, entry.id, models)
    return vs ? { entryId: entry.id, vs } : { entryId: entry.id, ...(models === undefined ? {} : { models }) }
  }

  const unit = (faction: string, name: string) => {
    const book = bookNamed(faction)
    const projected = rosterCombatant(snapshot.catalogue, snapshot.rules, {
      catalogueId: book.catalogueId,
      detachmentIds: [],
      picks: [pickOf(book, name)],
      pickIndex: 0,
    })!
    return { sheet: projected.selected, carriers: projected.carriers, models: projected.models }
  }
  const attacks = (attacker: ReturnType<typeof unit>, preferences: Record<string, string> = {}) =>
    combatAttacks(attacker, { keywords: [], rules: [] }, preferences, { ranged: [], melee: [] })
  const damage = (attack: ReturnType<typeof attacks>[CombatOptions['phase']], phase: CombatOptions['phase']) =>
    calculateCombat({
      ...attack.base!,
      target: combatUnitTarget(unit('Space Marines', 'Intercessor Squad')).target!,
      options: { ...DEFAULT_COMBAT_OPTIONS, phase },
    }).meanDamage

  /** `from` names the faction whose book holds the unit, when another faction fields it. */
  type Member = {
    name: string
    from?: string
    models?: number
    attachedTo?: number
    spreads?: Record<string, Record<string, number>>
    /** The VS pick's options by VS Data ID, as `spreads` names its catalogue choices, where it is fielded by a VS pick. */
    vsOptions?: VsPick['options']
  }
  type Side = { snapshot: CombatantSnapshot; rules: CombatRule[] }
  /**
   * A rule's name as the BSData tree and VS Data both spell it: VS Data curls its apostrophes, capitalises a Damaged
   * bracket's words and names a psychic ability without the tree's "(Psychic)".
   */
  const ruleKey = (name: string) =>
    name
      .replaceAll('’', "'")
      .replace(/ \(psychic\)$/i, '')
      .toLowerCase()
  /** A weapon profile's name without the "➤" the BSData tree and VS Data each print before some profiles of a weapon. */
  const profileName = (name: string) => name.replace(/^➤\s*/, '')
  /**
   * A roster's unit as the simulator fields it, with rules read from VS Data's facts. `rules` picks a rule's
   * option by its label, or `false` to turn it off; `spreads` name a choice and its options.
   */
  const side = (
    faction: string,
    members: readonly (string | Member)[],
    { detachment, pickIndex = 0, rules = {} }: { detachment?: string; pickIndex?: number; rules?: Record<string, string | false> } = {},
  ): Side => {
    const book = bookNamed(faction)
    const detachmentIds = detachment
      ? [snapshot.catalogue.detachments.get(book.catalogueId)!.options.find((option) => option.name === detachment)!.id]
      : []
    const picks = members.map((member): RosterPick => {
      const { name, from, spreads, vsOptions, models, ...rest } = typeof member === 'string' ? { name: member } : member
      const home = from ? bookNamed(from) : book
      const added = pickOf(home, name, detachmentIds, models)
      const pick = { ...rest, ...(from ? { catalogueId: home.catalogueId } : {}) }
      if (added.vs) return { ...added, ...pick, vs: { ...added.vs, options: { ...added.vs.options, ...vsOptions } } }
      const entryId = added.entryId
      if (!spreads) return { ...added, ...pick }
      const choices = buildUnit(entryId, snapshot.catalogue.index, models, {}, { primaryCatalogueId: book.catalogueId })!.choices
      return {
        ...added,
        ...pick,
        spreads: Object.fromEntries(
          Object.entries(spreads).map(([choiceName, counts]) => {
            const choice = choices.find((candidate) => candidate.name === choiceName)!
            const option = (optionName: string) => choice.options.find((candidate) => candidate.name === optionName)!.id
            return [choice.key, Object.fromEntries(Object.entries(counts).map(([optionName, count]) => [option(optionName), count]))]
          }),
        ),
      }
    })
    const projection = rosterCombatant(snapshot.catalogue, snapshot.rules, {
      catalogueId: book.catalogueId,
      detachmentIds,
      picks,
      pickIndex,
    })!
    const all = [...projection.rules, ...projection.companions.flatMap((member) => member.rules)]
    const selections = Object.fromEntries(
      Object.entries(rules).map(([name, label]) => {
        const rule = all.find((candidate) => ruleKey(candidate.name) === ruleKey(name))!
        const at =
          label === false ? -1 : combatRuleChoices(rule).findIndex((choice) => unquotedLabel(choice.label, rule.description) === label)
        if (label !== false && at < 0) throw new Error(`${name} has no option ${label}`)
        return [rule.id, at + 1]
      }),
    )
    return { snapshot: combatantSnapshot(projection, combatRuleSelections(all, selections)), rules: all }
  }
  /** The rules a side's buff panel offers against the other side, by name. */
  const offered = (own: Side, opponent: Side, role: 'attacker' | 'defender') =>
    own.rules
      .filter((rule) => !rule.included && combatRuleAppliesTo(rule, role, combatUnitKeywords(opponent.snapshot)))
      .map((rule) => rule.name)
  const fight = (attacker: Side, defender: Side, adjustments: CombatAdjustments = {}, preferences: Record<string, string> = {}) => {
    const matchup = combatMatchup(attacker.snapshot, defender.snapshot, { preferences, excluded: noExclusions(), allocation: [] })
    const request = matchup.request(adjustments)
    const answer = resolveCombatRequest(request)
    const mean = (phase: CombatPhase) => answer[phase]!.result!.meanDamage
    return { matchup, request, answer, ranged: () => mean('ranged'), melee: () => mean('melee') }
  }

  const marines = () => side('Space Marines', ['Intercessor Squad'])
  const profiles = (plan: { active: readonly { profile: { name: string }; count: number }[] } | null) =>
    plan!.active.map(({ profile, count }) => [profileName(profile.name), count])

  it('Triarch Praetorians calculate particle caster and voidblade bundles in both phases', () => {
    const praetorians = side('Necrons', [
      {
        name: 'Triarch Praetorians',
        spreads: { Weapons: { 'Particle caster and voidblade': 5 } },
        vsOptions: {
          'necrons.triarch-praetorians.triarch-praetorian-rod-of-covenant': {
            'necrons.triarch-praetorians.particle-caster-and-voidblade': 5,
          },
        },
      },
    ])
    const { matchup, ranged, melee } = fight(praetorians, marines())
    expect({
      errors: [...matchup.plans.ranged!.errors, ...matchup.plans.melee!.errors],
      ranged: profiles(matchup.plans.ranged).map(([name]) => name),
      melee: profiles(matchup.plans.melee).map(([name]) => name),
      damage: ranged() > 0 && melee() > 0,
    }).toEqual({ errors: [], ranged: ['Particle caster'], melee: ['Voidblade'], damage: true })
  })

  it('Canoptek Wraiths shoot a particle caster with the Pistol keyword', () => {
    const wraiths = side('Necrons', [
      {
        name: 'Canoptek Wraiths',
        spreads: { '3-6 Wraiths': { 'Wraith w/ claws and particle caster': 1, 'Wraith w/ claws': 2 } },
        vsOptions: { 'necrons.canoptek-wraiths.canoptek-wraith-wargear': { 'necrons.canoptek-wraiths.particle-caster': 1 } },
      },
    ])
    const { matchup, ranged } = fight(wraiths, marines())
    expect({ errors: matchup.plans.ranged!.errors, damage: Number(ranged().toFixed(2)) }).toEqual({ errors: [], damage: 0.42 })
  })

  it('applies a named weapon ability alternative to the phase it names', () => {
    const jester = (choice: string | false) => fight(side('Aeldari', ['Death Jester'], { rules: { 'Cruel Amusement': choice } }), marines())
    const [off, on] = [jester(false), jester('SUSTAINED HITS 3')]
    expect({ ranged: on.ranged() > off.ranged(), melee: on.melee() === off.melee() }).toEqual({ ranged: true, melee: true })
  })

  it('Ammo Runts add to the Boyz’ shooting once activated', () => {
    const boyz = (choice: string | false) => side('Orks', ['Boyz'], { rules: { 'Ammo Runts (Once per battle, per unit)': choice } })
    expect(fight(boyz('Ability activated'), marines()).ranged()).toBeGreaterThan(fight(boyz(false), marines()).ranged())
  })

  it("Crushing Impact adds mortal wounds to a charging vehicle's fight", () => {
    const redeemer = (choice: string | false) =>
      side('Space Marines', ['Land Raider Redeemer'], { detachment: 'Gladius Task Force', rules: { 'Crushing Impact': choice } })
    expect(fight(redeemer('Charged this turn · Selected target within Engagement Range'), marines()).melee()).toBeGreaterThan(
      fight(redeemer(false), marines()).melee(),
    )
  })

  it('Relics of the Dark Age adds Strength to Sternguard shooting in Wrath of the Rock', () => {
    const sternguard = (choice: string | false) =>
      side('Dark Angels', [{ name: 'Sternguard Veteran Squad', from: 'Space Marines', models: 10 }], {
        detachment: 'Wrath of the Rock',
        rules: { 'Relics of the Dark Age': choice },
      })
    expect(fight(sternguard('Active'), marines()).ranged()).toBeGreaterThan(fight(sternguard(false), marines()).ranged())
  })

  it('a weapon beyond the set range makes no attacks', () => {
    const at = (distance: number) => fight(side('Space Marines', ['Land Raider Redeemer']), marines(), { ranged: { distance } }).ranged()
    expect(at(13)).toBeLessThan(at(12))
  })

  it('a Waaagh! protects defending Boyz', () => {
    const boyz = (choice: string | false) => side('Orks', ['Boyz'], { rules: { 'Waaagh!': choice } })
    expect(fight(marines(), boyz('This unit is riled up')).ranged()).toBeLessThan(fight(marines(), boyz(false)).ranged())
  })

  it('a Redemptor Dreadnought’s Duty Eternal blunts stronger attacks, though other units’ rules print its words', () => {
    const redemptor = (choice?: false) =>
      side('Space Marines', ['Redemptor Dreadnought'], choice === false ? { rules: { 'Duty Eternal': false } } : {})
    const landRaider = side('Space Marines', ['Land Raider'])
    expect(fight(landRaider, redemptor()).ranged()).toBeLessThan(fight(landRaider, redemptor(false)).ranged())
  })

  it('Prosecutors shrug off psychic attacks as Daughters of the Abyss, not as Aleya’s Daughter of the Abyss', () => {
    expect(combatUnitTarget(side('Adeptus Custodes', ['Prosecutor Squad']).snapshot, 'ranged').target?.psychicFeelNoPain).toBe(3)
  })

  it("gives Imperial Navy Breachers' Endurant shield invulnerable save only to the model holding it", () => {
    const groups = fight(marines(), side('Agents of the Imperium', ['Imperial Navy Breachers'])).request.ranged?.target.groups
    expect(groups?.map((group) => [group.models, group.invulnerable]).toSorted()).toEqual([
      [1, 4],
      [9, null],
    ])
  })

  it("re-rolls only the Sisters Repentia's attacks for Overseer of Redemption, not the Repentia Superior's", () => {
    const { request } = fight(side('Adepta Sororitas', ['Repentia Squad']), marines())
    const rerolls = request.melee!.weapons.map((weapon) => weapon.hitReroll ?? request.melee!.options.hitReroll ?? 'none')
    expect(rerolls.toSorted()).toEqual(['failed', 'none'])
  })

  it("offers a Sanguinary Priest's Blood Chalice though Chaplain Grimaldus prints its words for a rule VS Data reads apart", () => {
    const priested = side('Blood Angels', [
      { name: 'Intercessor Squad', from: 'Space Marines' },
      { name: 'Sanguinary Priest', attachedTo: 0 },
    ])
    expect(offered(priested, marines(), 'defender')).toContain('Blood Chalice')
  })

  it("calculates a Falcon's own Damaged bracket, which other vehicles print alike", () => {
    expect(offered(side('Aeldari', ['Falcon']), marines(), 'attacker')).toContain('Damaged: 1-4 Wounds Remaining')
  })

  it("calculates Be'lakor's own Damaged bracket, not the core rule other datasheets printing its words join", () => {
    expect(offered(side('Chaos Daemons', ["Be'lakor"]), marines(), 'attacker').map(ruleKey)).toContain('damaged: 1-7 wounds remaining')
  })

  it("names Be'lakor's Damaged bracket for the 1–7 wounds its record states, and starts it at 7 wounds left, not 8", () => {
    const damaged = side('Chaos Daemons', ["Be'lakor"]).rules.find((rule) => rule.name.startsWith('Damaged'))!
    const at = (left: number) => combatDamageStateSelections([damaged], { models: 1, damage: 20 - left, wounds: 20 })[damaged.id]
    expect({ name: ruleKey(damaged.name), seven: at(7), eight: at(8) }).toEqual({
      name: 'damaged: 1-7 wounds remaining',
      seven: 1,
      eight: 0,
    })
  })

  it('Corpuscarii Electro-Priests defend with the Feel No Pain roll VS Data types, which their sheet names without one', () => {
    expect(combatUnitTarget(side('Adeptus Mechanicus', ['Corpuscarii Electro-Priests']).snapshot, 'ranged').target?.feelNoPain).toBe(5)
  })

  // A record stating no combat block is no word that the rule takes no part: the simulator keeps listing it as not calculated.
  // VS Data v0.1.6 states Eagle's Eye's extra Wound, so the test drops that block to stand for a record without one.
  it("lists Eagle's Eye on a Shield-Captain on Dawneagle Jetbike leading Vertus Praetors when its record states no combat", () => {
    const key = 'ability:adeptus-custodes.guardians-of-the-throne.eagles-eye'
    const { combat: _dropped, ...eaglesEye } = snapshot.catalogue.vsRoster!.facts![key]!
    const loaded = {
      ...snapshot.catalogue,
      vsRoster: { ...snapshot.catalogue.vsRoster!, facts: { ...snapshot.catalogue.vsRoster!.facts!, [key]: eaglesEye } },
    }
    const book = index.find((candidate) => candidate.name === 'Adeptus Custodes')!
    const detachment = loaded.detachments.get(book.catalogueId)!.options.find((option) => option.name === 'Guardians of the Throne')!
    const list = { catalogueId: book.catalogueId, detachmentIds: [detachment.id] }
    const entry = (name: string) => entryNamed(book, name).id
    const [praetors, captain] = [entry('Vertus Praetors'), entry('Shield-Captain on Dawneagle Jetbike')]
    const picks = [
      { entryId: praetors, vs: vsFirstPickOf(loaded, list, praetors) },
      {
        entryId: captain,
        vs: { ...vsFirstPickOf(loaded, list, captain)!, enhancement: 'adeptus-custodes.guardians-of-the-throne.eagles-eye' },
        attachedTo: 0,
      },
    ]
    const projection = rosterCombatant(loaded, snapshot.rules, { ...list, picks, pickIndex: 1 })!
    const rule = projection.rules.find((candidate) => candidate.name === 'Eagle’s Eye')
    expect(rule && combatRuleChoices(rule).filter((choice) => choice.effects.length)).toEqual([])
  })

  // A rule the rules know by its VS Data ID, whose record the release holds no effects entry for, is listed as not
  // calculated: never what another record its words join calculates. Each test drops one record's entry to stand for it.
  const withoutRecord = (key: string) => {
    const { [key]: _dropped, ...facts } = snapshot.catalogue.vsRoster!.facts!
    return { ...snapshot.catalogue, vsRoster: { ...snapshot.catalogue.vsRoster!, facts } }
  }
  const calculates = (choices: readonly { effects: readonly unknown[] }[]) => choices.some((choice) => choice.effects.length)

  it('lists a Detachment card whose VS Data record has no effects entry as not calculated, though its words calculate', () => {
    const book = index.find((candidate) => candidate.name === 'Chaos Space Marines')!
    const detachment = snapshot.catalogue.detachments
      .get(book.catalogueId)!
      .options.find((option) => option.name === 'Fellhammer Siege-host')!
    const abaddon = pickOf(book, 'Abaddon the Despoiler', [detachment.id])
    const ironFortitude = (loaded: typeof snapshot.catalogue) => {
      const projection = rosterCombatant(loaded, snapshot.rules, {
        catalogueId: book.catalogueId,
        detachmentIds: [detachment.id],
        picks: [abaddon],
        pickIndex: 0,
      })!
      const rule = projection.rules.find((candidate) => candidate.name === 'Iron Fortitude')
      return rule && calculates(combatRuleChoices(rule))
    }
    expect({
      read: ironFortitude(snapshot.catalogue),
      unread: ironFortitude(withoutRecord('ability:chaos-space-marines.fellhammer-siege-host.iron-fortitude')),
    }).toEqual({ read: true, unread: false })
  })

  it('offers an Enhancement whose VS Data record has no effects entry as not calculated, though its words calculate', () => {
    const book = index.find((candidate) => candidate.name === 'Space Marines')!
    const detachment = snapshot.catalogue.detachments.get(book.catalogueId)!.options.find((option) => option.name === 'Gladius Task Force')!
    const captain = pickOf(book, 'Captain', [detachment.id])
    const artificerArmour = (loaded: typeof snapshot.catalogue) => {
      const priced = calculateRosterPrice(
        { catalogueId: book.catalogueId, detachmentIds: [detachment.id], disposition: null, limit: 2000, units: [captain] },
        loaded,
        snapshot.rules,
      )
      const option = priced?.units[0]?.choices
        .filter((choice) => choice.kind === 'enhancement')
        .flatMap((choice) => choice.options)
        .find((candidate) => candidate.name === 'Artificer Armour')
      if (!option) return undefined
      // An option VS Data holds no combat reading for, as one whose record has no effects entry, calculates nothing.
      const combat = ('combat' in option ? option.combat : undefined) as CombatFacts | null | undefined
      return Boolean(combat?.leaves.some((leaf) => calculates(leaf.compiled?.choices ?? [])))
    }
    expect({
      read: artificerArmour(snapshot.catalogue),
      unread: artificerArmour(withoutRecord('ability:space-marines.gladius-task-force.artificer-armour')),
    }).toEqual({ read: true, unread: false })
  })

  // Death's Heads reaches a Death Guard Plague Drones pick through its own VS Data record, which v0.1.12 left out.
  it("calculates Death's Heads for Plague Drones picked as the builder adds them, and it adds to their damage", () => {
    const book = index.find((candidate) => candidate.name === 'Death Guard')!
    const list = { catalogueId: book.catalogueId, detachmentIds: [snapshot.catalogue.detachments.get(book.catalogueId)!.options[0]!.id] }
    const entryId = book.units.find((candidate) => candidate.name === 'Plague Drones')!.id
    const projection = rosterCombatant(snapshot.catalogue, snapshot.rules, {
      ...list,
      picks: [{ entryId, vs: vsFirstPickOf(snapshot.catalogue, list, entryId) }],
      pickIndex: 0,
    })!
    const rule = projection.rules.find((candidate) => candidate.name === 'Death’s Heads' && candidate.scope === 'unit')
    const dealt = (on: boolean) => {
      const drones = {
        snapshot: combatantSnapshot(projection, combatRuleSelections(projection.rules, rule ? { [rule.id]: on ? 1 : 0 } : {})),
        rules: projection.rules,
      }
      const { answer } = fight(drones, marines())
      return (answer.ranged?.result?.meanDamage ?? 0) + (answer.melee?.result?.meanDamage ?? 0)
    }
    expect({ calculates: rule && calculates(combatRuleChoices(rule)), adds: dealt(true) > dealt(false) }).toEqual({
      calculates: true,
      adds: true,
    })
  })

  // By the name's start, as VS Data's spelling of the ability drops the catalogue's "(Pain)".
  it("leaves out Cronos's Pain Parasite, which its record reads no combat for, though his datasheet prints it", () => {
    const painParasite = (name: string) => name.startsWith('Pain Parasite')
    const cronos = unit('Drukhari', 'Cronos')
    expect({
      printed: cronos.sheet.abilities.some((ability) => painParasite(ability.name)),
      simulated: side('Drukhari', ['Cronos']).rules.filter((rule) => painParasite(rule.name)),
    }).toEqual({ printed: true, simulated: [] })
  })

  // The BSData tree's Feel No Pain row is a rule; one VS Data types itself (`core-ability:`) lists none, and the target
  // reads its roll by its name.
  it("keeps a Canoptek Reanimator's Feel No Pain 4+ for the defender", () => {
    const reanimator = side('Necrons', ['Canoptek Reanimator'])
    const rule = reanimator.rules.find((candidate) => candidate.name === 'Feel No Pain 4+')
    expect({
      rule: rule ? combatRuleAppliesTo(rule, 'defender') : 'unlisted',
      roll: combatUnitTarget(reanimator.snapshot, 'ranged').target?.feelNoPain,
    }).toEqual({ rule: treed ? true : 'unlisted', roll: 4 })
  })

  it('Deathshroud Manreaper modes count every carrier', () => {
    // The BSData tree names the champion's model a Deathshroud Terminator Champion, VS Data a Deathshroud Champion.
    const [champion, terminator] = [/^Deathshroud (Terminator )?Champion · Manreaper$/, /^Deathshroud Terminator · Manreaper$/]
    const plan = (models: number, sweeping: readonly RegExp[]) => {
      const attacker = side('Death Guard', [{ name: 'Deathshroud Terminators', models }])
      const choices = fight(attacker, marines()).matchup.plans.melee!.choices
      const sweep = (label: RegExp) => {
        const choice = choices.find((candidate) => label.test(candidate.label))!
        return [choice.key, choice.options.find((option) => profileName(option.label) === 'Manreaper - sweep')!.value]
      }
      return profiles(fight(attacker, marines(), {}, Object.fromEntries(sweeping.map(sweep))).matchup.plans.melee)
    }
    expect([plan(3, []), plan(3, [champion]), plan(3, [champion, terminator]), plan(4, [champion, terminator])]).toEqual([
      [['Manreaper - strike', 3]],
      [
        ['Manreaper - strike', 2],
        ['Manreaper - sweep', 1],
      ],
      [['Manreaper - sweep', 3]],
      [['Manreaper - sweep', 4]],
    ])
  })

  it('Eradicators fire one melta rifle profile per model', () => {
    const attacker = side('Space Marines', ['Eradicator Squad with Melta Rifles'])
    expect(profiles(fight(attacker, marines()).matchup.plans.ranged)).toEqual([['Melta Rifle', 3]])
  })

  it('Eradicators fire the Hunter profile at a vehicle', () => {
    const attacker = side('Space Marines', ['Eradicator Squad with Melta Rifles'])
    const rhino = side('Space Marines', ['Rhino'])
    expect(profiles(fight(attacker, rhino).matchup.plans.ranged)).toEqual([['Melta Rifle HUNTER:Monster/Vehicle', 3]])
  })

  it('indirect fire costs less when spotted than when unobserved', () => {
    const crawler = side('Death Guard', ['Plagueburst Crawler'])
    const shot = (indirectFire: 'direct' | 'unobserved' | 'spotted') => fight(crawler, marines(), { ranged: { indirectFire } }).ranged()
    const spotted = shot('spotted')
    expect(shot('unobserved') < spotted && spotted < shot('direct')).toBe(true)
  })

  it('Black Templars field no retired Templar Vows', () => {
    const templars = side('Black Templars', ['Sword Brethren Squad'])
    expect(templars.rules.map((rule) => rule.name)).not.toContain('Templar Vows')
  })

  it.each([
    ['Rattlejoint Ague', { toughness: -1, save: 1 }],
    ['Scabrous Soulrot', { toughness: -1, save: 0 }],
    ['Skullsquirm Blight', { toughness: -1, save: 0 }],
  ])("Nurgle's Gift %s afflicts the defender", (plague, change) => {
    const defence = (choice: string | false) => {
      const [group] = fight(side('Death Guard', ['Plague Marines'], { rules: { "Nurgle's Gift (Aura)": choice } }), marines()).request
        .ranged!.target.groups
      return group!
    }
    const [healthy, afflicted] = [defence(false), defence(`Opponent afflicted · ${plague}`)]
    expect({ toughness: afflicted.toughness - healthy.toughness, save: afflicted.save - healthy.save }).toEqual(change)
  })

  it("a defending unit's Nurgle's Gift gives it cover", () => {
    const cover = (choice: string | false) =>
      fight(marines(), side('Death Guard', ['Plague Marines'], { rules: { "Nurgle's Gift (Aura)": choice } })).request.ranged!.options.cover
    expect([cover('Opponent afflicted · Skullsquirm Blight'), cover(false)]).toEqual([true, false])
  })

  it.each([
    ['Skorpekh Lord', 'Crimson Harvest', 'Charged this turn · Target in Engagement Range', 'melee', 'Necrons'],
    ['Knight Valiant', 'Thundershock', 'Active', 'ranged', 'Imperial Knights'],
  ] as const)('%s adds %s mortal wounds to its %s', (name, rule, label, phase, faction) => {
    const attack = (choice: string | false) => fight(side(faction, [name], { rules: { [rule]: choice } }), marines())[phase]()
    expect(attack(label)).toBeGreaterThan(attack(false))
  })

  it('offers Matter Absorption only against a vehicle, where it adds mortal wounds', () => {
    const dragon = (choice?: string | false) =>
      side('Necrons', ["C'tan Shard of the Void Dragon"], choice === undefined ? {} : { rules: { 'Matter Absorption': choice } })
    const raider = side('Space Marines', ['Land Raider'])
    expect({
      infantry: offered(dragon(), marines(), 'attacker'),
      vehicle: offered(dragon(), raider, 'attacker'),
      absorbs: fight(dragon('Target within 12"'), raider).ranged() > fight(dragon(false), raider).ranged(),
    }).toEqual({ infantry: ['Crushing Impact'], vehicle: ['Matter Absorption', 'Crushing Impact'], absorbs: true })
  })

  it('offers Belial only the rules the simulator calculates, Grand Master of the Deathwing only against a Character', () => {
    const belial = side('Dark Angels', ['Belial'])
    const captain = side('Space Marines', ['Captain'])
    expect({
      attacker: offered(belial, marines(), 'attacker'),
      defender: offered(belial, marines(), 'defender'),
      character: offered(belial, captain, 'attacker'),
    }).toEqual({ attacker: [], defender: [], character: ['Grand Master of the Deathwing'] })
  })

  it('Immortals led by an Overlord calculate every phase against Deathshroud led by Typhus', () => {
    const { matchup, answer, request } = fight(
      side('Necrons', ['Immortals', { name: 'Overlord', attachedTo: 0 }]),
      side('Death Guard', ['Deathshroud Terminators', { name: 'Typhus', attachedTo: 0 }]),
    )
    expect({
      errors: [...matchup.plans.ranged!.errors, ...matchup.plans.melee!.errors, ...(matchup.target?.error ? [matchup.target.error] : [])],
      combined: answer.combined?.result !== undefined,
      typhus: request.ranged!.target.groups.find((group) => group.unit === 'Typhus')?.feelNoPainSources,
    }).toEqual({ errors: [], combined: true, typhus: [{ unit: 'Deathshroud Terminators', value: 4 }] })
  })

  describe('roster rules', () => {
    it('offers Invasion Fleet Hormagaunts only calculated rules, and Synapse adds to their melee within Synapse Range', () => {
      const gaunts = (choice?: string | false) =>
        side('Tyranids', ['Hormagaunts'], { detachment: 'Invasion Fleet', ...(choice === undefined ? {} : { rules: { Synapse: choice } }) })
      const warriors = side('Necrons', ['Necron Warriors'])
      expect({
        attacker: offered(gaunts(), warriors, 'attacker'),
        defender: offered(gaunts(), warriors, 'defender'),
        synapse: fight(gaunts('Within Synapse Range'), warriors).melee() > fight(gaunts(false), warriors).melee(),
      }).toEqual({ attacker: ['Synapse', 'Adrenal Surge', 'Hyper-adaptations'], defender: ['Rapid Regeneration'], synapse: true })
    })

    it("a Spiritseer's Spirit Mark gives Wraithguard Sustained Hits 1 in both phases, and only as attacker", () => {
      const raider = side('Space Marines', ['Land Raider'])
      const wraithguard = (choice?: string | false) =>
        side('Aeldari', ['Spiritseer', 'Wraithguard'], {
          detachment: 'Warhost',
          pickIndex: 1,
          ...(choice === undefined ? {} : { rules: { 'Spirit Mark (Psychic)': choice } }),
        })
      const [off, on] = [
        fight(wraithguard(false), raider),
        fight(wraithguard('Selected unit within 6" · Against the selected target'), raider),
      ]
      const spiritseer = side('Aeldari', ['Spiritseer', 'Wraithguard'], { detachment: 'Warhost' })
      expect({
        default: wraithguard().snapshot.rules?.some((rule) => ruleKey(rule.name) === ruleKey('Spirit Mark (Psychic)')),
        ranged: on.ranged() > off.ranged(),
        melee: on.melee() > off.melee(),
        sustained: on.request.ranged!.weapons.map((weapon) => weapon.sustained),
        spiritseer: offered(spiritseer, raider, 'attacker').map(ruleKey).includes(ruleKey('Spirit Mark (Psychic)')),
        defender: offered(wraithguard(), raider, 'defender'),
      }).toEqual({ default: false, ranged: true, melee: true, sustained: [1], spiritseer: false, defender: [] })
    })

    it("Asurmen's Hand of Asuryan and Blitzing Firepower each add to his shooting", () => {
      const asurmen = (rules: Record<string, string | false>) =>
        fight(side('Aeldari', ['Asurmen'], { detachment: 'Warhost', rules }), marines())
      const off = asurmen({ 'Hand of Asuryan': false, 'Blitzing Firepower': false })
      const hand = asurmen({ 'Hand of Asuryan': 'Ability activated', 'Blitzing Firepower': false })
      const both = asurmen({ 'Hand of Asuryan': 'Ability activated', 'Blitzing Firepower': 'Target within 12"' })
      expect([hand.ranged() > off.ranged(), both.ranged() > hand.ranged()]).toEqual([true, true])
    })

    it('Gladius Intercessors ignore cover with Storm of devastation, and Armour of Contempt protects them only as defender', () => {
      const gladius = (rules: Record<string, string | false> = {}) =>
        side('Space Marines', ['Intercessor Squad'], { detachment: 'Gladius Task Force', rules })
      const storm = (choice: string | false) =>
        fight(gladius({ 'Storm of devastation': choice }), marines(), { ranged: { cover: true } }).ranged()
      const contempt = (choice: string | false) => fight(marines(), gladius({ 'Armour of Contempt': choice })).ranged()
      expect({
        open: Number(
          fight(gladius({ 'Storm of devastation': false }), marines())
            .ranged()
            .toFixed(2),
        ),
        storm: storm('Active') > storm(false),
        contempt: contempt('Active') < contempt(false),
        attacker: offered(gladius(), marines(), 'attacker').includes('Armour of Contempt'),
      }).toEqual({ open: 2.22, storm: true, contempt: true, attacker: false })
    })

    it("a Chronomancer's Solar Pulse needs the Chronomancer in the roster and lets Immortals ignore cover", () => {
      const immortals = (picks: string[], rules: Record<string, string | false> = {}) =>
        side('Necrons', picks, { detachment: 'Canoptek Court', rules })
      const pulse = (choice: string | false) =>
        fight(immortals(['Immortals', 'Chronomancer'], { 'Solar Pulse': choice }), marines(), { ranged: { cover: true } }).ranged()
      expect({
        alone: immortals(['Immortals']).rules.some((rule) => rule.name === 'Solar Pulse'),
        pulse: pulse('Condition the rule states') > pulse(false),
      }).toEqual({ alone: false, pulse: true })
    })
  })

  it.each([
    ['Blood Angels', 'Lemartes', 'ranged'],
    ['Chaos Daemons', 'Pink Horrors', 'ranged'],
    ['Astra Militarum', 'Cadian Heavy Weapons Squad', 'melee'],
    ['Aeldari', 'Jain Zar', 'melee'],
    ['Drukhari', 'Lady Malys', 'melee'],
    ['Orks', 'Deffkoptas', 'ranged'],
  ] as const)('%s %s calculates its %s source-linked equipment', (faction, name, phase) => {
    const attack = attacks(unit(faction, name))[phase]
    expect(attack.plan.errors).toEqual([])
    expect(damage(attack, phase)).toBeGreaterThan(0)
  })

  it('calculates the Avatar of Khaine’s Sustained Hits D3 shooting', () => {
    const attack = attacks(unit('Aeldari', 'Avatar of Khaine')).ranged
    expect({ errors: attack.plan.errors, damage: damage(attack, 'ranged') > 0 }).toEqual({ errors: [], damage: true })
  })

  it.each(['strike', 'sweep'])('Defiler calculates its Shearing claws %s profile', (mode) => {
    const defiler = unit('Death Guard', 'Defiler')
    const choice = attacks(defiler).melee.plan.choices.find((candidate) => candidate.label === 'Defiler · Shearing claws')!
    const option = choice.options.find((candidate) => profileName(candidate.label) === `Shearing claws - ${mode}`)!
    const attack = attacks(defiler, { [choice.key]: option.value }).melee
    expect(attack.plan.active.map(({ profile }) => profileName(profile.name))).toEqual([`Shearing claws - ${mode}`])
    expect(damage(attack, 'melee')).toBeGreaterThan(0)
  })

  it.each([
    ['Death Guard', 'Plague Marines', 10, true],
    ['Orks', 'Boyz', 10, false],
  ] as const)('%s %s ×%i searches only near the requested loadout: %s', async (faction, name, models, local) => {
    const book = bookNamed(faction)
    const data = { catalogueId: book.catalogueId, detachmentIds: [], picks: [pickOf(book, name, [], models)], pickIndex: 0 }
    const batches = []
    for await (const batch of combatLoadoutCandidates(snapshot.catalogue, data, new AbortController().signal, snapshot.rules))
      batches.push(batch)
    expect({
      local: batches.every((batch) => batch.local),
      beyondBound: batches[0]!.estimated > EXHAUSTIVE_STATES,
    }).toEqual({ local, beyondBound: local })
  })

  describe('a Loyal Protector joined to a Command Squad leading Cadian Shock Troops', () => {
    const roster = () => {
      const book = bookNamed('Astra Militarum')
      return {
        catalogueId: book.catalogueId,
        detachmentIds: [],
        picks: [
          pickOf(book, 'Cadian Shock Troops'),
          { ...pickOf(book, 'Cadian Command Squad'), attachedTo: 0 },
          { ...pickOf(book, 'Nork Deddog'), attachedTo: 1 },
        ],
      }
    }
    const members = (pickIndex: number) => {
      const projected = rosterCombatant(snapshot.catalogue, snapshot.rules, { ...roster(), pickIndex })!
      return [projected.selected, ...projected.companions.map((member) => member.selected)].map((sheet) => sheet.name).sort()
    }

    it.each([0, 2])('simulates all three from position %i as one unit', (pickIndex) => {
      expect(members(pickIndex)).toEqual(['Cadian Command Squad', 'Cadian Shock Troops', 'Nork Deddog'])
    })

    it('gives Feel No Pain 4+ to the Cadian Commander alone while Nork stands', () => {
      const projected = rosterCombatant(snapshot.catalogue, snapshot.rules, { ...roster(), pickIndex: 0 })!
      const groups = combatUnitTarget({
        sheet: projected.selected,
        carriers: projected.carriers,
        models: projected.models,
        companions: projected.companions.map((member) => ({ sheet: member.selected, carriers: member.carriers, models: member.models })),
      }).target!.groups
      expect(
        groups.flatMap((group) =>
          group.feelNoPainSources?.length ? [[group.unit, group.models, group.wounds, group.feelNoPainSources]] : [],
        ),
      ).toEqual([['Cadian Command Squad', 1, 3, [{ unit: 'Nork Deddog', value: 4 }]]])
    })

    it('counts Ogryn Bodyguard as calculated', () => {
      const projected = rosterCombatant(snapshot.catalogue, snapshot.rules, { ...roster(), pickIndex: 2 })!
      expect(projected.rules.find((rule) => rule.name === 'Ogryn Bodyguard')?.included).toBe(true)
    })
  })

  it.each([
    ['Intercessor Squad', ['Space Marines']],
    ['Assault Intercessor Squad', ['Space Marines']],
    ['Impulsor', ['Black Templars', 'Space Marines']],
  ])('lists %s only in its distinct faction contexts', (name, factions) => {
    expect(
      index
        .filter((book) => book.units.some((entry) => entry.name === name))
        .map((book) => book.name)
        .sort(),
    ).toEqual(factions)
  })
})
