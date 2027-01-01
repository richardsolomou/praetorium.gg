import { describe, expect, it } from 'vitest'
import { casualtyRefusal, fieldedUnits, transportLoadOf } from './battleUnits'
import { frozenUnits } from './rosterSnapshot'
import { printedTransport } from './storedTransportText'
import { type Passenger, printedTransportSchema, transportLoad, transportRule, vsTransport } from './transport'

const RHINO =
  'This model has a **transport capacity** of 12 **Adeptus Astartes Infantry** models. It cannot transport **Gravis/Jump Pack/Terminator** models.'
const REDEEMER =
  'This model has a **transport capacity** of 14 **Adeptus Astartes Infantry** models. It cannot transport **Jump Pack** models. Each **Gravis/Terminator** model takes up the space of 2 models.'
const FALCON =
  'This model has a transport capacity of 6 **AELDARI INFANTRY** models. Each **WRAITH CONSTRUCT** model takes the space of 2 models. It cannot transport **JUMP PACK** models or **YNNARI** models (excluding **ASURYANI**, **YVRAINE** and **THE VISARCH** models).'
const GHOST_ARK = 'This model has a transport capacity of 10 **NECRON WARRIOR** models and 1 **NECRONS INFANTRY CHARACTER** model.'
const STORMRAVEN =
  'This model has a transport capacity of 12 Adeptus Astartes Infantry models. And 1 Dreadnought models. Each Jump Pack, Wulfen, Gravis, Terminator model takes up the space of 2 models. Each Centurion model takes up the space of 3 models.'
const HIEROPHANT =
  'This model has a transport capacity of 20 **TYRANIDS INFANTRY** models. Each model with a Wounds characteristic of more than 1 takes up the space of 3 models. This model cannot transport models that can **FLY**.'
const TYRANNOCYTE =
  'This model has a transport capacity of 20 **TYRANIDS INFANTRY** models, or 1 **TYRANIDS MONSTER** model with a Wounds characteristic of 12 or less. Each Infantry model with a Wounds characteristic of more than 1 takes up the space of 3 models.'
const YNNARI_VENOM =
  'This model has a transport capacity of 6 models from the following units: **THE VISARCH**, **YNNARI ARCHON**, **YNNARI INCUBI**, **YNNARI KABALITE WARRIORS**, **YNNARI SUCCUBUS**, **YNNARI WYCHES**, **YVRAINE**'
const CHIMERA =
  'This model has a transport capacity of 12 **ASTRA MILITARUM INFANTRY** models. Each **OGRYN** model takes up the space of 3 models. It cannot transport **ARTILLERY** models.'
const NIGHT_SCYTHE = 'This model has a transport capacity of 1 **NECRONS INFANTRY** unit.'
const BATTLEWAGON =
  'This model has a transport capacity of 20 **ORKS INFANTRY** models. If this model is equipped with a supa-kannon, it has a transport capacity of 15 **ORKS INFANTRY** models.'

const marines = (name: string, alive: number, ...extra: string[]): Passenger => ({
  name,
  alive,
  keywords: ['Faction: Adeptus Astartes', 'Imperium', 'Infantry', ...extra],
})
const necrons = (name: string, alive: number, ...extra: string[]): Passenger => ({
  name,
  alive,
  keywords: ['Faction: Necrons', 'Infantry', ...extra],
})
const DREADNOUGHT: Passenger = {
  name: 'Redemptor Dreadnought',
  alive: 1,
  keywords: ['Faction: Adeptus Astartes', 'Vehicle', 'Dreadnought'],
}
const INQUISITOR: Passenger = {
  name: 'Inquisitor',
  alive: 1,
  keywords: ['Faction: Agents of the Imperium', 'Infantry', 'Character'],
}
const loadIn = (printed: string, passengers: Passenger[], wargear?: { name: string; count: number }[]) =>
  transportLoad(transportRule(printedTransport(printed), wargear)!, passengers)
const used = (load: ReturnType<typeof loadIn>) => (Array.isArray(load) ? load.map((pool) => pool.used) : load.message)

