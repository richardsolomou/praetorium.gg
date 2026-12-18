import { describe, expect, it } from 'vitest'
import type { CatalogueFile } from '../core/catalogue'
import { definitionTexts } from './definitionTexts'

describe('a statline printed under its own profile type', () => {
  const power = {
    catalogue: {
      id: 'book',
      name: 'Book',
      sharedProfiles: [
        {
          id: 'power',
          name: 'Cosmic fire',
          typeName: "C'tan Powers",
          characteristics: [
            { name: 'A', typeId: 'a', $text: '3D6' },
            { name: 'D', typeId: 'd', $text: '1' },
          ],
        },
      ],
    },
  } as unknown as CatalogueFile

  it('keeps its characteristics as printed', () => {
    expect(JSON.stringify(definitionTexts([{ file: power, path: 'definitions/book.json' }]).files[0]!.file)).toContain('"3D6"')
  })
})
