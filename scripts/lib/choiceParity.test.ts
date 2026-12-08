import { expect, it } from 'vitest'
import { abilitiesAgree, bearerSaveLines, deadRulings, optionGrantsAgree, parityListing, withBearerSaves } from './choiceParity'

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

// An Imperial Navy Breachers squad's sheet, whose Endurant Shield save VS Data lists for the bearer alone.
const armsman = (name: string) => ({
  name,
  values: [
    { name: 'OC', value: '2' },
    { name: 'Base', value: '25mm' },
  ],
})
const endurantShield = { model: 'Navis Armsman', bearers: 1, value: '4+', source: 'Endurant Shield' }
const linesOf = (lines: ReturnType<typeof withBearerSaves>) =>
  lines.map((line) => `${line.name}:${line.values.map((value) => value.value).join('/')}`)

it('puts a save only its bearers gain on the line of the bearer of the selected wargear, not on the model’s own line', () => {
  const lines = withBearerSaves(
    [armsman('Navis Armsman w/ heavy shotgun'), armsman('Navis Armsman')],
    [endurantShield],
    ['Navis Heavy Shotgun'],
  )
  expect(linesOf(lines)).toEqual(['Navis Armsman w/ heavy shotgun:2/4+/25mm', 'Navis Armsman:2/25mm'])
})

it('puts a save on a line named for its source, for a model whose name the line starts', () => {
  const lines = withBearerSaves(
    [armsman('Deathwatch Veteran (Storm Shield)')],
    [{ model: 'Deathwatch Veteran with Heavy Thunder Hammer and Bolt Pistol', bearers: 1, value: '4+', source: 'Storm Shield' }],
    [],
  )
  expect(linesOf(lines)).toEqual(['Deathwatch Veteran (Storm Shield):2/4+/25mm'])
})

it('leaves a save off a line named for wargear the build did not select, and off lines it could be on twice', () => {
  expect(linesOf(withBearerSaves([armsman('Navis Armsman w/ heavy shotgun')], [endurantShield], ['Navis Shotgun']))).toEqual([
    'Navis Armsman w/ heavy shotgun:2/25mm',
  ])
  const twice = [armsman('Navis Armsman w/ heavy shotgun'), armsman('Navis Armsman (Endurant Shield)')]
  expect(linesOf(withBearerSaves(twice, [endurantShield], ['Navis Heavy Shotgun']))).toEqual([
    'Navis Armsman w/ heavy shotgun:2/25mm',
    'Navis Armsman (Endurant Shield):2/25mm',
  ])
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

it('flags a unit a ruling names by ID that none of its matched differences came from', () => {
  const rulings = [{ units: new Set(['a', 'b']), why: 'w' }]
  expect(deadRulings(rulings, new Map([[0, new Set(['a'])]]))).toEqual(['w: b'])
})

it('flags a ruling no difference matched', () => {
  expect(deadRulings([{ units: /^x$/, why: 'w' }], new Map())).toEqual(['w'])
})

it('keeps a ruling a difference of each named unit matched', () => {
  const rulings = [{ units: new Set(['a', 'b']), why: 'w' }]
  expect(deadRulings(rulings, new Map([[0, new Set(['a', 'b'])]]))).toEqual([])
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