describe('transport rules', () => {
  it('keeps typed load and exception alternatives when the capacity is frozen', () => {
    const capacity = vsTransport({
      loads: [[{ limit: 6, count: 'models', selectors: ['Printed capacity'], selectorTerms: [['AELDARI', 'INFANTRY']] }]],
      excluded: [
        {
          selectors: ['Printed exclusion'],
          selectorTerms: [['YNNARI']],
          except: ['Printed exception', 'Yvraine'],
          exceptTerms: [['ASURYANI'], { unresolved: true }],
        },
      ],
      space: [{ selectors: ['Printed space'], selectorTerms: [['WRAITH CONSTRUCT']], size: 2 }],
    })
    const checked = printedTransportSchema.parse(JSON.parse(JSON.stringify(capacity)))
    const rule = transportRule(checked)!
    const keywords = ['Faction: Aeldari', 'Infantry', 'Ynnari']
    const passenger = { name: 'Passenger', alive: 2, keywords }
    expect(transportLoad(rule, [passenger])).toMatchObject({ code: 'transport-ineligible' })
    expect(used(transportLoad(rule, [{ ...passenger, keywords: [...keywords, 'Asuryani', 'Wraith Construct'] }]))).toEqual([4])
    expect(used(transportLoad(rule, [{ ...passenger, keywords: [...keywords, 'Yvraine'] }]))).toEqual([2])
    expect(transportLoad(rule, [{ ...passenger, keywords: ['Aeldari Infantry'] }])).toMatchObject({ code: 'transport-ineligible' })
  })

  it.each([
    ['a capacity of models', 'This model has a transport capacity of 12 **INFANTRY** models.', [12]],
    ['a choice of keywords', 'This model has a transport capacity of 7 **TACTICUS** or **PHOBOS INFANTRY** models.', [7]],
    ['bold markup around the term', RHINO, [12]],
    ['a second allowance', GHOST_ARK, [10, 1]],
    ['an allowance in its own sentence', STORMRAVEN, [12, 1]],
  ])('reads %s', (_scenario, printed, capacities) => {
    expect(transportRule(printedTransport(printed))?.loads[0]?.map((pool) => pool.capacity)).toEqual(capacities)
  })

  it.each([
    [
      'a capacity that changes in play',
      'This model has a transport capacity of 12 INFANTRY models. While carrying a DREADNOUGHT, its transport capacity is reduced to 6 INFANTRY models.',
    ],
    [
      'a space that does not say which allowance it fills',
      'This model has a transport capacity of 45 Adeptus Astartes Infantry models. And 2 Dreadnought models. Each **Dreadnought** model take up the space of a number of models equal to their **W** characteristic.',
    ],
    ['a capacity without a wargear selection to decide it', BATTLEWAGON],
  ])('does not read %s', (_scenario, printed) => {
    expect(transportRule(printedTransport(printed))).toBeNull()
  })

  it.each([
    [[], 20],
    [[{ name: 'supa-kannon', count: 1 }], 15],
  ])('uses the Battlewagon capacity for its selected wargear', (wargear, capacity) => {
    expect(transportRule(printedTransport(BATTLEWAGON), wargear)?.loads[0]?.[0]?.capacity).toBe(capacity)
  })

  it('ignores the sentences about splitting a unit to embark', () => {
    const immolator =
      'This model has a transport capacity of 6 **ADEPTA SORORITAS INFANTRY** models. It cannot transport **JUMP PACK** models or the **TRIUMPH OF SAINT KATHERINE**.\n\nAt the start of the Declare Battle Formations step, you can select one **Battle Sisters Squad** from your army. If you do, that unit is split into two units, each containing as equal a number of models as possible. One of these units must start the battle embarked within this TRANSPORT; the other can start the battle embarked within another TRANSPORT, or it can be deployed as a separate unit.’'
    expect(transportRule(printedTransport(immolator))?.loads[0]?.[0]?.capacity).toBe(6)
  })
})

