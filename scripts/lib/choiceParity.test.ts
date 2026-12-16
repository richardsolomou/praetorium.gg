import { expect, it } from 'vitest'
import { vsDataDefinitions } from '../../src/core/vsDataConstruction'
import type { VsRosterUnit } from '../../src/core/vsDataRoster'
import { vsFirstFielding, vsUnitOptions, vsUnitProblems } from '../../src/core/vsDataUnit'
import {
  abilitiesAgree,
  bearerLineReached,
  bearerSaveLines,
  bearingOf,
  changeAlone,
  classDelta,
  deadOverrides,
  deadRulings,
  legalMost,
  onlyKeywordsAdded,
  optionalModelGroups,
  optionGrantsAgree,
  parityListing,
  profileFamiliesAgree,
  sheetDelta,
  sizesWithOptionalModels,
  vsChoiceWitness,
  vsLegalFieldings,
  vsLegalSteps,
  withBearerSaves,
} from './choiceParity'

// The entries a listing compares a unit by.
const entriesOf = (listing: ReturnType<typeof parityListing>, unitId: string) =>
  [...listing.values()].flatMap((listed) => (listed.unitId === unitId ? [listed.entryId] : [])).toSorted()

it('compares each book’s datasheet where books share one catalogue entry', () => {
  // The Ministorum Priest's one BSData entry stands for a datasheet in each of three books.
  const priest = (catalogueId: string, unitId: string, direct: boolean) => ({
    catalogueId,
    entryId: 'bae0-e71d-e269-e7af',
    unitId,
    own: true,
    direct,
  })
  const listing = parityListing([
    priest('sororitas', 'adepta-sororitas.ministorum-priest', false),
    priest('militarum', 'astra-militarum.ministorum-priest', false),
    priest('agents', 'imperial-agents.ministorum-priest', true),
  ])
  expect([...new Set([...listing.values()].map((listed) => listed.unitId))].toSorted()).toEqual([
    'adepta-sororitas.ministorum-priest',
    'astra-militarum.ministorum-priest',
    'imperial-agents.ministorum-priest',
  ])
})

it('drops another book’s datasheet a catalogue takes in where the unit has an entry of its own', () => {
  const listing = parityListing([
    { catalogueId: 'militarum', entryId: 'bae0-e71d-e269-e7af', unitId: 'astra-militarum.ministorum-priest', own: true, direct: false },
    { catalogueId: 'militarum', entryId: '1a39-2529-3722-60d3', unitId: 'astra-militarum.ministorum-priest', own: true, direct: true },
  ])
  expect(entriesOf(listing, 'astra-militarum.ministorum-priest')).toEqual(['1a39-2529-3722-60d3'])
})

it('compares a unit by each of its own entries, as several books print it', () => {
  // A Hell Blade's Chaos Space Marines, Death Guard and World Eaters entries are each its own.
  const listing = parityListing([
    { catalogueId: 'chaos', entryId: 'csm', unitId: 'chaos-space-marines.hell-blade', own: true, direct: true },
    { catalogueId: 'death-guard', entryId: 'dg', unitId: 'chaos-space-marines.hell-blade', own: false, direct: true },
    { catalogueId: 'world-eaters', entryId: 'we', unitId: 'chaos-space-marines.hell-blade', own: false, direct: true },
  ])
  expect(entriesOf(listing, 'chaos-space-marines.hell-blade')).toEqual(['csm', 'dg', 'we'])
})

it('agrees where VS Data’s sheet adds only the ability its selected wargear’s own record brings', () => {
  expect(abilitiesAgree(['Gun Drone'], [], new Set(['Gun Drone']))).toBe(true)
})

it('flags an ability VS Data’s sheet adds that the selected wargear’s own record does not bring', () => {
  expect(abilitiesAgree(['Gun Drone', 'Feel No Pain'], [], new Set(['Gun Drone']))).toBe(false)
})

const veteran = (toughness: string) => ({
  name: 'Deathwatch Veteran (Storm Shield)',
  values: [
    { name: 'M', value: '6"' },
    { name: 'T', value: toughness },
    { name: 'Sv', value: '3+' },
    { name: 'W', value: '2' },
    { name: 'Ld', value: '6+' },
    { name: 'OC', value: '2' },
    { name: 'InSv', value: '4+' },
    { name: 'Base', value: '32mm' },
  ],
})
const veteranLine = 'Deathwatch Veteran:6"/5/3+/2/6+/2/32mm'
const shield = ['Storm shield']

it('leaves out a line VS Data’s sheet adds for a model bearing the save its selected wargear brings', () => {
  expect([...bearerSaveLines([veteran('5')], [veteranLine], shield)]).toEqual(['Deathwatch Veteran (Storm Shield):6"/5/3+/2/6+/2/4+/32mm'])
})

it('keeps a bearer’s line whose other characteristics differ from the catalogue’s line for the model', () => {
  expect(bearerSaveLines([veteran('6')], [veteranLine], shield).size).toBe(0)
})

it('keeps a bearer’s line named for wargear the VS build did not select', () => {
  expect(bearerSaveLines([veteran('5')], [veteranLine], ['Combat shield']).size).toBe(0)
})

// Stat lines whose names are what is compared; their values stand for a model's characteristics.
const line = (name: string, save?: string) => ({
  name,
  values: [{ name: 'OC', value: '2' }, ...(save ? [{ name: 'InSv', value: save }] : []), { name: 'Base', value: '25mm' }],
})
const linesOf = (lines: readonly { name: string; values: readonly { value: string }[] }[]) =>
  lines.map((shown) => `${shown.name}:${shown.values.map((value) => value.value).join('/')}`)
