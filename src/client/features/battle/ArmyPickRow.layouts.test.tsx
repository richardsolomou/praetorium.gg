// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { FrozenChoiceLimit } from '../../../core/armyChoiceLimits'
import type { ArmyChoiceUse } from '../../../core/battle'
import { ALICE, BOB } from '../../../core/battle.fixtures'
import type { BattleChoice, ChoiceMoment } from '../../../core/battleChoices'
import type { Army } from '../../sides'
import { ArmyPickRow } from './ArmyPickRow'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const choiceOf = (rule: string, labels: readonly string[]) =>
  ({ rule: { name: rule }, options: labels.map((label) => ({ label, effects: [] })), armyWide: true, limit: 1 }) as unknown as BattleChoice
const HYPER = 'Hyper-adaptations'
const hyper = choiceOf(HYPER, ['Swarming Instincts', 'Hyper-aggression', 'Hive Predators'])
const firstRound = { moment: 'round-start', phase: null, turn: 'either', firstRoundOnly: true } as unknown as ChoiceMoment
const hyperLimits: FrozenChoiceLimit[] = [{ rule: HYPER, selection: { choose: 1, at: [firstRound], repeat: 'free', lasts: 'battle' } }]
const use = (option: string, round: number, extra: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule: HYPER,
  option,
  round,
  phase: 'command',
  turn: ALICE,
  ...extra,
})

let unmount = () => {}
afterEach(() => unmount())

async function row(limits: FrozenChoiceLimit[], uses: ArmyChoiceUse[], round: number, choice: BattleChoice) {
  const army = { playerId: ALICE, choiceUses: uses, roster: { built: { choiceLimits: limits } }, units: [] } as unknown as Army
  const battle = {
    status: 'playing',
    round,
    phase: 'movement',
    activePlayerId: ALICE,
    firstPlayerId: ALICE,
    players: [
      { id: ALICE, side: 0 },
      { id: BOB, side: 1 },
    ],
  } as const
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <ArmyPickRow
        army={army}
        choice={choice}
        battle={battle}
        disabled={false}
        groupLabel={`${choice.rule.name} for the army`}
        onSend={() => {}}
        unlimited={null}
      />,
    ),
  )
  unmount = () => {
    act(() => root.unmount())
    container.remove()
  }
  return {
    text: container.textContent,
    // Each option by its name: lit where it reads pressed, or where it stands with nothing to press, as a held pick does.
    chip: (option: string) => {
      const element = [...container.querySelectorAll('fieldset [aria-label]')].find((each) =>
        each.getAttribute('aria-label')!.startsWith(option),
      )!
      const button = element instanceof HTMLButtonElement
      return {
        name: element.getAttribute('aria-label')!,
        lit: button ? element.getAttribute('aria-pressed') === 'true' : true,
        pressable: button && !element.disabled,
      }
    },
  }
}

it('shows a Hyper-adaptation as one line for the battle once picked, with nothing else to press', async () => {
  const { text, chip } = await row(hyperLimits, [use('Hive Predators', 1)], 2, hyper)
  expect(text).toContain('All battle')
  expect(chip('Hive Predators')).toMatchObject({ lit: true, pressable: false })
  expect(text).not.toContain('Swarming Instincts')
})

it('keeps the valid Hyper-adaptation lit beside a later one synced over the limit, which is marked instead', async () => {
  const uses = [use('Hive Predators', 1), use('Swarming Instincts', 2, { overLimit: 'locked' })]
  const { text, chip } = await row(hyperLimits, uses, 3, hyper)
  expect(chip('Hive Predators')).toMatchObject({ lit: true, pressable: false })
  const over = chip('Swarming Instincts')
  expect([over.lit, over.name.endsWith('recorded over the limit')]).toEqual([false, true])
  expect(text).toContain('Swarming Instincts went over the limit when the picks synced.')
})

it('shows every option another rule keeps active as active, with nothing to press', async () => {
  const dread = choiceOf('Dread', ['Fear', 'Terror'])
  const { chip } = await row([{ rule: 'Dread', allActive: 'Paragons of Terror' }], [], 2, dread)
  expect([chip('Fear'), chip('Terror')]).toEqual([
    { name: 'Fear, always active, from Paragons of Terror', lit: true, pressable: false },
    { name: 'Terror, always active, from Paragons of Terror', lit: true, pressable: false },
  ])
})
