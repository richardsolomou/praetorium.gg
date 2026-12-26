import { type ComponentProps, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AttachedUnitActions } from './RosterUnitCard'

const outline = (props: Partial<ComponentProps<typeof AttachedUnitActions>> = {}) =>
  renderToStaticMarkup(createElement(AttachedUnitActions, { host: 0, name: 'Intercessor Squad', canHost: [], editable: true, ...props }))

const CAPTAIN = { kind: 'roster' as const, key: 2, name: 'Captain' }

it('says where the whole unit starts, with nothing to press', () => {
  const planned = outline({ start: { label: 'Embarked in', name: 'Rhino' } })
  expect([planned.includes('Embarked in'), planned.includes('Rhino'), planned.includes('<button')]).toEqual([true, true, false])
})

it('takes an embarked unit back out only while the list is edited', () => {
  const aboard = { start: { label: 'Embarked in', name: 'Rhino', planned: true as const, passenger: 0 }, onStartIn: () => undefined }
  expect([outline(aboard).includes('Remove'), outline({ ...aboard, editable: false }).includes('Remove')]).toEqual([true, false])
})

it('offers a free attachment slot', () => {
  expect(outline({ canHost: [CAPTAIN] })).toContain('Attach unit')
})