// An Imperial Navy Breachers squad's Endurant Shield, taken with the heavy shotgun, which VS Data lists for its bearer.
const endurantShield = { model: 'Navis Armsman', bearers: 1, value: '4+', source: 'Endurant Shield' }
const armsmen = bearingOf(
  [['Endurant Shield and Navis Heavy Shotgun', 'Endurant Shield', 'Navis Heavy Shotgun'], ['Plasma Gun']],
  [{ name: 'Navis Armsman', count: 9 }],
)

it('puts a save only its bearers gain on the line named for the wargear granting it, not on the model’s own line', () => {
  const placed = withBearerSaves(
    [line('Navis Armsman w/ heavy shotgun'), line('Navis Armsman w/ plasma gun'), line('Navis Armsman')],
    [endurantShield],
    armsmen,
  )
  expect(linesOf(placed.lines)).toEqual([
    'Navis Armsman w/ heavy shotgun:2/4+/25mm',
    'Navis Armsman w/ plasma gun:2/25mm',
    'Navis Armsman:2/25mm',
  ])
  expect(placed.unplaced).toEqual([])
})

it('keeps a save off the line of other selected wargear, and lists it as on no line', () => {
  const placed = withBearerSaves([line('Navis Armsman w/ plasma gun'), line('Navis Armsman')], [endurantShield], armsmen)
  expect(linesOf(placed.lines)).toEqual(['Navis Armsman w/ plasma gun:2/25mm', 'Navis Armsman:2/25mm'])
  expect(placed.unplaced).toEqual([endurantShield])
})

it('puts a save on a line named for its source, for a model whose name the line starts', () => {
  const save = { model: 'Deathwatch Veteran with Heavy Thunder Hammer and Bolt Pistol', bearers: 1, value: '4+', source: 'Storm Shield' }
  const placed = withBearerSaves([line('Deathwatch Veteran (Storm Shield)'), line('Deathwatch Veteran')], [save], bearingOf([], []))
  expect(linesOf(placed.lines)).toEqual(['Deathwatch Veteran (Storm Shield):2/4+/25mm', 'Deathwatch Veteran:2/25mm'])
})

// A Vanguard Veteran Squad with Jump Packs: four Veterans on a shared line, and a Sergeant on a line of its own.
const vanguard = [line('Vanguard Veterans with Jump Packs'), line('Vanguard Veteran Sergeant with Jump Pack')]
const vanguardBearing = bearingOf(
  [['Combat Shield']],
  [
    { name: 'Vanguard Veteran', count: 4 },
    { name: 'Vanguard Veteran Sergeant', count: 1 },
  ],
)

it('puts a save on the line of a model every one of which bears it, as a Sergeant’s Combat Shield', () => {
  const save = { model: 'Vanguard Veteran Sergeant', bearers: 1, value: '5+', source: 'Combat Shield' }
  const placed = withBearerSaves(vanguard, [save], vanguardBearing)
  expect(linesOf(placed.lines)).toEqual(['Vanguard Veterans with Jump Packs:2/25mm', 'Vanguard Veteran Sergeant with Jump Pack:2/5+/25mm'])
  expect(placed.unplaced).toEqual([])
  // Not on a Veteran's shield line, whose name the Sergeant's starts, where the Sergeant has a line of its own.
  const beside = withBearerSaves([line('Vanguard Veteran (Combat Shield)'), ...vanguard], [save], vanguardBearing)
  expect(linesOf(beside.lines)).toEqual([
    'Vanguard Veteran (Combat Shield):2/25mm',
    'Vanguard Veterans with Jump Packs:2/25mm',
    'Vanguard Veteran Sergeant with Jump Pack:2/5+/25mm',
  ])
  expect(beside.unplaced).toEqual([])
})

it('keeps a save one of several Veterans bears off the line they share, and lists it as on no line', () => {
  const save = { model: 'Vanguard Veteran', bearers: 1, value: '5+', source: 'Combat Shield' }
  const placed = withBearerSaves(vanguard, [save], vanguardBearing)
  expect(linesOf(placed.lines)).toEqual(['Vanguard Veterans with Jump Packs:2/25mm', 'Vanguard Veteran Sergeant with Jump Pack:2/25mm'])
  expect(placed.unplaced).toEqual([save])
})

it('reaches a catalogue bearer line named for the wargear granting the save, by the values of the bearer’s line', () => {
  const mistshield = { model: 'Voidscarred Felarch', bearers: 1, value: '4+', source: 'Mistshield' }
  const felarch = bearingOf(
    [['Mistshield']],
    [
      { name: 'Corsair Voidscarred', count: 4 },
      { name: 'Voidscarred Felarch', count: 1 },
    ],
  )
  expect(bearerLineReached(line('Corsair Voidscarred (Mistshield)', '4+'), [line('Corsair Voidscarred')], [mistshield], felarch)).toBe(true)
  // Named for other wargear, or beside several lines none of which is the bearer's.
  expect(bearerLineReached(line('Corsair Voidscarred (Faolchu)', '4+'), [line('Corsair Voidscarred')], [mistshield], felarch)).toBe(false)
  expect(
    bearerLineReached(
      line('Corsair Voidscarred (Mistshield)', '4+'),
      [line('Corsair Voidscarred'), line('Soul Weaver')],
      [mistshield],
      felarch,
    ),
  ).toBe(false)
})

it('reaches a catalogue bearer line only for the model it names', () => {
  const sergeantLine = line('Vanguard Veteran Sergeant (Combat Shield)', '5+')
  const sergeants = { model: 'Vanguard Veteran Sergeant', bearers: 1, value: '5+', source: 'Combat Shield' }
  const veterans = { ...sergeants, model: 'Vanguard Veteran' }
  expect(bearerLineReached(sergeantLine, vanguard, [sergeants], vanguardBearing)).toBe(true)
  expect(bearerLineReached(sergeantLine, vanguard, [veterans], vanguardBearing)).toBe(false)
  // A line naming none of the models is reached by the bearer's own VS line, and the Sergeant's stands for no Veteran.
  expect(bearerLineReached(line('Vanguard Veterans (Combat Shield)', '5+'), vanguard, [veterans], vanguardBearing)).toBe(false)
})

