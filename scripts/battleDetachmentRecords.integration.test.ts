import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { constructionReads } from '../src/client/offline/constructionReads'
import { currentStratagemId } from '../src/core/legacyStratagemIds'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { selectedDetachmentRules } from '../src/shared/selectedDetachmentRules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsSummaries } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
/** Whether the snapshot holds BSData's catalogue tree, whose Titan books store the Detachments they borrow. */
const treed = fs.existsSync(path.join(directory, 'definitions'))

describe.skipIf(!holdsSummaries(directory))('battle Stratagems by VS Data Detachment record', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
  }, 180_000)

  const book = (name: string) => snapshot.catalogue.factions.find((candidate) => candidate.name === name)!.id
  const option = (catalogueId: string, name: string) =>
    snapshot.catalogue.detachments.get(catalogueId)!.options.find((candidate) => candidate.name === name)!.id
  const keys = (stratagems: readonly { key: string }[]) => stratagems.map((stratagem) => currentStratagemId(stratagem.key))

  // A Titan book files its borrowed Detachments under another faction's rules, so reading them by name in its own found
  // none: by the record, a bought one plays the same typed cards the Detachment's own book does. VS Data fields a Titan
  // army without Detachments (`withoutDetachments`), so only a tree's Titan book holds one.
  it.skipIf(!treed)(
    'offers a Titan army the recorded Stratagems of a borrowed Detachment it bought, and none of one it only stores',
    () => {
      const titans = book('Chaos - Titanicus Traitoris')
      const daemons = book('Chaos - Chaos Daemons')
      const data = battleDetachmentData(snapshot.catalogue, snapshot.rules, titans)!
      const bloodLegion = option(titans, 'Blood Legion')
      const plagueLegion = option(titans, 'Plague Legion')
      const borrowed = selectedBattleDetachmentData(data, ['Blood Legion'], [plagueLegion, bloodLegion]).stratagems
      const own = selectedBattleDetachmentData(
        battleDetachmentData(snapshot.catalogue, snapshot.rules, daemons)!,
        ['Blood Legion'],
        [option(daemons, 'Blood Legion')],
      ).stratagems
      expect({
        borrowed: borrowed.length > 0 && borrowed,
        nameOnly: selectedBattleDetachmentData(data, ['Blood Legion']).stratagems,
        // Plague Legion bought, Blood Legion only stored: none of Blood Legion's cards.
        unbought: keys(selectedBattleDetachmentData(data, ['Plague Legion'], [bloodLegion, plagueLegion]).stratagems).filter((key) =>
          keys(own).includes(key),
        ),
      }).toEqual({ borrowed: own, nameOnly: own, unbought: [] })
    },
  )

  // A card a release prints but doesn't publish is recovered into its Detachment's pool by name, outside the record;
  // reading by the record must keep it, and every other card the book's own rules offered, typed to be played.
  it('keeps every Stratagem each Detachment offered by name, each typed with a limit', () => {
    const lost: string[] = []
    for (const { id: catalogueId, name: bookName } of snapshot.catalogue.factions) {
      const data = battleDetachmentData(snapshot.catalogue, snapshot.rules, catalogueId)
      for (const { id, name } of data ? (snapshot.catalogue.detachments.get(catalogueId)?.options ?? []) : []) {
        const offered = selectedBattleDetachmentData(data!, [name], [id]).stratagems
        const played = new Set(keys(offered.filter((stratagem) => stratagem.limit)))
        for (const key of keys(selectedDetachmentRules([name], data!.live, data!.details).live))
          if (!played.has(key)) lost.push(`${bookName} / ${name}: ${key}`)
      }
    }
    expect(lost).toEqual([])
  }, 180_000)

  // A Titan army's borrowed Blood Legion where its book holds one, else the Chaos Daemons' own.
  it('answers offline from the download’s construction data as the server does', () => {
    const army = book(treed ? 'Chaos - Titanicus Traitoris' : 'Chaos - Chaos Daemons')
    const request = { catalogueId: army, detachmentNames: ['Blood Legion'], detachmentIds: [option(army, 'Blood Legion')] }
    expect(constructionReads.detachmentRules(snapshot, request)).toEqual(
      selectedBattleDetachmentData(
        battleDetachmentData(snapshot.catalogue, snapshot.rules, army)!,
        request.detachmentNames,
        request.detachmentIds,
      ),
    )
  })
})
