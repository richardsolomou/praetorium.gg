import fs from 'node:fs'
import { expect, it } from 'vitest'
import native from './vsNativeUnits.json' with { type: 'json' }
import unoffered from './vsUnofferedUnits.json' with { type: 'json' }

it('offers every unit the builder fields natively', () => {
  const both = Object.entries(unoffered as Record<string, string[]>).flatMap(([version, units]) =>
    units.filter((unit) => (native as Record<string, string[]>)[version]?.includes(unit)).map((unit) => `${version}~${unit}`),
  )
  expect(both).toEqual([])
})

it('builds the released base rules version by its VS Data, as a device refuses a download of one it does not', () => {
  const { editions } = JSON.parse(fs.readFileSync('catalogue/composition.json', 'utf8')) as {
    editions: { base?: boolean; edition: { id: string; status: string } }[]
  }
  const base = editions.find((entry) => entry.base)?.edition
  expect(base?.status === 'released' ? Object.keys(native) : [base?.id]).toContain(base?.id)
})