it('lists each characteristic, line and ability two sheets differ by', () => {
  const delta = sheetDelta(
    { lines: [line('Huron Blackheart'), line('Retinue')], abilities: ['Lord of Badab', 'Tyrant'] },
    {
      lines: [
        {
          name: 'Huron Blackheart',
          values: [
            { name: 'OC', value: '1' },
            { name: 'Base', value: '25mm' },
          ],
        },
      ],
      abilities: ['Lord of Badab'],
    },
  )
  expect(delta).toEqual(['Huron Blackheart OC: BSData 1, VS Data 2', 'only VS Data has line Retinue', 'only VS Data has ability Tyrant'])
})

it('compares an entry no book prints as its own once, by the first catalogue listing it', () => {
  // A Reaver Titan entry many catalogues take in as an ally, which the frozen map gives the Titan Legions unit.
  const listing = parityListing([
    { catalogueId: 'daemons', entryId: '3d92', unitId: 'chaos-titan-legions.chaos-reaver-titan', own: false, direct: false },
    { catalogueId: 'sororitas', entryId: '3d92', unitId: 'titan-legions.reaver-titan', own: false, direct: true },
    { catalogueId: 'traitoris', entryId: 'f1e5', unitId: 'chaos-titan-legions.chaos-reaver-titan', own: true, direct: true },
  ])
  expect(entriesOf(listing, 'titan-legions.reaver-titan')).toEqual([])
})

it('compares a unit by its own entry when its only direct entry is another catalogue’s ally, which is compared as another unit', () => {
  const listing = parityListing([
    { catalogueId: 'x', entryId: 'E2', unitId: 'W', own: false, direct: false },
    { catalogueId: 'y', entryId: 'E2', unitId: 'U', own: false, direct: true },
    { catalogueId: 'z', entryId: 'E1', unitId: 'U', own: true, direct: false },
  ])
  expect(entriesOf(listing, 'U')).toEqual(['E1'])
})

it('leaves out an ally row of an entry a book prints as its own', () => {
  const listing = parityListing([
    { catalogueId: 'a', entryId: 'E', unitId: 'A', own: true, direct: true },
    { catalogueId: 'b', entryId: 'E', unitId: 'B', own: false, direct: true },
  ])
  expect(entriesOf(listing, 'B')).toEqual([])
})

it('keeps a bearer’s line that carries no invulnerable save', () => {
  const plain = { ...veteran('5'), values: veteran('5').values.filter((value) => value.name !== 'InSv') }
  expect(bearerSaveLines([plain], [veteranLine], shield).size).toBe(0)
})

// The units a comparison compared, by VS Data unit ID, with their names.
const compared = new Map([
  ['a', 'A'],
  ['b', 'B'],
])

it('flags a unit a ruling names, by ID or name, that none of its settled differences came from', () => {
  const rulings = [{ units: new Set(['a', 'B', 'c']), why: 'w' }]
  expect(deadRulings(rulings, [{ unit: 'a', rulings: [0] }], compared)).toEqual(['w: B (b)', 'w: c'])
})

it('flags a ruling no difference matched', () => {
  expect(deadRulings([{ units: new Set(['x']), why: 'w' }], [], compared)).toEqual(['w'])
})

it('keeps a ruling a difference of each named unit matched, by ID or name', () => {
  const rulings = [{ units: new Set(['a', 'B']), why: 'w' }]
  const settled = [
    { unit: 'a', rulings: [0] },
    { unit: 'b', rulings: [0] },
  ]
  expect(deadRulings(rulings, settled, compared)).toEqual([])
})

// Several books print a Chaos Spawn: one book’s that stops differing stays ruled while another’s still differs.
it('flags each unit of a name several books print that the ruling no longer settles a difference of', () => {
  const spawn = new Map([
    ['csm.spawn', 'Spawn'],
    ['tsons.spawn', 'Spawn'],
    ['dg.spawn', 'Spawn'],
  ])
  const settled = [{ unit: 'tsons.spawn', rulings: [0] }]
  expect(deadRulings([{ units: new Set(['Spawn']), why: 'w' }], settled, spawn)).toEqual(['w: Spawn (csm.spawn)', 'w: Spawn (dg.spawn)'])
  // A ruling for any datasheet rules whichever differ.
  expect(deadRulings([{ units: 'any', why: 'w' }], settled, spawn)).toEqual([])
})

it('flags a ruling whose every difference another ruling also settles, naming it', () => {
  const rulings = [
    { units: 'any' as const, why: 'broad' },
    { units: new Set(['a']), why: 'narrow' },
  ]
  const settled = [
    { unit: 'a', rulings: [0, 1] },
    { unit: 'b', rulings: [0] },
  ]
  expect(deadRulings(rulings, settled, compared)).toEqual(['narrow, whose every difference is also settled by: broad'])
})

// Either may go, so both are reported until one does.
it('flags a unit of a ruling whose differences another ruling also settles, and that other ruling', () => {
  const rulings = [
    { units: new Set(['a', 'b']), why: 'w' },
    { units: new Set(['b']), why: 'other' },
  ]
  const settled = [
    { unit: 'a', rulings: [0] },
    { unit: 'b', rulings: [0, 1] },
  ]
  expect(deadRulings(rulings, settled, compared)).toEqual(['w: B (b)', 'other, whose every difference is also settled by: w'])
})

it('flags a simulator override never reached, or reached without fielding its VS build', () => {
  const faults = new Map([
    ['fielded', []],
    // A retired option: the roster falls back to the catalogue's build and VS Data's checker refuses it.
    ['retired', ['the roster builds it from BSData', 'unknown option x']],
  ])
  expect(deadOverrides(['fielded', 'retired', 'unreached'], faults)).toEqual([
    "simulated as another build: retired, which VS Data doesn't field: the roster builds it from BSData; unknown option x",
    'simulated as another build: unreached',
  ])
})

