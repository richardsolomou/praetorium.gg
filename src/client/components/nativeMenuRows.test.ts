// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { readNativeMenu } from './nativeMenuRows'

function drawn(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

it('puts each row under its heading, and breaks at a separator', async () => {
  const read = await readNativeMenu(
    drawn(`
      <fieldset><div data-menu-label>Edit</div><button role="menuitem">Lock</button></fieldset>
      <hr>
      <button role="menuitem" data-variant="destructive" aria-disabled="true">Delete</button>`),
  )
  expect(read?.sections).toEqual([
    { title: 'Edit', rows: [{ id: 0, label: 'Lock' }] },
    { rows: [{ id: 1, label: 'Delete', disabled: true, destructive: true }] },
  ])
})

it('numbers the rows of a submenu on from those before it, so a choice presses the right one', async () => {
  const read = await readNativeMenu(
    drawn(`
      <button role="menuitem">First</button>
      <div data-submenu><div>More</div><div data-submenu><div>Deeper</div><button role="menuitem">Second</button></div></div>
      <button role="menuitem">Third</button>`),
  )
  expect(read?.sections[0]?.rows[1]).toEqual({
    label: 'More',
    sections: [{ rows: [{ label: 'Deeper', sections: [{ rows: [{ id: 1, label: 'Second' }] }] }] }],
  })
  expect(read?.elements.map((element) => element.textContent)).toEqual(['First', 'Second', 'Third'])
})

it('keeps a note with the row above it, or heads the menu with one that comes first', async () => {
  const read = await readNativeMenu(drawn('<p>Used already</p><button role="menuitem">Use</button><p>Costs more</p>'))
  expect(read?.sections).toEqual([{ title: 'Used already', rows: [{ id: 0, label: 'Use', detail: 'Costs more' }] }])
})

it('leads a row’s detail with its points', async () => {
  const read = await readNativeMenu(
    drawn('<button role="menuitem">Overlord\n<span>Leader</span>\n<span data-points>85 pts</span></button>'),
  )
  expect(read?.sections[0]?.rows[0]).toMatchObject({ label: 'Overlord', detail: '85 pts · Leader' })
})

it.each([
  ['several boxes to tick', '<button role="menuitemcheckbox">A</button><button role="menuitemcheckbox">B</button>'],
  ['something that is not a row', '<button role="menuitem">A</button><div>Loading</div>'],
])('leaves the page to show a menu with %s', async (_, html) => {
  expect(await readNativeMenu(drawn(html))).toBeNull()
})
