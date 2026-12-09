import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { constructionReads } from '../src/client/offline/constructionReads'
import { currentStratagemId } from '../src/core/legacyStratagemIds'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { selectedDetachmentRules } from '../src/shared/selectedDetachmentRules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(directory))('battle Stratagems by VS Data Detachment record', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
  }, 180_000)

  const book = (name: string) => [...snapshot.catalogue.index.catalogues].find(([, candidate]) => candidate.name === name)![0]
  const option = (catalogueId: string, name: string) =>
    snapshot.catalogue.detachments.get(catalogueId)!.options.find((candidate) => candidate.name === name)!.id
  const keys = (stratagems: readonly { key: string }[]) => stratagems.map((stratagem) => currentStratagemId(stratagem.key))

  // A Titan book files its borrowed Detachments under another faction's rules, so reading them by name in its own found
  // none: by the record, a bought one plays the same typed cards the Detachment's own book does.
  it('offers a Titan army the recorded Stratagems of a borrowed Detachment it bought, and none of one it only stores', () => {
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
  })

  // A card a release prints but doesn't publish is recovered into its Detachment's pool by name, outside the record;
  // reading by the record must keep it, and every other card the book's own rules offered, typed to be played.
  it('keeps every Stratagem each Detachment offered by name, each typed with a limit', () => {
    const lost: string[] = []
    for (const [catalogueId, { name: bookName }] of snapshot.catalogue.index.catalogues) {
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

  it('answers offline from the download’s construction data as the server does', () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const request = { catalogueId: titans, detachmentNames: ['Blood Legion'], detachmentIds: [option(titans, 'Blood Legion')] }
    expect(constructionReads.detachmentRules(snapshot, request)).toEqual(
      selectedBattleDetachmentData(
        battleDetachmentData(snapshot.catalogue, snapshot.rules, titans)!,
        request.detachmentNames,
        request.detachmentIds,
      ),
    )
  })
})
