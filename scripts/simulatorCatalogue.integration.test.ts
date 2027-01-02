import { beforeAll, describe, expect, it } from 'vitest'
import { calculateCombat, DEFAULT_COMBAT_OPTIONS, type CombatOptions } from '../src/core/combat'
import { defaultSnapshot } from '../src/core/combatantSnapshot'
import { type CombatFacts } from '../src/core/combatReading'
import { combatRuleChoices } from '../src/core/combatRules'
import { attackerRuleProfiles, combatAttacks } from '../src/core/combatScenario'
import { combatUnitTarget } from '../src/core/combatUnit'
import { type RosterPick } from '../src/core/roster'
import { combatUnitsFor } from '../src/shared/combatUnits'
import { combatLoadoutCandidates, EXHAUSTIVE_STATES } from '../src/shared/combatLoadouts'
import { calculateRosterPrice } from '../src/shared/pricing'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDatasheet } from '../src/shared/rosterReads'
import { vsFirstPickOf, vsOfferedPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { unitSearchKey } from './lib/bookDatasheets'
import { holdsSummaries } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsSummaries(directory))('simulator catalogue projections', () => {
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
  /** A weapon profile's name without the "➤" the BSData tree and VS Data each print before some profiles of a weapon. */
  const profileName = (name: string) => name.replace(/^➤\s*/, '')

  it('starts on the roster allegiance and recovers the linked name from an older weapon index', () => {
    const book = bookNamed('Chaos Daemons')
    const unitId = 'chaos-daemons.daemon-prince-of-chaos'
    const stock = pickOf(book, 'Daemon Prince of Chaos')
    const { catalogue, rules } = snapshot
    const data = (choice?: string) => ({
      catalogueId: book.catalogueId,
      detachmentIds: [],
      entryId: stock.entryId,
      picks: [choice ? { ...stock, vs: { ...stock.vs!, allegiance: `chaos-daemons.daemonic-allegiance.${choice}` } } : stock],
      pickIndex: 0,
    })
    const values = (sheet: NonNullable<ReturnType<typeof rosterDatasheet>>) =>
      [
        ['strike', 'S'],
        ['sweep', 'S'],
        ['infernal-cannon', 'A'],
      ].map(
        ([profile, stat]) =>
          sheet.profiles.find(({ id }) => id === `${unitId}.${profile}`)?.values.find(({ name }) => name === stat)?.value,
      )
    const fought = (choice?: string) => {
      const combatant = rosterCombatant(catalogue, rules, data(choice), undefined, { attachmentChoices: false })!
      return values(attackerRuleProfiles(defaultSnapshot(combatant), { keywords: [], rules: [] })[0]!)
    }

    expect(fought()).toEqual(['8', '6', '3'])
    expect(fought('khorne')).toEqual(['10', '8', '3'])
    expect(fought('tzeentch')).toEqual(['8', '6', '6'])

    const vsProfiles = catalogue.vsProfiles!
    const line = vsProfiles.lines[unitId]!
    const older = {
      ...catalogue,
      vsProfiles: {
        ...vsProfiles,
        lines: { ...vsProfiles.lines, [unitId]: { ...line, weapons: line.weapons.map(({ equipmentName: _omitted, ...rest }) => rest) } },
      },
    }
    expect(values(rosterDatasheet(older, data('khorne'), false, rules)!)).toEqual(['10', '8', '3'])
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
      ).toEqual([
        [
          'Cadian Command Squad',
          1,
          3,
          [{ unit: 'Nork Deddog', value: 4, actor: 2, record: 'astra-militarum.nork-deddog.ogryn-bodyguard' }],
        ],
      ])
    })

    // A search keeps what a loadout seldom changes, such as the Detachment's judged rules, between the loadouts it tries.
    it('fields each loadout a search tries as the simulator fields that loadout alone', async () => {
      const list = roster()
      const { options } = snapshot.catalogue.detachments.get(list.catalogueId)!
      const data = { ...list, detachmentIds: [options.find((option) => option.name === 'Combined Arms')!.id], pickIndex: 1 }
      const search = combatLoadoutCandidates(snapshot.catalogue, data, new AbortController().signal, snapshot.rules)
      const found = []
      for await (const batch of search) found.push(...batch.candidates)
      expect(found.length).toBeGreaterThan(10)
      for (const { members: fielded } of found) {
        const picks = data.picks.map((pick, at) => fielded.find(({ pickIndex }) => pickIndex === at)?.pick ?? pick)
        const alone = rosterCombatant(snapshot.catalogue, snapshot.rules, { ...data, picks })!
        expect(fielded.map(({ sheet, carriers, rules, models }) => ({ sheet, carriers, rules, models }))).toEqual(
          [alone, ...alone.companions].map(({ selected, carriers, rules, models }) => ({ sheet: selected, carriers, rules, models })),
        )
      }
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