describe('transport loads', () => {
  it('carries the keywords it names', () => {
    expect(used(loadIn(RHINO, [marines('Intercessor Squad', 5, 'Tacticus')]))).toEqual([5])
  })

  it.each([
    ['the rule excludes', marines('Terminator Squad', 5, 'Terminator')],
    ['without the keywords it carries', DREADNOUGHT],
    ['of another faction', { name: 'Boyz', alive: 10, keywords: ['Faction: Orks', 'Infantry'] }],
    ['whose datasheet prints no keywords', { name: 'Sentry Gun', alive: 1, keywords: [] }],
  ])('refuses a unit %s', (_scenario, passenger) => {
    expect(used(loadIn(RHINO, [passenger]))).toBe(`this transport cannot carry ${passenger.name}`)
  })

  it('counts the space a larger model takes', () => {
    expect(used(loadIn(REDEEMER, [marines('Terminator Squad', 5, 'Terminator')]))).toEqual([10])
  })

  it('refuses passengers whose space exceeds the capacity', () => {
    expect(used(loadIn(REDEEMER, [marines('Terminator Squad', 5, 'Terminator'), marines('Intercessor Squad', 5)]))).toBe(
      'this transport can carry at most 14 models',
    )
  })

  it('carries a unit in the allowance that names it', () => {
    expect(used(loadIn(STORMRAVEN, [marines('Intercessor Squad', 5), DREADNOUGHT]))).toEqual([5, 1])
  })

  it('names every allowance when the passengers fit none of them', () => {
    expect(used(loadIn(STORMRAVEN, [{ ...DREADNOUGHT, alive: 2 }]))).toBe(
      'this transport can carry at most 12 Adeptus Astartes Infantry and 1 Dreadnought models',
    )
  })

  it('counts a capacity in units by unit, whatever its size', () => {
    expect(used(loadIn(NIGHT_SCYTHE, [necrons('Necron Warriors', 20)]))).toEqual([1])
  })

  it('counts a leader and the unit it joins as one unit', () => {
    const warriors = { ...necrons('Necron Warriors', 10), key: 'warriors' }
    const overlord = { ...necrons('Overlord', 1, 'Character'), key: 'overlord', attachedTo: 'warriors' }
    expect(used(loadIn(NIGHT_SCYTHE, [warriors, overlord]))).toEqual([1])
  })

  it('refuses a second unit beyond a capacity in units', () => {
    expect(used(loadIn(NIGHT_SCYTHE, [necrons('Necron Warriors', 10), necrons('Immortals', 5)]))).toBe(
      'this transport can carry at most 1 unit',
    )
  })

  it('carries a character in its own allowance', () => {
    const warriors = necrons('Necron Warriors', 10, 'Necron Warriors')
    expect(used(loadIn(GHOST_ARK, [warriors, necrons('Overlord', 1, 'Character')]))).toEqual([10, 1])
  })

  it.each([
    ['Asuryani', ['Faction: Aeldari', 'Infantry', 'Ynnari', 'Asuryani'], [5]],
    ['Ynnari Wyches', ['Faction: Aeldari', 'Infantry', 'Ynnari'], 'this transport cannot carry Ynnari Wyches'],
  ])('applies the exceptions to an excluded keyword for %s', (name, keywords, expected) => {
    expect(used(loadIn(FALCON, [{ name, alive: 5, keywords }]))).toEqual(expected)
  })

  it.each([
    ['Ynnari Wyches', ['Faction: Aeldari', 'Infantry', 'Ynnari', 'Wyches'], [5]],
    ['Wyches', ['Faction: Aeldari', 'Infantry', 'Wyches'], 'this transport cannot carry Wyches'],
  ])('carries only the units a rule lists for %s', (name, keywords, expected) => {
    expect(used(loadIn(YNNARI_VENOM, [{ name, alive: 5, keywords }]))).toEqual(expected)
  })

  it.each([
    ['one Wound', 1, [5]],
    ['more Wounds', 2, [15]],
  ])('counts the space of a model with %s', (_scenario, wounds, expected) => {
    expect(used(loadIn(HIEROPHANT, [{ name: 'Termagants', alive: 5, wounds, keywords: ['Faction: Tyranids', 'Infantry'] }]))).toEqual(
      expected,
    )
  })

  it('refuses a unit that can fly', () => {
    const gargoyles = { name: 'Gargoyles', alive: 10, wounds: 1, keywords: ['Faction: Tyranids', 'Infantry', 'Fly'] }
    expect(used(loadIn(HIEROPHANT, [gargoyles]))).toBe('this transport cannot carry Gargoyles')
  })

  it('refuses a unit whose Wounds the rule needs but the roster does not hold', () => {
    expect(used(loadIn(HIEROPHANT, [{ name: 'Tyranid Warriors', alive: 3, keywords: ['Faction: Tyranids', 'Infantry'] }]))).toBe(
      'Tyranid Warriors has no single Wounds characteristic for this transport to measure',
    )
  })

  it.each([
    ['a monster in its other load', { name: 'Carnifex', alive: 1, wounds: 9, keywords: ['Faction: Tyranids', 'Monster'] }, [1]],
    [
      'a monster above its Wounds limit',
      { name: 'Tyrannofex', alive: 1, wounds: 16, keywords: ['Faction: Tyranids', 'Monster'] },
      'this transport cannot carry Tyrannofex',
    ],
  ])('fills one of the loads a transport offers with %s', (_scenario, passenger, expected) => {
    expect(used(loadIn(TYRANNOCYTE, [passenger]))).toEqual(expected)
  })

  it('refuses passengers that fit no single load', () => {
    const carnifex = { name: 'Carnifex', alive: 1, wounds: 9, keywords: ['Faction: Tyranids', 'Monster'] }
    const termagants = { name: 'Termagants', alive: 10, wounds: 1, keywords: ['Faction: Tyranids', 'Infantry'] }
    expect(used(loadIn(TYRANNOCYTE, [carnifex, termagants]))).toBe(
      'this transport can carry at most 20 TYRANIDS INFANTRY, or 1 TYRANIDS MONSTER (up to 12 Wounds) models',
    )
  })

  it('matches a keyword printed with a curly apostrophe', () => {
    const devilfish = 'This model has a transport capacity of 12 **T’AU EMPIRE INFANTRY** models.'
    expect(used(loadIn(devilfish, [{ name: 'Strike Team', alive: 10, keywords: ["Faction: T'au Empire", 'Infantry'] }]))).toEqual([10])
  })

  it('carries a passenger that rides as another unit', () => {
    const scions = { name: 'Tempestus Scions', alive: 10, keywords: ['Faction: Astra Militarum', 'Infantry', 'Militarum Tempestus'] }
    expect(used(loadIn(CHIMERA, [scions, { ...INQUISITOR, ridesAs: scions.keywords }]))).toEqual([11])
  })

  it('counts the space a passenger that rides as another unit takes by its own keywords', () => {
    const bullgryns = { name: 'Bullgryn Squad', alive: 3, keywords: ['Faction: Astra Militarum', 'Infantry', 'Ogryn'] }
    expect(used(loadIn(CHIMERA, [bullgryns, { ...INQUISITOR, ridesAs: bullgryns.keywords }]))).toEqual([10])
  })

  it('counts the space an ability fixes over the space the transport prints', () => {
    const valkyrie =
      'This model has a transport capacity of 12 **ASTRA MILITARUM INFANTRY** models. Each **OGRYN** model takes up the space of 2 models.'
    const bodyguard = { name: 'Ogryn Bodyguard', alive: 1, keywords: ['Faction: Astra Militarum', 'Infantry', 'Ogryn'], space: 3 }
    expect(used(loadIn(valkyrie, [bodyguard]))).toEqual([3])
  })

  it('counts a passenger frozen without keywords one space per model', () => {
    expect(used(loadIn(RHINO, [{ name: 'Terminator Squad', alive: 5 }]))).toEqual([5])
  })
})

