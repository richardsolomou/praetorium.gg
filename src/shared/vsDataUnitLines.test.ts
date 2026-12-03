import { expect, it } from 'vitest'
import { loadoutLines, unitComposition } from './vsDataUnitLines'

it('counts a unit’s models as a datasheet does', () => {
  const model = (name: string, min: number, max: number) => ({ name, min, max, wargear: [] })
  expect(
    unitComposition({
      sizes: [],
      models: [model('Immortal', 5, 10), model('Overlord', 1, 1), model('Canoptek Wraith', 3, 6)],
    }).map((line) => line.map((run) => run.text).join('')),
  ).toEqual(['5–10 × Immortal', '1 × Overlord', '3–6 × Canoptek Wraith'])
})

it('counts like models VS Data records apart on one line', () => {
  const model = (name: string, min: number, max: number) => ({ name, min, max, wargear: [] })
  expect(
    unitComposition({ sizes: [], models: [model('Veteran', 1, 1), model('Veteran', 1, 1), model('Sergeant', 1, 1)] }).map((line) =>
      line.map((run) => run.text).join(''),
    ),
  ).toEqual(['2 × Veteran', '1 × Sergeant'])
})

it('gives a unit’s size where its model lines do not add up to it', () => {
  const model = (name: string, min: number, max: number) => ({ name, min, max, wargear: [] })
  expect(
    unitComposition({
      sizes: [4, 5, 6, 7, 8, 9, 10],
      models: [model('Ancient', 0, 1), model('Justicar', 1, 1), model('Terminator', 2, 9)],
    })
      .at(-1)
      ?.map((run) => run.text)
      .join(''),
  ).toBe('4–10 models in all')
})

it('names each size a unit takes where there are gaps between them', () => {
  const model = (name: string, min: number, max: number) => ({ name, min, max, wargear: [] })
  expect(
    unitComposition({ sizes: [10, 20], models: [model('Boy', 9, 18), model('Nob', 1, 2)] })
      .at(-1)
      ?.map((run) => run.text)
      .join(''),
  ).toBe('10 or 20 models in all')
})

it('writes each model’s name as VS Data does, beside its count', () => {
  const model = (name: string, min: number, max: number) => ({ name, min, max, wargear: [] })
  expect(
    unitComposition({
      sizes: [],
      models: [
        model('Deathwing Terminators', 4, 9),
        model('Gretchin', 1, 3),
        model('Beast of Nurgle', 1, 2),
        model('Ceramite Fists.', 4, 4),
      ],
    }).map((line) => line.map((run) => run.text).join('')),
  ).toEqual(['4–9 × Deathwing Terminators', '1–3 × Gretchin', '1–2 × Beast of Nurgle', '4 × Ceramite Fists'])
})

it('says how many of a model line start with each choice where its models differ', () => {
  expect(
    loadoutLines({
      models: [{ name: 'Gun Servitor', wargear: [['Servo-claw', 1]] }],
      options: [
        {
          carrier: 'Gun Servitor',
          defaults: [
            ['Heavy arc rifle', 1],
            ['Heavy bolter', 1],
          ],
        },
      ],
    }),
  ).toEqual(['Gun Servitor: Servo-claw.', 'Of the Gun Servitor models, 1 starts with Heavy arc rifle and 1 with Heavy bolter.'])
})