it('settles a keywords difference only where VS Data adds exactly the ruled keyword', () => {
  expect(onlyKeywordsAdded('BSData monster,vehicle, VS Data frame,monster,vehicle', ['frame'])).toBe(true)
  // VS Data also drops one, or adds another.
  expect(onlyKeywordsAdded('BSData monster,vehicle, VS Data frame,vehicle', ['frame'])).toBe(false)
  expect(onlyKeywordsAdded('BSData vehicle, VS Data fly,frame,vehicle', ['frame'])).toBe(false)
  // FRAME on both sides, with another difference.
  expect(onlyKeywordsAdded('BSData frame,vehicle, VS Data frame,fly,vehicle', ['frame'])).toBe(false)
  expect(onlyKeywordsAdded('BSData keywords change with X', ['frame'])).toBe(false)
})

// Whether a VS Data choice's build has the catalogue option's keywords.
const grants = (choice: string) => choice.startsWith('grants')

it('holds an option to the choice the options map files it under, not another of its name', () => {
  expect(optionGrantsAgree(['lacks'], ['grants'], grants)).toBe(false)
})

it('holds an option the options map files under several choices to each of them', () => {
  expect(optionGrantsAgree(['lacks', 'grants'], [], grants)).toBe(false)
})

it('reads an option the options map does not place by the choice of its name', () => {
  expect(optionGrantsAgree([], ['grants'], grants)).toBe(true)
})

it('finds no grant for an option no VS Data choice stands for', () => {
  expect(optionGrantsAgree([], [], grants)).toBe(false)
})

// A build as how many pieces each of its choices holds, with what each choice has room for and what the checker accepts.
const fieldings = (room: Record<string, number>, accepts: (build: Record<string, number>) => boolean) => ({
  held: (build: Record<string, number>) => Object.values(build).reduce((total, n) => total + n, 0),
  steps: (build: Record<string, number>) =>
    Object.keys(room).flatMap((choice) => {
      const next = { ...build, [choice]: (build[choice] ?? 0) + 1 }
      return next[choice]! <= room[choice]! && accepts(next) ? [next] : []
    }),
})

it('holds a cap the checker puts across choices whose own rooms allow more', () => {
  // A Ynnari Reaver squad's Reavers and Champion: room for five and one, two in all.
  const { held, steps } = fieldings({ reavers: 5, champion: 1 }, (build) => (build.reavers ?? 0) + (build.champion ?? 0) <= 2)
  expect(legalMost([{}], held, steps)).toBe(2)
})

it('counts a piece every compatible carrier bears, not the most one choice gives', () => {
  // Two Battle Sisters' special weapon choices, each with room for one meltagun.
  const { held, steps } = fieldings({ heavyOrSpecial: 1, special: 1 }, () => true)
  expect(legalMost([{}], held, steps)).toBe(2)
})

it('reaches a piece only a start that takes another option first opens', () => {
  // A thunder hammer the checker accepts only beside a relic shield.
  const { steps } = fieldings({ hammer: 1 }, (build) => build.shield === 1)
  expect(legalMost([{}, { shield: 1 }], (build) => build.hammer ?? 0, steps)).toBe(1)
})

it('takes the step that holds the most where taking a smaller one first would leave no room', () => {
  // A Kratos's swap of 2 heavy bolters for 2 lascannons and of 4 for 4 lascannons, one of either.
  const steps = (build: Record<string, number>): Record<string, number>[] => (Object.keys(build).length ? [] : [{ two: 2 }, { four: 4 }])
  expect(legalMost([{}], (build) => (build.two ?? 0) + (build.four ?? 0), steps)).toBe(4)
})

