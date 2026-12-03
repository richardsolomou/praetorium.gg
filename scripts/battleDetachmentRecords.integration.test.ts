import fs from 'node:fs'
import { expect, it } from 'vitest'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { vsDetachmentRecord } from '../src/shared/detachmentRecords'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A Titan book borrows Chaos Daemons' Detachments; battle offers each one's Stratagems by its VS Data record, typed as
// the record's own book plays them, where it once looked them up under the Titan book's faction and found none.
it.skipIf(!fs.existsSync(directory))(
  'offers a Titan book the Stratagems of the Blood Legion it borrows, each typed with its limit',
  () => {
    const { catalogue, rules } = sharedSnapshot(directory)
    const [catalogueId] = [...catalogue.index.catalogues].find(([, book]) => book.name === 'Chaos - Titanicus Traitoris')!
    const option = catalogue.detachments.get(catalogueId)!.options.find((candidate) => candidate.name === 'Blood Legion')!
    const data = battleDetachmentData(catalogue, rules, catalogueId)!
    const offered = selectedBattleDetachmentData(data, ['Blood Legion']).stratagems
    const recorded = vsDetachmentRecord(catalogue, rules, option.id)!.stratagems.map((stratagem) => stratagem.id)
    expect({
      offered: offered.map((stratagem) => stratagem.key).toSorted(),
      limited: offered.every((stratagem) => stratagem.limit),
    }).toEqual({
      offered: recorded.toSorted(),
      limited: true,
    })
  },
  180_000,
)
