import { expect, it, vi } from 'vitest'
import { listMeasurer } from './listFigures'

const figures = (units: number) => ({ units, models: 0, wounds: 0, objectiveControl: 0 })

it('measures in the background once, leaving out a list that fails and standing another release’s figures in meanwhile', async () => {
  let start = () => {}
  const started = new Promise<void>((resolve) => (start = resolve))
  const measured: string[] = []
  const read = listMeasurer({
    revision: () => 'revision',
    kept: async (id) => (id === 'new' || id === 'broken' ? undefined : { figures: figures(1), current: id === 'kept' }),
    measure: async (id) => {
      await started
      measured.push(id)
      if (id === 'broken') throw new Error('unreadable')
      return figures(2)
    },
    pause: async () => undefined,
    onError: () => undefined,
  })
  const ids = ['kept', 'stale', 'new', 'broken']

  expect(Object.fromEntries(await read(ids))).toEqual({ kept: figures(1), stale: figures(1) })
  start()
  await vi.waitFor(async () =>
    expect(Object.fromEntries(await read(ids))).toEqual({ kept: figures(1), stale: figures(2), new: figures(2), broken: null }),
  )
  expect(measured.toSorted()).toEqual(['broken', 'new', 'stale'])
})
