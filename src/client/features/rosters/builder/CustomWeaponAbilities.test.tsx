// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { CustomUnit } from '../../../../core/customUnits'
import { withPutBack } from '../weaponAbilities'
import { customWeaponFigures } from './CustomStats'
import { customWeaponAbilities } from './CustomWeaponAbilities'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

const rifle = (keywords: string) => ({
  id: 'rifle',
  name: 'Bolt rifle',
  type: 'Ranged Weapons',
  values: [{ name: 'Keywords', value: keywords }],
})
const press = async (name: string) => {
  const button = [...document.body.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent?.trim()) === name,
  )
  if (!button) throw new Error(`No button ${name}`)
  await act(async () => button.click())
}

it('takes a printed ability away and puts it back, adds others, and leaves alone what a rule gives the weapon', async () => {
  let stored: CustomUnit = {}
  const keywords = () => stored.weapons?.rifle?.keywords
  function Editor() {
    const [custom, setCustom] = useState<CustomUnit>({})
    const onChange = (next: CustomUnit) => {
      stored = next
      setCustom(next)
    }
    // An Enhancement gives the weapon Precision, which its datasheet doesn't print.
    return customWeaponAbilities({ printed: { profiles: [rifle('ASSAULT, Heavy')] }, custom, onChange })(rifle('ASSAULT, Heavy, Precision'))
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<Editor />))

  await press('Remove ASSAULT from Bolt rifle')
  expect(keywords()).toEqual(['Heavy'])
  await press('Put ASSAULT back on Bolt rifle')
  expect(keywords()).toBeUndefined()
  expect(document.body.textContent).toContain('PRECISION')
  expect(document.body.querySelector('[aria-label="Remove Precision from Bolt rifle"]')).toBeNull()

  await press('Change abilities of Bolt rifle')
  await press('More Sustained Hits')
  await press('More Sustained Hits')
  await press('Lethal Hits')
  // Unticked by the name the simulator reads, however the datasheet spells it.
  await press('Assault')
  expect(keywords()).toEqual(['Heavy', 'Sustained Hits 2', 'Lethal Hits'])
})

it('edits the ordinary line’s keywords while its unlocked profile keeps its granted keyword', async () => {
  const ordinary = rifle('ASSAULT, Heavy')
  const variant = { ...rifle('ASSAULT, Heavy, Precision'), id: 'focused', baseProfile: ordinary.id }
  const edited = { ...rifle('Heavy, Precision'), id: variant.id, baseProfile: ordinary.id }
  let stored: CustomUnit | undefined
  const editing = customWeaponAbilities({
    printed: { profiles: [ordinary, variant] },
    custom: { weapons: { [ordinary.id]: { keywords: ['Heavy'] } } },
    onChange: (next) => (stored = next),
  })
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(editing(edited)))

  expect(document.body.querySelector('[aria-label="Remove Precision from Bolt rifle"]')).toBeNull()
  await press('Put ASSAULT back on Bolt rifle')
  expect(stored?.weapons).toBeUndefined()
})

it('puts a printed ability back in place of the same one at another amount, never beside it', () => {
  expect(withPutBack(['Heavy', 'Sustained Hits 2'], 'SUSTAINED HITS 1')).toEqual(['Heavy', 'SUSTAINED HITS 1'])
  expect(withPutBack(['Anti-Monster 2+', 'Anti-Vehicle 2+'], 'Anti-Vehicle 4+')).toEqual(['Anti-Monster 2+', 'Anti-Vehicle 4+'])
  expect(withPutBack(['Anti-Monster 2+'], 'Anti-Vehicle 4+')).toEqual(['Anti-Monster 2+', 'Anti-Vehicle 4+'])
})

it('sets a weapon’s Attacks flat or as dice, starting from a figure an agent spelled its own way', async () => {
  let stored: string | undefined
  const gun = { id: 'gun', name: 'Gun', type: 'Ranged Weapons', values: [{ name: 'A', value: '2' }] }
  function Editor() {
    const [custom, setCustom] = useState<CustomUnit>({ weapons: { gun: { attacks: '1d6' } } })
    const onChange = (next: CustomUnit) => {
      stored = next.weapons?.gun?.attacks
      setCustom(next)
    }
    return customWeaponFigures({ printed: { profiles: [gun] }, custom, onChange })(gun, gun.values[0]!)
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<Editor />))
  await press('Change Gun A, 2, was 2')
  await press('More Gun A')
  expect(stored).toBe('D6+1')
  await press('D3')
  await press('More Gun A dice')
  expect(stored).toBe('2D3+1')
  await press('Flat')
  expect(stored).toBe('7')
  await press('Reset Gun A')
  expect(stored).toBeUndefined()
})
