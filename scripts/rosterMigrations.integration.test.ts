import { expect, it } from 'vitest'
import { currentDetachmentId } from '../src/core/retiredCatalogueIds'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsSummaries } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const catalogue = () => sharedSnapshot(directory).catalogue
it.skipIf(!holdsSummaries(directory))(
  'resolves each migrated detachment wrapper to its current faction option',
  { timeout: 60_000 },
  () => {
    const loaded = catalogue()
    const mappings = [
      ['4029-9237-e8db-af55', 'profile-detachment-option-a603-5039-f08d-e841-79a8-da59-2007-87b0', 'Gauntlet Task Force'],
      ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-1074-ee64-b992-ce44', 'Ironstorm Spearhead'],
      ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-fb20-be3c-55aa-0512', 'Stormlance Task Force'],
      ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-f261-3980-2765-e3be', 'Assault Brethren'],
      ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-d4d1-aae4-327e-1a9f', 'Tacticus Attack Force'],
      ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-ceec-b79b-0b83-92b6', 'Ironclad Champions'],
      ['94bb-3284-ee14-57a1', 'profile-detachment-option-94bb-3284-ee14-57a1-aa9e-3e30-26a9-2302', 'Terminator Storm Force'],
      ['94bb-3284-ee14-57a1', 'profile-detachment-option-94bb-3284-ee14-57a1-0fa7-f692-c564-45b9', 'Gravis Siege Force'],
      ['94bb-3284-ee14-57a1', 'profile-detachment-option-94bb-3284-ee14-57a1-f261-3980-2765-e3be', 'Assault Brethren'],
    ]
    expect(
      mappings.map(
        ([catalogueId, detachmentId]) =>
          loaded.detachments.get(catalogueId!)?.options.find((option) => option.id === currentDetachmentId(detachmentId!))?.name,
      ),
    ).toEqual(mappings.map(([, , name]) => name))
  },
)
