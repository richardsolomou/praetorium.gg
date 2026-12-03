import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { savedLists } from './vsDataRosterParity'

it('reads a copied roster saved before a retained rules cutoff on that rules version', async () => {
  const savedAt = { $u64: String(1792067002000 - 1) }
  const roster = {
    id: 'roster',
    catalogueId: '1f19-6509-d906-ca10',
    detachmentId: null,
    disposition: null,
    limit: 2000,
    picks: '[]',
    waivedRules: '[]',
    optionalRules: '[]',
    createdAt: savedAt,
    updatedAt: savedAt,
  }
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'saved-lists-')), 'copy.ndjson.gz')
  fs.writeFileSync(file, gzipSync(`${JSON.stringify({ product: 'rosters', rows: [roster] })}\n`))

  expect((await savedLists(file))[0]?.catalogueId).toBe('marine-points-1013~1f19-6509-d906-ca10')
})
