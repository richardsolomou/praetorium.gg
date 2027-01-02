import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { CombatResults } from './CombatResults'

it.each([
  { updating: true, failed: false, visible: true },
  { updating: false, failed: false, visible: false },
  { updating: true, failed: true, visible: false },
])('shows updating only for an ongoing estimate ($updating/$failed)', ({ updating, failed, visible }) => {
  const markup = renderToStaticMarkup(createElement(CombatResults, { updating, failed, inDialog: false, supported: true }))
  expect(markup.includes('Updating…')).toBe(visible)
})