it('follows each step that ties, as the first can block what the others allow together', () => {
  // A sergeant's special weapon the checker refuses beside either trooper's, whose two together hold more.
  const { held, steps } = fieldings({ sergeant: 1, first: 1, second: 1 }, (build) => !build.sergeant || (!build.first && !build.second))
  expect(legalMost([{}], held, steps)).toBe(2)
})

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const vsFixture = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { host: record('Host', {}) },
    unit: {
      'host.commander': record('Commander', { faction: 'host', keywords: [], sizes: [1] }),
      'host.guard': record('Guard', { faction: 'host', keywords: [], sizes: [3] }),
      'host.rider': record('Rider', { faction: 'host', keywords: [], sizes: [1] }),
      'host.squad': record('Squad', { faction: 'host', keywords: [], sizes: [5] }),
      'host.chariot': record('Chariot', {
        faction: 'host',
        keywords: [],
        sizes: [1],
        optionGroups: [{ options: [{ option: 'host.chariot.blades' }], min: 2, max: 2 }],
      }),
    },
    model: {
      'host.commander.commander': record('Commander', { unit: 'host.commander', min: 1, max: 1, wargear: { 'host.pistol': 1 } }),
      'host.guard.guard': record('Guard', { unit: 'host.guard', min: 3, max: 3, wargear: { 'host.spear': 1 } }),
      'host.rider.rider': record('Rider', { unit: 'host.rider', min: 1, max: 1, wargear: {} }),
      'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 5, max: 5, wargear: { 'host.spear': 1 } }),
      'host.chariot.chariot': record('Chariot', { unit: 'host.chariot', min: 1, max: 1, wargear: {} }),
    },
    'roster-option': {
      'host.commander.mount': record('Mount', {
        unit: 'host.commander',
        carrier: 'host.commander.commander',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.steed'],
      }),
      'host.commander.lance': record('Lance', {
        unit: 'host.commander',
        carrier: 'host.commander.commander',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.lance'],
        requires: { option: 'host.commander.mount', choices: ['host.steed'] },
      }),
      'host.guard.axes': record('Axes', {
        unit: 'host.guard',
        carrier: 'host.guard.guard',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        replaces: { 'host.spear': 1 },
        choices: ['host.axe'],
      }),
      'host.rider.mount': record('Mount', {
        unit: 'host.rider',
        carrier: 'host.rider.rider',
        per: 'carrier',
        choose: { min: 1, max: 1 },
        choices: ['host.boots', 'host.steed'],
      }),
      'host.rider.lance': record('Lance', {
        unit: 'host.rider',
        carrier: 'host.rider.rider',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.lance'],
        requires: { option: 'host.rider.mount', choices: ['host.steed'] },
      }),
      'host.squad.blades': record('Blades', {
        unit: 'host.squad',
        carrier: 'host.squad.trooper',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        replaces: { 'host.spear': 1 },
        choices: ['host.blade'],
      }),
      // Uniform, so one horn alone is refused, and capped at 2, so all 5 are too.
      'host.squad.horns': record('Horns', {
        unit: 'host.squad',
        carrier: 'host.squad.trooper',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        choices: ['host.horn'],
        caps: [{ choices: ['host.horn'], max: 2 }],
      }),
      'host.chariot.blades': record('Blades', {
        unit: 'host.chariot',
        carrier: 'host.chariot.chariot',
        per: 'carrier',
        choose: { min: 0, max: 2 },
        choices: ['host.blade', 'host.horn'],
      }),
    },
    wargear: {
      'host.pistol': record('Pistol', {}),
      'host.steed': record('Steed', {}),
      'host.lance': record('Lance', {}),
      'host.spear': record('Spear', {}),
      'host.axe': record('Axe', {}),
      'host.boots': record('Boots', {}),
      'host.blade': record('Blade', {}),
      'host.horn': record('Horn', {}),
    },
  },
})
// How many of one choice a VS Data build takes, and its legal steps toward more.
const vsTaking = (option: string, choice: string) => ({
  held: (picked: VsRosterUnit) => picked.options?.[option]?.[choice] ?? 0,
  steps: (picked: VsRosterUnit) => vsLegalSteps(vsFixture, picked, (id) => id === choice),
})

it('takes a closed VS Data option with the choice that opens it', () => {
  // A Front-line Commander's frag lance, which only its Noble Steed opens.
  const { held, steps } = vsTaking('host.commander.lance', 'host.lance')
  expect(legalMost([vsFirstFielding(vsFixture, 'host.commander')], held, steps)).toBe(1)
})

it('trades a full VS Data option to the choice that opens a closed one', () => {
  // A rider that must take one mount, fielded on foot, trades its boots for the steed its lance needs.
  const first = { ...vsFirstFielding(vsFixture, 'host.rider'), options: { 'host.rider.mount': { 'host.boots': 1 } } }
  expect(vsUnitProblems(vsFixture, first)).toHaveLength(0)
  const { held, steps } = vsTaking('host.rider.lance', 'host.lance')
  expect(legalMost([first], held, steps)).toBe(1)
})

it('takes a uniform VS Data option on all its carriers at once', () => {
  // 3 Allarus Custodians' castellan axes, which the checker refuses on 1 of them.
  const { held, steps } = vsTaking('host.guard.axes', 'host.axe')
  expect(legalMost([vsFirstFielding(vsFixture, 'host.guard')], held, steps)).toBe(3)
})

it('fills the choices a VS Data unit must take before reading what it reaches', () => {
  // A Daemonic Charioteer's first fielding takes none of the 2 melee weapons its options must take together.
  const first = vsFirstFielding(vsFixture, 'host.chariot')
  expect(vsUnitProblems(vsFixture, first)).not.toHaveLength(0)
  const legal = vsLegalFieldings(vsFixture, [first])
  expect(legal.length).toBeGreaterThan(0)
  for (const picked of legal) expect(vsUnitProblems(vsFixture, picked)).toHaveLength(0)
})

it('shows a uniform VS Data choice on all its carriers, which the checker refuses on one alone', () => {
  // 5 Lychguard take dispersion shields together or not at all.
  const first = vsFirstFielding(vsFixture, 'host.guard')
  const axes = vsUnitOptions(vsFixture, first).find((option) => option.id === 'host.guard.axes')!
  const witness = vsChoiceWitness(vsFixture, first, axes, 'host.axe')
  expect(witness.options?.['host.guard.axes']).toEqual({ 'host.axe': 3 })
  expect(vsUnitProblems(vsFixture, witness)).toHaveLength(0)
})

// A choice of the 5-Trooper squad's, as the witness for it takes it.
const squadWitness = (optionId: string, choice: string) => {
  const first = vsFirstFielding(vsFixture, 'host.squad')
  const option = vsUnitOptions(vsFixture, first).find((candidate) => candidate.id === optionId)!
  return vsChoiceWitness(vsFixture, first, option, choice).options?.[optionId]
}

it('shows a VS Data choice that splits across 5 carriers taken once', () => {
  expect(squadWitness('host.squad.blades', 'host.blade')).toEqual({ 'host.blade': 1 })
})

it('keeps the build taking a uniform choice once where the checker refuses it on all its carriers too', () => {
  expect(squadWitness('host.squad.horns', 'host.horn')).toEqual({ 'host.horn': 1 })
})

// A Unit line by its profile ID: Move, Wounds, Save and any invulnerable save.
const profileLine = (id: string, name: string, wounds: string, move = '10"', save = '3+', invulnerable?: string) => ({
  id,
  name,
  values: [
    { name: 'M', value: move },
    { name: 'Sv', value: save },
    { name: 'W', value: wounds },
    ...(invulnerable ? [{ name: 'InSv', value: invulnerable }] : []),
  ],
})
const drone = 'vs:tau.crisis.shield-drone'
const droneHeld = new Map([[drone, { name: 'Shield Drone', changes: [{ kind: 'wounds', add: 1 }] }]])
// 1 of 2 Shas'ui taking a Shield Drone: VS Data prints both groups, the catalogue only the bearer's 5 Wounds.
const crisisVs = [
  profileLine('ui', 'Crisis Shas’ui', '4'),
  profileLine(`ui|${drone}`, 'Crisis Shas’ui (Shield Drone)', '5'),
  profileLine('vre', 'Crisis Shas’vre', '4'),
]
const crisisCatalogue = [profileLine('ui', 'Crisis Shas’ui (Shield Drone)', '5'), profileLine('vre', 'Crisis Shas’vre', '4')]

