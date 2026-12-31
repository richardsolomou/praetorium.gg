import { describe, expect, it } from 'vitest'
import { modelKindLines, modelLineDrafts } from './modelLines'
import { commandSchema } from './commands'
import { wargearKey } from './wargearNames'
import { lineSurvivors } from './combatSurvivors'

const lines = (drafts: ReturnType<typeof modelLineDrafts>) => drafts.map((draft) => `${draft.name}×${draft.models}`)

const tombCrawlers = [
  {
    name: 'Tomb Crawler w/ twin gauss reaper',
    models: 1,
    weapons: [
      { name: 'Twin gauss reaper', count: 1 },
      { name: 'Claws', count: 1 },
    ],
  },
  {
    name: 'Tomb Crawler w/ twin gauss reaper',
    models: 1,
    weapons: [
      { name: 'Claws', count: 1 },
      { name: 'Transdimensional isolator', count: 1 },
    ],
  },
]
const shockTroopers = [
  { name: 'Shock Trooper', models: 7, weapons: [{ name: 'Lasgun', count: 7 }] },
  { name: 'Shock Trooper w/ Vox Caster', models: 1, weapons: [{ name: 'Lasgun', count: 1 }] },
]
const ophydians = [{ name: 'Ophydian Destroyer', models: 3, weapons: [{ name: 'Ophydian hyperphase weapons', count: 3 }] }]
const ophydianWargear = [
  { name: 'Ophydian hyperphase weapons', count: 3 },
  { name: 'Plasmacyte', count: 1 },
]

