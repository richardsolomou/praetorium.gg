import { expect, it } from 'vitest'
import native from './vsNativeUnits.json' with { type: 'json' }
import unoffered from './vsUnofferedUnits.json' with { type: 'json' }

it('offers every unit the builder fields natively', () => {
  const both = Object.entries(unoffered as Record<string, string[]>).flatMap(([version, units]) =>
    units.filter((unit) => (native as Record<string, string[]>)[version]?.includes(unit)).map((unit) => `${version}~${unit}`),
  )
  expect(both).toEqual([])
})
