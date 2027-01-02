// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { afterPaint } from './afterPaint'
import { editAfterPaint } from './editAfterPaint'

it('makes an edit once, ahead of the next thing pressed', async () => {
  const order: string[] = []
  document.body.addEventListener('click', () => order.push('press'))
  editAfterPaint(() => order.push('edit'))
  document.body.click()
  await afterPaint()
  expect(order).toEqual(['edit', 'press'])
})