describe('model lines', () => {
  it('shorten a name a battle could not store, and the battle’s losses still find their models', () => {
    const veteran = (held: string) => ({ name: `Deathwatch Veteran with ${held}`, models: 5, weapons: [{ name: held, count: 5 }] })
    const carriers = [
      veteran('Deathwatch Marksman Bolt Carbine, Special-issue Bolt Pistol and Knives and Fists'),
      veteran('Stalker Bolt Rifle, Bolt Pistol and Knives and Fists'),
    ]
    const fielded = modelLineDrafts(carriers, [])
    const units = [
      {
        key: '0',
        name: 'Aquila Kill Team',
        points: 180,
        models: 10,
        modelLines: fielded.map(({ name, models, wargear }) => ({ name, models, wargear })),
      },
    ]
    const built = { catalogueId: 'marines', revision: 'revision', limit: 2_000, detachment: null, disposition: null, units }
    const attached = commandSchema.safeParse({ kind: 'attach-roster', roster: { name: 'Army', text: 'Army', built } })
    expect([attached.success, fielded.map(({ name }) => name)]).toEqual([
      true,
      [
        'Deathwatch Veteran with Deathwatch Marksman Bolt Carbine, Special-issue Bolt Pi…',
        'Deathwatch Veteran with Stalker Bolt Rifle, Bolt Pistol and Knives and Fists',
      ],
    ])
    const standing = lineSurvivors(
      carriers,
      [],
      [
        { ...fielded[0]!, alive: 2 },
        { ...fielded[1]!, alive: 5 },
      ],
    )
    expect(standing?.map(({ models }) => models)).toEqual([2, 5])
  })

  it('are one line for models nobody can tell apart', () => {
    const carriers = [
      { name: 'Kroot Farstalker', models: 8, weapons: [{ name: 'Farstalker firearm', count: 8 }] },
      { name: 'Kroot Farstalker', models: 1, weapons: [{ name: 'Farstalker firearm', count: 1 }] },
      { name: 'Kroot Kill-broker', models: 1, weapons: [{ name: 'Ritual blade', count: 1 }] },
    ]
    expect(lines(modelLineDrafts(carriers, []))).toEqual(['Kroot Farstalker×9', 'Kroot Kill-broker×1'])
  })

  it('split off the bearer of a single upgrade the weapons leave out', () => {
    const carriers = [{ name: 'Possessed', models: 5, weapons: [{ name: 'Hideous mutations', count: 5 }] }]
    const wargear = [
      { name: 'Hideous mutations', count: 5 },
      { name: 'Chaos icon', count: 1 },
    ]
    expect(lines(modelLineDrafts(carriers, wargear))).toEqual(['Chaos icon×1', 'Possessed×4'])
  })

  it('leave two upgrades unsplit, since one model might carry both', () => {
    const carriers = [{ name: 'Pink Horror', models: 10, weapons: [{ name: 'Pink claws', count: 10 }] }]
    const wargear = [
      { name: 'Daemonic Icon', count: 1 },
      { name: 'Instrument of Chaos', count: 1 },
    ]
    expect(lines(modelLineDrafts(carriers, wargear))).toEqual(['Pink Horror×10'])
  })

  it('name lines the data names alike by the wargear only they carry', () => {
    expect(lines(modelLineDrafts(tombCrawlers, []))).toEqual(['Twin gauss reaper×1', 'Transdimensional isolator×1'])
  })

  it('name a specialist by the piece the data marks it with', () => {
    const carriers = [...shockTroopers, { name: 'Shock Trooper Sergeant', models: 1, weapons: [{ name: 'Laspistol', count: 1 }] }]
    const wargear = [
      { name: 'Lasgun', count: 8 },
      { name: 'Vox-caster', count: 1 },
      { name: 'Laspistol', count: 1 },
    ]
    expect(lines(modelLineDrafts(carriers, wargear))).toEqual(['Shock Trooper×7', 'Vox-caster×1', 'Shock Trooper Sergeant×1'])
  })

  it('list the piece a specialist is named by among its wargear', () => {
    const vox = modelLineDrafts(shockTroopers, [{ name: 'Vox-caster', count: 1 }])[1]
    expect(vox?.wargear.map((piece) => piece.name)).toEqual(['Lasgun', 'Vox-caster'])
  })

  it('name a specialist by the full name of the piece its mark shortens', () => {
    const carriers = [
      { name: 'Skitarii Ranger', models: 8, weapons: [{ name: 'Galvanic rifle', count: 8 }] },
      { name: 'Skitarii Ranger w/ data-tether', models: 1, weapons: [{ name: 'Galvanic rifle', count: 1 }] },
    ]
    const tether = modelLineDrafts(carriers, [{ name: 'Enhanced data-tether', count: 1 }])[1]
    expect(tether?.name).toBe('Enhanced data-tether')
  })

  it('keep wargear the unit holds with every model, splitting off no bearer', () => {
    expect(lines(modelLineDrafts(ophydians, ophydianWargear, new Set([wargearKey('Plasmacyte')])))).toEqual(['Ophydian Destroyer×3'])
  })

  it('list no swapped-out weapon on a carrier whose name still marks it', () => {
    const wargear = [
      { name: 'Twin gauss reaper', count: 1 },
      { name: 'Claws', count: 2 },
      { name: 'Transdimensional isolator', count: 1 },
    ]
    expect(modelKindLines(tombCrawlers, wargear).map((line) => line.wargear)).toEqual([
      [
        { name: 'Twin gauss reaper', count: 1 },
        { name: 'Claws', count: 1 },
      ],
      [
        { name: 'Claws', count: 1 },
        { name: 'Transdimensional isolator', count: 1 },
      ],
    ])
  })

  it('list the piece the weapons leave out on the carrier its name marks', () => {
    const wargear = [
      { name: 'Lasgun', count: 8 },
      { name: 'Vox-caster', count: 1 },
    ]
    expect(modelKindLines(shockTroopers, wargear)[1]?.wargear).toEqual([
      { name: 'Lasgun', count: 1 },
      { name: 'Vox-caster', count: 1 },
    ])
  })

  it('list no more of a marked piece than the unit holds', () => {
    const carriers = [
      { name: 'Shock Trooper w/ Vox Caster', models: 2, weapons: [{ name: 'Lasgun', count: 2 }] },
      { name: 'Shock Trooper w/ Vox Caster', models: 1, weapons: [{ name: 'Laspistol', count: 1 }] },
    ]
    const wargear = [
      { name: 'Lasgun', count: 2 },
      { name: 'Laspistol', count: 1 },
      { name: 'Vox-caster', count: 1 },
    ]
    const vox = modelKindLines(carriers, wargear)
      .flatMap((line) => line.wargear)
      .filter((piece) => piece.name === 'Vox-caster')
    expect(vox).toEqual([{ name: 'Vox-caster', count: 1 }])
  })

  it('field survivors of a battle saved without a line for unit wargear', () => {
    expect(
      lineSurvivors(ophydians, ophydianWargear, [{ name: 'Ophydian Destroyer', models: 3, alive: 2 }])?.map((carrier) => carrier.models),
    ).toEqual([2])
  })

  it('field survivors of a merged line from the carriers it spans', () => {
    const carriers = [
      { name: 'Kroot Farstalker', models: 8, weapons: [{ name: 'Farstalker firearm', count: 8 }] },
      { name: 'Kroot Farstalker', models: 1, weapons: [{ name: 'Farstalker firearm', count: 1 }] },
    ]
    expect(lineSurvivors(carriers, [], [{ name: 'Kroot Farstalker', models: 9, alive: 8 }])?.map((carrier) => carrier.models)).toEqual([
      8, 0,
    ])
  })
})