it('agrees where a held bearer effect splits a catalogue line its bearers’ sibling line prints', () => {
  expect(profileFamiliesAgree(crisisVs, crisisCatalogue, droneHeld)).toBe(true)
})

it('flags a split no held bearer effect accounts for', () => {
  expect(profileFamiliesAgree(crisisVs, crisisCatalogue, new Map())).toBe(false)
})

it('flags a catalogue line no line of its family prints every characteristic of', () => {
  const catalogue = [profileLine('ui', 'Crisis Shas’ui (Shield Drone)', '6'), profileLine('vre', 'Crisis Shas’vre', '4')]
  expect(profileFamiliesAgree(crisisVs, catalogue, droneHeld)).toBe(false)
})

it('keeps a family the effect does not split line for line', () => {
  // An unchanged Shas'vre, or an intrinsic 4+ invulnerable save, must still match.
  const catalogue = [profileLine('ui', 'Crisis Shas’ui (Shield Drone)', '5'), profileLine('vre', 'Crisis Shas’vre', '4', '10"', '3+', '4+')]
  expect(profileFamiliesAgree(crisisVs, catalogue, droneHeld)).toBe(false)
})

it('reads a qualifier only the bearers’ line prints as the held effect', () => {
  // 1 Tomb Blade's Shieldvanes: the catalogue's one line prints the bearer's 8" and 3+ under the model's own name.
  const shieldvanes = 'vs:necrons.tomb-blades.shieldvanes'
  const vs = [
    profileLine('blade', 'Tomb Blade', '2', '12"', '4+'),
    profileLine(`blade|${shieldvanes}`, 'Tomb Blade (Shieldvanes)', '2', '8"', '3+'),
  ]
  const catalogue = [profileLine('blade', 'Tomb Blade', '2', '8"', '3+')]
  const held = {
    name: 'Shieldvanes',
    changes: [
      { kind: 'save', set: 3 },
      { kind: 'movement', set: 8 },
    ],
  }
  expect(profileFamiliesAgree(vs, catalogue, new Map([[shieldvanes, held]]))).toBe(true)
})

it('flags a qualifier naming equipment other than the held effect', () => {
  const catalogue = [profileLine('ui', 'Crisis Shas’ui (Gun Drone)', '5'), profileLine('vre', 'Crisis Shas’vre', '4')]
  expect(profileFamiliesAgree(crisisVs, catalogue, droneHeld)).toBe(false)
})

it('flags a bearers’ line that prints more than its held effect gives, where the original matches the catalogue', () => {
  // 1 of 2 Shas'ui taking a Shield Drone: the catalogue's unchanged 4 Wounds line, and a bearers' 6 Wounds for a +1.
  const vs = [profileLine('ui', 'Crisis Shas’ui', '4'), profileLine(`ui|${drone}`, 'Crisis Shas’ui (Shield Drone)', '6')]
  expect(profileFamiliesAgree(vs, [profileLine('ui', 'Crisis Shas’ui', '4')], droneHeld)).toBe(false)
})

it('flags a bearers’ line that drops its model’s intrinsic invulnerable save', () => {
  // A Sunforge Shas'ui's own 4+, which a Shield Drone never takes away.
  const original = profileLine('ui', 'Crisis Shas’ui', '4', '10"', '3+', '4+')
  const vs = [original, profileLine(`ui|${drone}`, 'Crisis Shas’ui (Shield Drone)', '5')]
  expect(profileFamiliesAgree(vs, [original], droneHeld)).toBe(false)
})

it('lets a bearers’ line drop a save another piece’s modifier gives the others', () => {
  // Bullgryn keeping their Slabshield beside a Bone 'ead's Brute Shield: its 4+ is not theirs.
  const slabshield = 'vs:astra-militarum.bullgryn-squad.slabshield'
  const shielded = {
    ...profileLine('bullgryn', 'Bullgryn (Brute shield)', '3'),
    values: [...profileLine('bullgryn', '', '3').values, { name: 'InSv', value: '4+', modifiers: ['Brute Shield'] }],
  }
  const vs = [shielded, profileLine(`bullgryn|${slabshield}`, 'Bullgryn (Slabshield)', '4')]
  const held = new Map([[slabshield, { name: 'Slabshield', changes: [{ kind: 'wounds', set: 4 }] }]])
  expect(profileFamiliesAgree(vs, [shielded], held)).toBe(true)
})

it('flags a bearers’ line that drops an intrinsic invulnerable save a piece improved on the original', () => {
  // The others' 4+ improved to 3+ by a piece the bearers gave up is still a 4+ of their own.
  const improved = {
    ...profileLine('ui', 'Crisis Shas’ui', '4'),
    values: [...profileLine('ui', '', '4').values, { name: 'InSv', value: '3+', baseValue: '4+', modifiers: ['Iridium Armour'] }],
  }
  const vs = [improved, profileLine(`ui|${drone}`, 'Crisis Shas’ui (Shield Drone)', '5')]
  expect(profileFamiliesAgree(vs, [improved], droneHeld)).toBe(false)
  const kept = profileLine(`ui|${drone}`, 'Crisis Shas’ui (Shield Drone)', '5', '10"', '3+', '4+')
  expect(profileFamiliesAgree([improved, kept], [improved], droneHeld)).toBe(true)
})

