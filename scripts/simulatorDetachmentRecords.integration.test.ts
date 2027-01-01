import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { combatRuleNotCalculated, type CombatRule } from '../src/core/combatRules'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import type { TextFacts } from '../src/core/textFacts'
import { textFactsOfVsData } from '../src/shared/vsDataEffects'
import { fieldingReminders } from '../src/shared/reminderAbilities'
import { detachmentRuleSubject, reminderKey } from '../src/core/reminders'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The simulator reads a book's army rules, and its bought Detachments' rules and Stratagems, from VS Data's records.
describe.skipIf(!holdsVsData(directory))('the rules a simulated list fights with', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => bookNamed(loaded, name)
  const option = (catalogueId: string, name: string) => loaded.detachments.get(catalogueId)!.options.find((each) => each.name === name)!.id
  /** The first unit the book's picker offers, or the one named, as the simulator projects it under these Detachments. */
  const combatantOf = (
    catalogueId: string,
    detachmentIds: string[],
    unit?: string,
    from: LoadedCatalogue = loaded,
    fighting: LoadedRules | null = rules,
  ) => {
    const units = pickerUnitsFor(from, rules, catalogueId, '')
    const entryId = (unit ? units.find((candidate) => candidate.name === unit) : units[0])!.id
    const vs = vsFirstPickOf(from, { catalogueId, detachmentIds }, entryId)
    const picks = [{ entryId, ...(vs ? { vs } : {}) }]
    return rosterCombatants(from, fighting, { catalogueId, detachmentIds, picks, pickIndices: [0], inactivePicks: [] })[0]
  }
  const rulesOf = (catalogueId: string, detachmentIds: string[], unit?: string) =>
    combatantOf(catalogueId, detachmentIds, unit)?.rules ?? []

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** The rule of that name the unit fights with: its placement, and whether it calculates anything. */
  const readOf = (read: CombatRule[], name: string) => {
    const rule = read.find((each) => each.name === name)
    return rule && [rule.scope, Boolean(rule.reading?.compiled)]
  }

  /** For each rule of that name, whether the simulator reports it as not calculated. */
  const notCalculated = (read: CombatRule[], name: string) =>
    read.filter((rule) => rule.name === name).map((rule) => combatRuleNotCalculated(rule, ['attacker', 'defender']))

  // VS Data records an aura apart from the rule that grants it, and both play, each by its own record: Changehost of
  // Deceit's aura where Infernal Pacts calculates nothing, Pantheon of Woe's beside Cosmic Distortion.
  it('calculates an aura recorded apart from the rule that grants it', { timeout: 60_000 }, () => {
    const thousandSons = book('Chaos - Thousand Sons')
    const necrons = book('Xenos - Necrons')
    const pantheon = rulesOf(necrons, [option(necrons, 'Pantheon of Woe')])
    expect([
      readOf(rulesOf(thousandSons, [option(thousandSons, 'Changehost of Deceit')]), 'Daemonic Illusions (Aura)'),
      readOf(pantheon, 'Cosmic Distortion'),
      readOf(pantheon, 'Distortion Fields (Aura)'),
    ]).toEqual([
      ['detachment', true],
      ['detachment', true],
      ['detachment', true],
    ])
  })

  // An army rule other than Orders reaches the army's units as a Detachment's does; Orders keep the army's own placement.
  it('reads an army rule in the placement VS Data gives it, and Orders as the army’s own', { timeout: 60_000 }, () => {
    expect([
      readOf(rulesOf(book('Imperium - Adeptus Custodes'), []), 'Martial Ka’tah') ??
        readOf(rulesOf(book('Imperium - Adeptus Custodes'), []), "Martial Ka'tah"),
      readOf(rulesOf(book('Imperium - Astra Militarum'), []), 'Voice of Command'),
    ]).toEqual([
      ['detachment', true],
      ['unit', true],
    ])
  })

  it('fields the Kaptaris alert for the units whose datasheets have Martial Ka’tah', () => {
    const catalogueId = book('Imperium - Adeptus Custodes')
    const detachment = option(catalogueId, 'Shadowkeepers')
    const detachmentIds = [detachment]
    const units = ['Custodian Wardens', 'Anathema Psykana Rhino'].map((name, key) => ({ name, key, choices: [] }))
    const picks = units.map(({ name }) => {
      const entryId = pickerUnitsFor(loaded, rules, catalogueId, '').find((candidate) => candidate.name === name)!.id
      return { entryId, vs: vsFirstPickOf(loaded, { catalogueId, detachmentIds }, entryId)! }
    })
    const record = 'adeptus-custodes.shadowkeepers.favoured-katah-kaptaris'
    const name = 'Favoured Ka’tah: Kaptaris'
    const timings = loaded.vsRoster!.facts![`ability:${record}`]!.reminder!.timings
    const setting = {
      key: reminderKey(detachmentRuleSubject(detachment, { name, description: null, vsDataId: record })),
      ability: name,
      description: '',
      timings,
    }
    const reminders = fieldingReminders(loaded, rules, { catalogueId, detachmentIds, picks }, units, [setting])
    expect(reminders).toHaveLength(1)
    expect(reminders[0]).toMatchObject({
      vsDataId: record,
      unit: { index: 0, name: 'Custodian Wardens' },
      requiresUnitOption: { ruleRecord: 'ability:adeptus-custodes.martial-katah', optionId: 'kaptaris' },
    })
  })

  // Black Crusade is used in the Movement phase, and its record's effects reach shooting and melee attacks.
  it('reads a Detachment’s Stratagem by its VS Data record, in the phases its effects reach', { timeout: 60_000 }, () => {
    const marines = book('Chaos - Chaos Space Marines')
    const read = rulesOf(marines, [option(marines, 'Veterans of the Long War')])
    expect([readOf(read, 'Contemptuous Disregard'), readOf(read, 'Black Crusade')]).toEqual([
      ['stratagem', true],
      ['stratagem', true],
    ])
  })

  // A Stratagem a Detachment's record lists is read by its record, with or without a card the rules version writes for it.
  it('reads a Detachment’s Stratagem the rules version writes no card for', { timeout: 60_000 }, () => {
    const marines = book('Chaos - Chaos Space Marines')
    const cardless: LoadedRules = {
      ...rules!,
      detachmentDetails: new Map(
        [...rules!.detachmentDetails].map(([faction, details]) => [
          faction,
          new Map(
            [...details].map(([key, detail]) => [
              key,
              { ...detail, stratagems: detail.stratagems.filter((stratagem) => stratagem.name !== 'Contemptuous Disregard') },
            ]),
          ),
        ]),
      ),
    }
    const read = combatantOf(marines, [option(marines, 'Veterans of the Long War')], undefined, loaded, cardless)?.rules ?? []
    expect(readOf(read, 'Contemptuous Disregard')).toEqual(['stratagem', true])
  })

  // A Trap Well Laid's record reads its effects for its unit, and nothing for a Stratagem placement.
  it('reports a Stratagem its record reads nothing for once as not calculated', { timeout: 60_000 }, () => {
    const tau = book("Xenos - T'au Empire")
    const read = combatantOf(tau, [option(tau, 'Kroot Hunting Pack')], 'Kroot Carnivores')?.rules ?? []
    expect(notCalculated(read, 'A Trap Well Laid')).toEqual([true])
  })

  // Skitarii Vanguard led by Inquisitor Draxus, an ally, and a Skitarii Marshal. Doctrina Imperatives is the Skitarii units'
  // own rule, which their sheets read; its record names no keyword for the units it reaches.
  it('gives an ally no army rule, and adds no army copy beside a unit copy of the same rule', { timeout: 60_000 }, () => {
    const admech = book('Imperium - Adeptus Mechanicus')
    const units = pickerUnitsFor(loaded, rules, admech, '')
    const pick = (name: string, attachedTo?: number) => {
      const entryId = units.find((unit) => unit.name === name)!.id
      const vs = vsFirstPickOf(loaded, { catalogueId: admech, detachmentIds: [] }, entryId)
      return { entryId, ...(vs ? { vs } : {}), ...(attachedTo === undefined ? {} : { attachedTo }) }
    }
    const picks = [pick('Skitarii Vanguard'), pick('Inquisitor Draxus', 0), pick('Skitarii Marshal', 0)]
    const [combatant] = rosterCombatants(loaded, rules, {
      catalogueId: admech,
      detachmentIds: [],
      picks,
      pickIndices: [0],
      inactivePicks: [],
    })
    const doctrina = [combatant!.rules, ...combatant!.companions.map((member) => member.rules)].map((read) =>
      read.filter((rule) => rule.name === 'Doctrina Imperatives').map((rule) => rule.id.split(':')[0]),
    )
    expect(doctrina).toEqual([['unit'], [], ['unit']])
  })

  // A rule VS Data records no facts for may act in a fight, so the simulator reports it as not calculated, never drops it.
  it('reports a Detachment rule VS Data has not read as not calculated', { timeout: 60_000 }, () => {
    const thousandSons = book('Chaos - Thousand Sons')
    const changehost = option(thousandSons, 'Changehost of Deceit')
    const aura = 'thousand-sons.changehost-of-deceit.daemonic-illusions-aura'
    // As VS Data would publish the aura before reading it: its record without facts.
    const { [`ability:${aura}`]: _read, ...facts } = loaded.vsRoster!.facts ?? {}
    const unread: LoadedCatalogue = { ...loaded, vsRoster: { ...loaded.vsRoster!, facts } }
    const combatant = combatantOf(thousandSons, [changehost], undefined, unread)
    expect(notCalculated(combatant?.rules ?? [], 'Daemonic Illusions (Aura)')).toContain(true)
  })

  // A rule VS Data says takes no part in combat beyond granting Fights First is applied where the unit's sheet already has
  // it, as the catalogue gives an Emissaries Imperatus list's Custodes units, and listed as not calculated where it doesn't.
  it('lists a no-combat rule for its grants only where the unit lacks them', { timeout: 60_000 }, () => {
    const custodes = book('Imperium - Adeptus Custodes')
    const emissaries = option(custodes, 'Emissaries Imperatus')
    const heralds = 'ability:adeptus-custodes.emissaries-imperatus.heralds-of-the-throne'
    // As VS Data publishes it from v0.18.32: its grant beside a null combat block.
    const grant = { ability: 'Fights First', named: true, recipientKeywords: ['ADEPTUS CUSTODES'], to: 'unit' }
    const facts = { ...loaded.vsRoster!.facts, [heralds]: textFactsOfVsData({ combat: null, grants: { abilities: [grant] } }) }
    const noCombat: LoadedCatalogue = { ...loaded, vsRoster: { ...loaded.vsRoster!, facts } }
    const listed = ['Custodian Guard Sodality', 'Warhound Titan'].map((unit) =>
      (combatantOf(custodes, [emissaries], unit, noCombat)?.rules ?? []).some((rule) => rule.name === 'Heralds of the Throne'),
    )
    expect(listed).toEqual([false, true])
  })

  /** The snapshot with these facts laid over records' own, as the summaries hold what VS Data's `detail` blocks state. */
  const withFacts = (changes: Record<string, Partial<TextFacts>>): LoadedCatalogue => {
    const facts = { ...loaded.vsRoster!.facts }
    for (const [id, change] of Object.entries(changes)) facts[`ability:${id}`] = { ...facts[`ability:${id}`], ...change }
    return { ...loaded, vsRoster: { ...loaded.vsRoster!, facts } }
  }
  const lists = (read: CombatRule[], name: string) => read.some((rule) => rule.name === name)

  // Harbingers of Dread holds with CHAOS KNIGHTS as the Army Faction alone, so a War Dog's own copy reads in a Chaos Knights
  // list and not in a Titanicus Traitoris one.
  it('reads a datasheet’s copy of an army rule only under the Army Faction its record names', { timeout: 60_000 }, () => {
    const named = withFacts({ 'chaos-knights.harbingers-of-dread': { armyFaction: 'CHAOS KNIGHTS' } })
    expect([
      lists(combatantOf(book('Chaos - Titanicus Traitoris'), [], 'War Dog Karnivore', named)?.rules ?? [], 'Harbingers of Dread'),
      lists(combatantOf(book('Chaos - Chaos Knights'), [], 'War Dog Karnivore', named)?.rules ?? [], 'Harbingers of Dread'),
    ]).toEqual([false, true])
  })

  // Cults of the Dark Gods gives a Chaos Space Marines list's Khorne Berzerkers HERETIC ASTARTES in place of WORLD EATERS,
  // so they are the army's own units and take its army rules, as Plague Marines do in place of DEATH GUARD.
  it('gives the army’s rules to a unit an army rule makes the army’s own', { timeout: 60_000 }, () => {
    const marines = book('Chaos - Chaos Space Marines')
    const cults = withFacts({
      'chaos-space-marines.cults-of-the-dark-gods': {
        factionReplacement: {
          units: ['KHORNE BERZERKERS', 'NOISE MARINES', 'PLAGUE MARINES', 'RUBRIC MARINES'],
          keyword: 'HERETIC ASTARTES',
        },
      },
    })
    const takesDarkPacts = (unit: string) =>
      (combatantOf(marines, [], unit, cults)?.rules ?? []).some((rule) => rule.id.startsWith('army:') && rule.name === 'Dark Pacts')
    expect(['Khorne Berzerkers', 'Plague Marines'].map(takesDarkPacts)).toEqual([true, true])
  })

  // An Attached unit is one unit with every member's keywords: Illuminor Szeras's aura for NECRONS BATTLELINE units reaches
  // the Plasmancer and Royal Warden leading Immortals as it reaches the Immortals, and leaves them once they stand alone.
  it('reaches every member of an Attached unit with a rule for the unit, only while they stand attached', { timeout: 60_000 }, () => {
    const necrons = book('Xenos - Necrons')
    const detachmentIds = [option(necrons, 'Cursed Legion')]
    const units = pickerUnitsFor(loaded, rules, necrons, '')
    const pick = (name: string, attachedTo?: number) => {
      const entryId = units.find((candidate) => candidate.name === name)!.id
      const vs = vsFirstPickOf(loaded, { catalogueId: necrons, detachmentIds }, entryId)
      return { entryId, ...(vs ? { vs } : {}), ...(attachedTo === undefined ? {} : { attachedTo }) }
    }
    const augmented = (attachedTo?: number) => {
      const picks = [pick('Immortals'), pick('Plasmancer', attachedTo), pick('Royal Warden', attachedTo), pick('Illuminor Szeras')]
      return rosterCombatants(loaded, rules, { catalogueId: necrons, detachmentIds, picks, pickIndices: [0, 1, 2], inactivePicks: [] }).map(
        (combatant) => (combatant?.rules ?? []).some((rule) => rule.name.startsWith('Mechanical Augmentation')),
      )
    }
    expect([augmented(0), augmented()]).toEqual([
      [true, true, true],
      [true, false, false],
    ])
  })
})
