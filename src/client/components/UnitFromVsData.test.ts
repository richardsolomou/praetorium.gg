import { expect, it } from 'vitest'
import { vsDataUnitSchema } from '../../shared/vsData'
import { unitLoadout, unitOption, unitTransport } from './UnitFromVsData'

it('bolds the keywords a transport carries, as BSData prints them', () => {
  expect(
    unitTransport({
      sizes: [],
      models: [],
      options: [],
      transport: {
        loads: [[{ count: 'models', limit: 12, selectors: ['ASTRA MILITARUM INFANTRY'] }]],
        excluded: [{ selectors: ['ARTILLERY'] }],
      },
    }),
  ).toEqual([
    [{ text: 'Carries 12 ' }, { text: 'ASTRA MILITARUM INFANTRY', bold: true }, { text: ' models.' }],
    [{ text: 'Cannot carry ' }, { text: 'ARTILLERY', bold: true }, { text: ' models.' }],
  ])
})

it('names the units an exclusion excepts', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: { excluded: [{ selectors: ['YNNARI'], except: ['ASURYANI'] }] },
  })
  expect(unitTransport(unit)).toEqual([
    [
      { text: 'Cannot carry ' },
      { text: 'YNNARI', bold: true },
      { text: ' models, except ' },
      { text: 'ASURYANI', bold: true },
      { text: ' models.' },
    ],
  ])
})

it('reads an exclusion by Wounds alone', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: { excluded: [{ moreWoundsThan: 3, except: ['CHARACTER'] }] },
  })
  expect(unitTransport(unit)).toEqual([
    [{ text: 'Cannot carry models with more than 3 Wounds, except ' }, { text: 'CHARACTER', bold: true }, { text: ' models.' }],
  ])
})

it('refuses an exclusion naming neither selectors nor Wounds', () => {
  expect(
    vsDataUnitSchema.safeParse({ sizes: [], models: [], options: [], transport: { excluded: [{ except: ['CHARACTER'] }] } }).success,
  ).toBe(false)
})

it('names the Wounds above which a model takes more space', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: { space: [{ moreWoundsThan: 1, size: 3 }] },
  })
  expect(unitTransport(unit)).toEqual([[{ text: 'Each model with more than 1 Wound takes the space of 3 models.' }]])
})

it('leaves a transport’s Firing Deck to its core ability', () => {
  expect(
    unitTransport({
      sizes: [],
      models: [],
      options: [],
      transport: { loads: [[{ count: 'models', limit: 6, selectors: ['ASTRA MILITARUM INFANTRY'] }]], firingDeck: 12 },
    }),
  ).toEqual([[{ text: 'Carries 6 ' }, { text: 'ASTRA MILITARUM INFANTRY', bold: true }, { text: ' models.' }]])
})

it('counts one model of an allowance in the singular', () => {
  expect(
    unitTransport({
      sizes: [],
      models: [],
      options: [],
      transport: { loads: [[{ count: 'models', limit: 1, selectors: ['DREADNOUGHT'] }]] },
    })[0],
  ).toEqual([{ text: 'Carries 1 ' }, { text: 'DREADNOUGHT', bold: true }, { text: ' model.' }])
})

it('lists the limits on an option’s choices under what the option allows', () => {
  expect(
    unitOption({
      carrier: 'Nob',
      choose: { min: 0, max: 1 },
      choices: ['Big Choppa', 'Power Klaw'],
      replaces: [['Choppa', 1]],
      caps: [{ choices: ['Power Klaw'], max: 1, perModels: 5 }],
    }),
  ).toEqual([
    { paragraph: [{ text: 'Each Nob can take Big Choppa or Power Klaw in place of Choppa.' }] },
    { list: 'unordered', items: [[{ text: 'At most 1 Power Klaw for every 5 models.' }]] },
  ])
})

it('says a limit counts the same choices in the unit’s other options', () => {
  expect(
    unitOption({
      carrier: 'Corsair Voidreaver',
      choose: { min: 0, max: 1 },
      choices: ['Blaster', 'Shredder'],
      replaces: [['Power sword', 1]],
      caps: [{ choices: ['Blaster', 'Shredder'], max: 1, perModels: 5, shared: true }],
    })[1],
  ).toEqual({ list: 'unordered', items: [[{ text: 'At most 1 Blaster or Shredder for every 5 models, across the unit’s options.' }]] })
})

it('names the swap an option also takes the place of', () => {
  expect(
    unitOption({
      carrier: 'Corsair Voidreaver',
      choose: { min: 0, max: 1 },
      choices: ['Blaster', 'Shredder'],
      replaces: [['Power sword', 1]],
      via: [
        {
          choices: ['Shuriken rifle'],
          replaces: [
            ['Power sword', 1],
            ['Shuriken pistol', 1],
          ],
        },
      ],
    })[0],
  ).toEqual({
    paragraph: [
      {
        text: 'Each Corsair Voidreaver can take Blaster or Shredder in place of Power sword, or of a Shuriken rifle it takes in place of Power sword and Shuriken pistol.',
      },
    ],
  })
})

it('separates choices with semicolons when one names several pieces of wargear', () => {
  expect(
    unitOption({ carrier: 'Missionary', choose: { min: 0, max: 1 }, choices: ['Meltagun', 'Holy fire and Plasma gun', 'Plasma gun'] })[0],
  ).toEqual({ paragraph: [{ text: 'Each Missionary can take Meltagun; Holy fire and Plasma gun; or Plasma gun.' }] })
})

it('says a model takes a choice it must make', () => {
  expect(unitOption({ carrier: 'Gun Servitor', choose: { min: 1, max: 1 }, choices: ['Heavy bolter', 'Heavy arc rifle'] })[0]).toEqual({
    paragraph: [{ text: 'Each Gun Servitor takes Heavy bolter or Heavy arc rifle.' }],
  })
})

it('says how many of a model line start with each choice where its models differ', () => {
  expect(
    unitLoadout({
      sizes: [9],
      models: [{ name: 'Gun Servitor', min: 2, max: 2, wargear: [['Servo-claw', 1]] }],
      options: [
        {
          carrier: 'Gun Servitor',
          choose: { min: 1, max: 1 },
          choices: ['Heavy bolter', 'Heavy arc rifle'],
          defaults: [
            ['Heavy arc rifle', 1],
            ['Heavy bolter', 1],
          ],
        },
      ],
    }).map((line) => line.map((run) => run.text).join('')),
  ).toEqual(['Gun Servitor: Servo-claw.', 'Of the Gun Servitor models, 1 starts with Heavy arc rifle and 1 with Heavy bolter.'])
})
