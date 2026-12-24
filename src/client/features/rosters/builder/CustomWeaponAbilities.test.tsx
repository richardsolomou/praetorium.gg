// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { CustomUnit } from '../../../../core/customUnits'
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
  expect(document.body.textContent).toContain('Precision')
  expect(document.body.querySelector('[aria-label="Remove Precision from Bolt rifle"]')).toBeNull()

  await press('Change abilities of Bolt rifle')
  await press('More Sustained Hits')
  await press('More Sustained Hits')
  await press('Lethal Hits')
  // Unticked by the name the simulator reads, however the datasheet spells it.
  await press('Assault')
  expect(keywords()).toEqual(['Heavy', 'Sustained Hits 2', 'Lethal Hits'])
})