// VS Data's `embarking` with `own-unit`, as an Aquila Kill Team's Gravis Veterans: the unit's keywords hold GRAVIS through them.
describe('models that ride wherever the rest of their unit can', () => {
  const rest = ['Faction: Adeptus Astartes', 'Imperium', 'Infantry', 'Kill Team']
  const killTeam = (alive: number[], model = 'team.gravis') => ({
    key: 'team',
    name: 'Kill Team',
    alive: alive.reduce((total, count) => total + count, 0),
    keywords: [...rest, 'Gravis'],
    modelLines: [
      { models: 4, model: 'team.veteran' },
      { models: 1, model },
    ],
    lines: alive.map((count) => ({ alive: count })),
    embarksWithOwnUnit: { models: ['team.gravis'], keywords: rest, space: 2 },
  })
  const loadOf = (printed: string, alive: number[], model?: string) => {
    const load = transportLoadOf({ transportRule: printed }, [killTeam(alive, model)])
    return Array.isArray(load) ? load.map((pool) => pool.used) : load.code
  }

  it('carries them in a transport that refuses their keywords, in the places their rule sets', () => {
    expect(loadOf(RHINO, [4, 1])).toEqual([6])
    expect(loadOf(RHINO, [0, 1])).toEqual([2])
  })

  it('counts the unit once where the transport counts units', () => {
    const shuttle = 'This model has a transport capacity of 1 **ADEPTUS ASTARTES INFANTRY** unit.'
    expect(loadOf(shuttle, [4, 1])).toEqual([1])
  })

  it('carries the unit whole by its keywords where its lines lost the models’ IDs', () => {
    expect(loadOf(RHINO, [4, 1], 'team.other')).toBe('transport-ineligible')
  })
})

