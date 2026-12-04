import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RosterListRow } from './RosterListRow'

it('asks its owner who carries an item a translation placed', () => {
  expect(
    renderToStaticMarkup(
      createElement(RosterListRow, {
        members: [{ index: 0, name: 'Squad', models: 5, specials: [], check: 'Cannon' }],
        points: 90,
        selected: null,
      }),
    ),
  ).toContain('check who carries the Cannon')
})