it('flags a bearers’ line that loses a change the whole unit takes', () => {
  // A unit-wide 12" Move is the bearers' too: only an invulnerable save falls back to the value beneath it.
  const moved = {
    ...profileLine('ui', 'Crisis Shas’ui', '4'),
    values: profileLine('ui', '', '4').values.map((value) =>
      value.name === 'M' ? { name: 'M', value: '12"', baseValue: '10"', modifiers: ['Unit-wide'] } : value,
    ),
  }
  const slower = profileLine(`ui|${drone}`, 'Crisis Shas’ui (Shield Drone)', '5')
  expect(profileFamiliesAgree([moved, slower], [moved], droneHeld)).toBe(false)
  const kept = profileLine(`ui|${drone}`, 'Crisis Shas’ui (Shield Drone)', '5', '12"')
  expect(profileFamiliesAgree([moved, kept], [moved], droneHeld)).toBe(true)
})

// Wolf Guard Headtakers: 3 to 6 Headtakers the size counts, and 0 to 6 Hunting Wolves beside them.
const headtakers = { min: 3, max: 6, adjust: ['squad', 'headtaker'] }
const wolves = { min: 0, max: 6, adjust: ['pack', 'wolf'] }

it('reads the optional bounded model groups off the size path', () => {
  const unbounded = { min: 0, max: Number.MAX_SAFE_INTEGER, adjust: ['horde', 'body'] }
  expect(optionalModelGroups([headtakers, wolves, unbounded], headtakers.adjust, Number.MAX_SAFE_INTEGER)).toEqual([wolves])
  // A group the size grows, as a Broadside's optional Shas'ui, is the size itself.
  expect(optionalModelGroups([wolves], wolves.adjust, Number.MAX_SAFE_INTEGER)).toEqual([])
})

it('adds the totals an optional model group fields to the sizes the catalogue builds', () => {
  // The catalogue fields 3 or 6 Headtakers, with as many Hunting Wolves or none.
  const fields = (body: number, group: typeof wolves, count: number) => count <= group.max && body % 3 === 0 && count === body
  expect(sizesWithOptionalModels([3, 6], [3, 4, 5, 6], [wolves], fields)).toEqual([3, 6, 12])
})

// A Battle Sisters Squad as each source prints it: a line per model or per squad, its Leadership label, its base and its
// Damaged, Transport, invulnerable save and army rule each in its own form.
const sisters = (label: string, base: string, save?: string) => [
  {
    name: 'Battle Sister',
    unit: true,
    values: [
      { name: 'T', value: '3' },
      { name: label, value: '7+' },
      { name: 'Base', value: base },
      ...(save ? [{ name: 'InSv', value: save }] : []),
    ],
  },
]

it('settles the differences of form the ruled classes name, and keeps what a player would read differently', () => {
  const catalogue = {
    lines: [
      ...sisters('LD', '120x92mm'),
      { ...sisters('LD', '120x92mm')[0]!, name: 'Sister Superior' },
      { name: 'Rhino', unit: false, values: [{ name: 'Capacity', value: '10' }] },
    ],
    abilities: [
      { name: 'Acts of Faith', kind: 'faction' },
      { name: 'Damaged 4' },
      { name: 'Invulnerable Save (5+)' },
      { name: "Purge the Heretic's Flame" },
    ],
  }
  const vs = {
    lines: sisters('Ld', '120x92mm Oval Base', '5+').map((each) => ({ ...each, name: 'Battle Sisters' })),
    abilities: [{ name: 'Damaged: 1-4 Wounds Remaining' }, { name: 'Transport' }, { name: 'Purge the Heretic’s Flame (Aura)' }],
  }
  const { left, classes } = classDelta(vs, catalogue)
  expect([left, [...classes].toSorted()]).toEqual([
    [],
    ['army rule', 'base', 'damaged', 'invulnerable save', 'label', 'model line', 'spelling', 'transport'],
  ])
})

it('keeps a Leadership, a core ability and a save that differ, but not a Leader profile VS Data shows among its leaders', () => {
  // BSData's second Leader, the profile listing whom it leads, is no ability VS Data lacks.
  const read = classDelta(
    {
      lines: sisters('Ld', '120x92mm').map((each) => ({
        ...each,
        values: each.values.map((value) => (value.name === 'Ld' ? { ...value, value: '6+' } : value)),
      })),
      abilities: [{ name: 'Leader', kind: 'core' }],
    },
    {
      lines: sisters('LD', '120x92mm', '4+'),
      abilities: [
        { name: 'Leader', kind: 'datasheet' },
        { name: 'Lone Operative', kind: 'core' },
        { name: 'Leader', kind: 'core' },
      ],
    },
  )
  expect(read.left).toEqual([
    'invulnerable save: BSData 4+, VS Data none',
    'Battle Sister LD: BSData 7+, VS Data 6+',
    'only BSData has ability Lone Operative',
  ])
})

it('reads a psychic power BSData prints as a profile as VS Data’s ability, and a model line one sheet lacks as its form', () => {
  const power = { name: 'Wreathed in Shadows (Aura, Psychic)', unit: false, values: [{ name: 'Range', value: '6"' }] }
  const herald = { ...sisters('LD', '120x92mm')[0]!, name: 'Daemonic Herald' }
  expect(
    classDelta(
      { lines: sisters('LD', '120x92mm'), abilities: [{ name: power.name }] },
      { lines: [...sisters('LD', '120x92mm'), herald, power], abilities: [] },
    ),
  ).toEqual({ left: [], classes: new Set(['ability line', 'model line']) })
  // A Unit line only one sheet prints stands, whatever it prints (ruling 1); a profile that is no Unit's and names no
  // ability of VS Data's is still a difference.
  const tough = { ...herald, values: herald.values.map((value) => (value.name === 'T' ? { ...value, value: '4' } : value)) }
  const orders = { name: 'Orders', unit: false, values: [{ name: 'Description', value: 'Issue one Order.' }] }
  expect(
    classDelta(
      { lines: sisters('LD', '120x92mm'), abilities: [] },
      { lines: [...sisters('LD', '120x92mm'), tough, orders], abilities: [] },
    ),
  ).toEqual({ left: ['only BSData has line Orders'], classes: new Set(['model line']) })
  // And the same where only VS Data's sheet prints them.
  expect(
    classDelta(
      { lines: [...sisters('LD', '120x92mm'), tough, orders], abilities: [] },
      { lines: sisters('LD', '120x92mm'), abilities: [] },
    ),
  ).toEqual({ left: ['only VS Data has line Orders'], classes: new Set(['model line']) })
})