it('embarks as the named keywords only in matching transports and still applies their exclusions', () => {
  const passenger = {
    name: 'Cyclops Demolition Vehicle',
    alive: 1,
    keywords: ['Faction: Astra Militarum', 'Vehicle'],
    embarksAs: [{ as: ['INFANTRY'], within: ['ASTRA MILITARUM'], space: 7 }],
  }
  const load = (keywords: string[], excluded: { selectors: string[] }[] = []) =>
    transportLoadOf(
      { keywords, transportCapacity: vsTransport({ loads: [[{ limit: 12, count: 'models', selectors: ['INFANTRY'] }]], excluded })! },
      [passenger],
    )
  expect(load(['Faction: Astra Militarum', 'Transport'])).toMatchObject([{ used: 7 }])
  expect(load(['Transport'])).toMatchObject({ code: 'transport-ineligible' })
  expect(load(['Astra Militarum', 'Transport'], [{ selectors: ['INFANTRY'] }])).toMatchObject({ code: 'transport-ineligible' })
})

describe("VS Data's typed transport capacity", () => {
  const falcon = vsTransport({
    loads: [[{ limit: 6, count: 'models', selectors: ['AELDARI INFANTRY'] }]],
    excluded: [{ selectors: ['JUMP PACK'] }, { selectors: ['YNNARI'], except: ['ASURYANI', 'YVRAINE', 'THE VISARCH'] }],
    space: [{ selectors: ['WRAITH CONSTRUCT'], size: 2 }],
  })
  const tyrannocyte = vsTransport({
    loads: [
      [{ limit: 20, count: 'models', selectors: ['TYRANIDS INFANTRY'] }],
      [{ limit: 1, count: 'models', selectors: ['TYRANIDS MONSTER'], maxWounds: 12 }],
    ],
  })
  const load = (capacity: typeof falcon, passenger: Passenger) => transportLoad(transportRule(capacity)!, [passenger])

  it('refuses a unit an exclusion names', () => {
    expect(load(falcon, { name: 'Ynnari Wyches', alive: 5, keywords: ['Aeldari', 'Infantry', 'Ynnari'] })).toMatchObject({
      code: 'transport-ineligible',
    })
  })

  it('carries a unit the exclusion excepts', () => {
    expect(load(falcon, { name: 'Guardians', alive: 6, keywords: ['Aeldari', 'Infantry', 'Ynnari', 'Asuryani'] })).toMatchObject([
      { used: 6 },
    ])
  })

  const bastion = vsTransport({
    loads: [[{ limit: 10, count: 'models', selectors: ['INFANTRY'] }]],
    excluded: [{ moreWoundsThan: 3, except: ['CHARACTER'] }],
  })

  it('refuses a model with more wounds than an exclusion allows', () => {
    expect(load(bastion, { name: 'Bullgryns', alive: 3, wounds: 4, keywords: ['Infantry', 'Ogryn'] })).toMatchObject({
      code: 'transport-ineligible',
    })
  })

  it('carries a model the wounds exclusion excepts', () => {
    expect(load(bastion, { name: 'Lord Solar', alive: 1, wounds: 6, keywords: ['Infantry', 'Character'] })).toMatchObject([{ used: 1 }])
  })

  it('counts the space a model takes', () => {
    expect(load(falcon, { name: 'Wraithguard', alive: 4, keywords: ['Aeldari', 'Infantry', 'Wraith Construct'] })).toMatchObject({
      code: 'transport-full',
    })
  })

  it('carries a unit in its other load', () => {
    expect(load(tyrannocyte, { name: 'Carnifex', alive: 1, wounds: 9, keywords: ['Tyranids', 'Monster'] })).toMatchObject([{ used: 1 }])
  })

  it('carries units in an other load of several allowances', () => {
    const orion = vsTransport({
      loads: [
        [{ limit: 12, count: 'models', selectors: ['ADEPTUS CUSTODES INFANTRY'] }],
        [
          { limit: 1, count: 'models', selectors: ['DREADNOUGHT'] },
          { limit: 6, count: 'models', selectors: ['ADEPTUS CUSTODES INFANTRY'] },
        ],
      ],
    })
    expect(
      transportLoad(transportRule(orion)!, [
        { name: 'Contemptor-Achillus Dreadnought', alive: 1, keywords: ['Adeptus Custodes', 'Vehicle', 'Walker', 'Dreadnought'] },
        { name: 'Custodian Guard', alive: 5, keywords: ['Adeptus Custodes', 'Infantry'] },
      ]),
    ).toMatchObject([{ used: 1 }, { used: 5 }])
  })

  describe('a Tidewall Shieldline with its defence platform', () => {
    const capacity = vsTransport(
      {
        loads: [[{ limit: 11, count: 'models', selectors: ['T’AU EMPIRE INFANTRY'] }]],
        whenEquipped: [{ model: 'platform', pool: { limit: 22, count: 'models', selectors: ['T’AU EMPIRE INFANTRY'] } }],
      },
      ({ model }) => (model === 'platform' ? 'Tidewall Defence Platform' : undefined),
    )!
    const [shieldline] = frozenUnits(
      [{ entryId: 'shieldline' }],
      [
        {
          key: 0,
          entryId: 'shieldline',
          name: 'Tidewall Shieldline',
          points: 105,
          group: 'fortification',
          keywords: ['Fortification', 'Transport'],
          toggles: [],
          size: { models: 2, resizable: false },
          modelLines: [
            { name: 'Defence Platform', model: 'platform', models: 1, wargear: [] },
            { name: 'Tidewall Shieldline', model: 'shieldline', models: 1, wargear: [] },
          ],
          attachment: null,
          wargear: [],
          enhancements: [],
          upgrades: [],
          formationOptions: [],
          prebattleRules: [],
          transport: true,
        },
      ],
      [{ entryId: 'shieldline', transportCapacity: printedTransportSchema.parse(capacity) }],
    )
    const strikeTeams = [1, 2].map((at) => ({ name: `Strike Team ${at}`, alive: 10, keywords: ["Faction: T'au Empire", 'Infantry'] }))

    it('carries 22 models', () => {
      expect(transportLoadOf(shieldline, strikeTeams)).toMatchObject([{ used: 20 }])
    })

    it('carries 11 once the platform is destroyed', () => {
      const lines = [
        { alive: 0, damage: 0 },
        { alive: 1, damage: 0 },
      ]
      expect(transportLoadOf({ ...shieldline!, lines }, strikeTeams)).toMatchObject({ code: 'transport-full' })
    })

    it('matches an older freeze by its model line name', () => {
      const { equipment: _equipment, ...condition } = capacity.conditions[0]!
      const legacy = {
        ...shieldline!,
        transportCapacity: { ...capacity, conditions: [condition] },
        modelLines: shieldline!.modelLines!.map(({ model, ...line }) =>
          model === 'platform' ? { ...line, name: 'Tidewall Defence Platform' } : line,
        ),
      }
      expect(transportLoadOf(legacy, strikeTeams)).toMatchObject([{ used: 20 }])
    })
  })

  it('uses the exact wargear record in a row of namesakes', () => {
    const capacity = vsTransport(
      {
        loads: [[{ limit: 10, count: 'models', selectors: ['INFANTRY'] }]],
        whenEquipped: [{ wargear: 'kannon', pool: { limit: 6, count: 'models', selectors: ['INFANTRY'] } }],
      },
      () => 'Kannon',
    )!
    const equipped = [
      {
        name: 'Renamed Kannon',
        count: 2,
        records: [
          { id: 'kannon', count: 1 },
          { id: 'other', count: 1 },
        ],
      },
    ]
    const namesake = [{ name: 'Kannon', count: 1, records: [{ id: 'other', count: 1 }] }]
    expect(transportRule(capacity, equipped)?.loads[0]?.[0]?.capacity).toBe(6)
    expect(transportRule(capacity, namesake)?.loads[0]?.[0]?.capacity).toBe(10)
  })

  it('caps a kind of model within an allowance, as a Sokar-pattern Stormbird carries one Rhino in its places', () => {
    const stormbird = vsTransport({
      loads: [
        [{ limit: 55, count: 'models', selectors: ['ADEPTUS ASTARTES INFANTRY', 'RHINO'], upTo: [{ limit: 1, selectors: ['RHINO'] }] }],
      ],
      space: [{ selectors: ['RHINO'], size: 25 }],
    })
    const rhino = (): Passenger => ({ name: 'Rhino', alive: 1, keywords: ['Faction: Adeptus Astartes', 'Vehicle', 'Transport', 'Rhino'] })
    const tacticals = (alive: number) => marines('Tactical Squad', alive)
    const aboard = (...passengers: Passenger[]) => transportLoad(transportRule(stormbird)!, passengers)
    expect(used(aboard(rhino(), tacticals(30)))).toEqual([55])
    expect(aboard(rhino(), tacticals(31))).toMatchObject({ code: 'transport-full' })
    // Two Rhinos take 50 of the 55 places, but only one may ride.
    expect(aboard(rhino(), rhino())).toMatchObject({ code: 'transport-full' })
  })

  describe('models an allowance seats by their Wounds', () => {
    const aboard = (capacity: Parameters<typeof vsTransport>[0], ...passengers: Passenger[]) => {
      // A battle log carries the capacity through its schema, which an older one leaves without the field.
      const frozen = printedTransportSchema.parse(vsTransport(capacity))
      return transportLoad(transportRule(frozen)!, passengers)
    }
    const mastodon: Parameters<typeof vsTransport>[0] = {
      loads: [
        [{ limit: 45, count: 'models', selectors: ['ADEPTUS ASTARTES INFANTRY'], byWounds: [{ limit: 2, selectors: ['DREADNOUGHT'] }] }],
      ],
    }
    const dreadnought = (wounds?: number): Passenger => ({
      name: 'Dreadnought',
      alive: 1,
      ...(wounds ? { wounds } : {}),
      keywords: ['Faction: Adeptus Astartes', 'Vehicle', 'Walker', 'Dreadnought'],
    })

    it('take a Mastodon’s places by their Wounds beside its infantry', () => {
      expect(used(aboard(mastodon, dreadnought(8), marines('Tactical Squad', 37)))).toEqual([45])
      expect(aboard(mastodon, dreadnought(8), marines('Tactical Squad', 38))).toMatchObject({ code: 'transport-full' })
    })

    it('are capped by number whatever places are left', () => {
      expect(used(aboard(mastodon, dreadnought(8), dreadnought(8)))).toEqual([16])
      expect(used(aboard(mastodon, dreadnought(8), dreadnought(8), dreadnought(8)))).toBe(
        'this transport can carry at most 45 models (up to 2 DREADNOUGHT)',
      )
    })

    it('are not counted where their Wounds are unknown', () => {
      expect(aboard(mastodon, dreadnought())).toMatchObject({ code: 'transport-capacity-unknown' })
    })

    it('ride an Orca Dropship only that way, though its own keywords admit them and its spaces size them', () => {
      const orca: Parameters<typeof vsTransport>[0] = {
        loads: [[{ limit: 48, count: 'models', selectors: ['T’AU EMPIRE INFANTRY'], byWounds: [{ limit: 6, selectors: ['BATTLESUIT'] }] }]],
        space: [{ selectors: ['BATTLESUIT'], moreWoundsThan: 3, size: 4 }],
      }
      const suits = (alive: number, wounds: number, kind: string): Passenger => ({
        name: 'Battlesuits',
        alive,
        wounds,
        keywords: ["Faction: T'au Empire", kind, 'Battlesuit'],
      })
      expect(used(aboard(orca, suits(6, 5, 'Infantry')))).toEqual([30])
      expect(aboard(orca, suits(6, 5, 'Infantry'), suits(1, 5, 'Infantry'))).toMatchObject({ code: 'transport-full' })
      expect(used(aboard(orca, suits(1, 14, 'Vehicle'), suits(3, 5, 'Infantry')))).toEqual([29])
    })
  })

  describe('a Death Korps Grenadier Squad, whose Heavy Weapons Team alone takes two places', () => {
    const arvus = vsTransport({
      loads: [[{ limit: 10, count: 'models', selectors: ['ASTRA MILITARUM INFANTRY'] }]],
      space: [{ selectors: ['DEATH KORPS GRENADIER SQUAD'], size: 2 }],
      modelSpace: [
        { models: ['squad.sergeant', 'squad.grenadiers'], size: 1 },
        { models: ['squad.team'], size: 2 },
      ],
    })!
    const line = (name: string, models: number, model?: string) => ({ name, models, ...(model ? { model } : {}), wargear: [] })
    const fielded = (modelLines: ReturnType<typeof line>[]) =>
      fieldedUnits([
        { key: 'arvus', name: 'Arvus Lighter', points: 0, models: 1, transportCapacity: printedTransportSchema.parse(arvus) },
        {
          key: 'squad',
          name: 'Death Korps Grenadier Squad',
          points: 0,
          models: modelLines.reduce((total, { models }) => total + models, 0),
          modelLines,
          keywords: ['Faction: Astra Militarum', 'Infantry', 'Death Korps Grenadier Squad'],
        },
      ])
    // The grenadier with a meltagun is named for it, so only the model's ID finds it in the capacity.
    const squad = [
      line('Grenadier Sergeant', 1, 'squad.sergeant'),
      line('Meltagun', 1, 'squad.grenadiers'),
      line('Grenadiers', 6, 'squad.grenadiers'),
      line('Heavy Weapons Team', 1, 'squad.team'),
    ]

    it('is counted per model', () => {
      const [transport, passengers] = fielded(squad)
      expect(transportLoadOf(transport, [passengers!])).toMatchObject([{ used: 10 }])
    })

    it('takes its largest size where an older battle froze no model IDs', () => {
      const [transport, passengers] = fielded(squad.slice(0, 3).map(({ name, models }) => line(name, models)))
      expect(transportLoadOf(transport, [passengers!])).toMatchObject({ code: 'transport-full' })
    })

    it('needs the places of the model that comes back', () => {
      const [transport, passengers] = fielded(squad)
      const other = {
        ...passengers!,
        key: 'other',
        models: 1,
        alive: 1,
        modelLines: undefined,
        lines: undefined,
        keywords: ['Faction: Astra Militarum', 'Infantry'],
      }
      const standing = (alive: number[]) => [
        transport!,
        { ...other, embarkedIn: 'arvus' },
        {
          ...passengers!,
          embarkedIn: 'arvus',
          alive: alive.reduce((total, count) => total + count, 0),
          lines: alive.map((count) => ({ alive: count, damage: 0 })),
        },
      ]
      const back = (alive: number[], at: number) =>
        casualtyRefusal(standing(alive), { kind: 'wound-unit', unitKey: 'squad', delta: 1, line: at })
      // The team needs two of the ten places back, so it fits beside eight taken and not beside nine.
      expect(back([1, 1, 5, 0], 3)).toBeNull()
      expect(back([1, 1, 6, 0], 3)).toMatchObject({ code: 'transport-full' })
      expect(back([1, 1, 5, 1], 2)).toMatchObject({ code: 'transport-full' })
    })
  })

  it('leaves a capacity to the printed rule where the wargear changing it has no name', () => {
    expect(
      vsTransport({
        loads: [[{ limit: 6, count: 'models', selectors: ['INFANTRY'] }]],
        whenEquipped: [{ wargear: 'w', pool: { limit: 2, count: 'models', selectors: ['INFANTRY'] } }],
      }),
    ).toBeNull()
  })
})