it('settles the abilities VS Data holds in its own form, and keeps one the two sheets print with other values', () => {
  const vs = {
    lines: sisters('LD', '120x92mm'),
    abilities: [
      { name: 'Support', kind: 'core' },
      { name: 'Shield of Faith' },
      { name: 'Damaged: 1-7 Wounds Remaining' },
      { name: 'Scouts 6"', kind: 'core' },
    ],
    granted: ['Feel No Pain 5+'],
    offered: ['Storm Shield'],
  }
  const catalogue = {
    lines: sisters('LD', '120x92mm'),
    abilities: [
      { name: 'Leader', kind: 'core' },
      { name: 'Feel No Pain 5+*', kind: 'core' },
      { name: 'Storm Shield', kind: 'wargear' },
      { name: 'Cabal of Sorcerers', kind: 'faction' },
      { name: 'Damaged: 1-6 wounds remaining' },
      { name: 'Scouts 9"', kind: 'core' },
      { name: 'Lone Operative', kind: 'core' },
    ],
  }
  const { left, classes } = classDelta(vs, catalogue)
  expect([left, [...classes].toSorted()]).toEqual([
    [
      'ability: BSData Damaged: 1-6 wounds remaining, VS Data Damaged: 1-7 Wounds Remaining',
      'ability: BSData Scouts 9", VS Data Scouts 6"',
      'only BSData has ability Lone Operative',
    ],
    ['VS-only ability', 'army rule', 'granted', 'option wargear', 'support'],
  ])
})

it('compares the one model line each sheet names differently value by value', () => {
  const renamed = (toughness: string) =>
    sisters('LD', '120x92mm').map((each) => ({
      ...each,
      name: 'Celestian',
      values: each.values.map((value) => (value.name === 'T' ? { ...value, value: toughness } : value)),
    }))
  expect(classDelta({ lines: renamed('3'), abilities: [] }, { lines: sisters('LD', '120x92mm'), abilities: [] })).toEqual({
    left: [],
    classes: new Set(['model line']),
  })
  expect(classDelta({ lines: renamed('4'), abilities: [] }, { lines: sisters('LD', '120x92mm'), abilities: [] }).left).toEqual([
    'Celestian T: BSData 3, VS Data 4',
  ])
})

it('flags an invulnerable save on another model’s line, and one BSData marks as against only some attacks', () => {
  const superior = (save?: string) => ({ ...sisters('LD', '120x92mm', save)[0]!, name: 'Sister Superior' })
  expect(
    classDelta(
      { lines: [...sisters('LD', '120x92mm', '4+'), superior()], abilities: [] },
      { lines: [...sisters('LD', '120x92mm'), superior('4+')], abilities: [] },
    ).left,
  ).toEqual(['Battle Sister InSv: BSData none, VS Data 4+', 'Sister Superior InSv: BSData 4+, VS Data none'])
  expect(
    classDelta({ lines: sisters('LD', '120x92mm', '5+'), abilities: [] }, { lines: sisters('LD', '120x92mm', '5+*'), abilities: [] }).left,
  ).toEqual(['invulnerable save: BSData 5+*, VS Data 5+', 'Battle Sister InSv: BSData 5+*, VS Data 5+'])
})

it('settles a save VS Data types against some attacks where BSData prints the same roll marked', () => {
  // VS Data shows such a save by its scope, never as InSv; BSData prints it there marked ("5+*").
  const knight = (save: string) => ({ lines: sisters('LD', '120x92mm', save), abilities: [] })
  expect(classDelta({ ...knight(''), typedSaves: [{ roll: 5, against: 'ranged' }] }, knight('5+*'))).toEqual({
    left: [],
    classes: new Set(['invulnerable save']),
  })
  expect(classDelta({ ...knight(''), typedSaves: [{ roll: 4, against: 'ranged' }] }, knight('5+*')).left).toEqual([
    'invulnerable save: BSData 5+*, VS Data none',
  ])
})

it('keeps a transport capacity VS Data types other than the one BSData’s Transport profile prints', () => {
  const printed = 'This model has a transport capacity of 12 Adeptus Astartes Infantry models.'
  const rhino = { lines: [{ name: 'Rhino', unit: false, values: [{ name: 'Capacity', value: printed }] }], abilities: [] }
  const vs = (transportCapacity: number) => ({ lines: [], abilities: [{ name: 'Transport' }], transportCapacity })
  expect([classDelta(vs(10), rhino).left, [...classDelta(vs(12), rhino).classes]]).toEqual([
    ['transport capacity: BSData 12, VS Data 10'],
    ['transport'],
  ])
})

it('files a reason with no items of its own as an item too, so ruling every other item leaves it unsettled', () => {
  const [reasons, items] = [['Bolt Rifle'], ['Bolt Rifle: Assault']]
  changeAlone(reasons, items, 'Flamer at 2, which loses Ignores Cover')
  expect([reasons, items]).toEqual([
    ['Bolt Rifle', 'Flamer at 2, which loses Ignores Cover'],
    ['Bolt Rifle: Assault', 'Flamer at 2, which loses Ignores Cover'],
  ])
})
