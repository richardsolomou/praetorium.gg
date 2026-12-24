import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { editionCatalogueId } from '../src/core/catalogueEdition'
import type { RosterPick, VsPick } from '../src/core/roster'
import { VS_ALLEGIANCE, VS_ENHANCEMENT, VS_MODELS, VS_UPGRADE, vsFirstPick, vsUnitChoices } from '../src/core/unitChoices'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { rosterAssessment } from '../src/server/rosterStatus'
import { bookIdsOf, type LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterAssessment, savedRosterPriceInput } from '../src/shared/pricing'
import { savedVersionOf, vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { vsOnlyUnitsIn } from '../src/shared/vsDataOffers'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import tournamentLists from './seedPreviewTournamentLists.json' with { type: 'json' }

/**
 * Finds a change to how a list prices or is judged that left `ASSESSMENT_VERSION` (`src/server/pricingFingerprint.ts`)
 * alone, which would leave stored prices answering the old way. `requireAssessmentVersion.sh` runs the base's copy of this
 * file on each side's code, with one catalogue and the same generated lists:
 *
 *   checkAssessmentVersion.ts lists <file>            writes the lists
 *   checkAssessmentVersion.ts price <lists> <out>     writes what is stored of each: points, problem and loadouts
 *   checkAssessmentVersion.ts compare <base> <head>   fails when any differs
 *
 * The lists are a sample, so a pass doesn't say no bump is needed: a change only some combination of units meets, or one
 * that only a saved field these lists never hold can reach, still has to be bumped by hand.
 */
type List = Parameters<typeof savedRosterPriceInput>[0] & { id: string; picks: RosterPick[] }
type Definitions = NonNullable<ReturnType<typeof vsDefinitionsOf>>

/**
 * What these short lists don't meet at King of the Colosseum's size, or with an Enhancement, which would refuse them all and
 * so hide any other problem that comes or goes. The rest waive nothing, since a waiver hides the problems it covers too.
 */
const WAIVED: List['waivedRules'] = ['warlord', 'kotc-warlord', 'kotc-infantry']
const [KOTC, STRIKE_FORCE] = [600, 2000]

/** The `turn`th variant of a pick: in each open option, its own next choice taken as often as the option allows. */
function variant(definitions: Definitions, unit: string, vs: VsPick, turn: number): VsPick {
  const size = Object.values(vs.models).reduce((total, count) => total + count, 0)
  const varied = { ...vs, options: { ...vs.options } }
  for (const { key, options } of vsUnitChoices(definitions, { unit, size, ...vs })) {
    const option = options[turn % options.length]
    if (!option || key === VS_MODELS || key === VS_ENHANCEMENT) continue
    if (key === VS_ALLEGIANCE) varied.allegiance = option.id
    else varied.options[key] = { [option.id]: Math.max(1, option.max) }
  }
  return varied
}

/** The pick with one more of the first model it may add, as a squad between the sizes its points name; none where it can't grow. */
function grown(definitions: Definitions, unit: string, vs: VsPick): VsPick | undefined {
  const size = Object.values(vs.models).reduce((total, count) => total + count, 0)
  const models = vsUnitChoices(definitions, { unit, size, ...vs }).find(({ key }) => key === VS_MODELS)?.options
  const model = models?.find(({ count, max }) => (count ?? 0) < max)
  return model && { ...vs, models: { ...vs.models, [model.id]: (model.count ?? 0) + 1 } }
}

function generatedLists(loaded: LoadedCatalogue, directory: string) {
  // Whole armies, for what only several units together meet: copies, attached leaders and a named Warlord.
  const lists = (tournamentLists as unknown as List[]).flatMap((list) =>
    [KOTC, STRIKE_FORCE].map((limit): List => ({ ...list, id: `${list.catalogueId}/army/${list.id}/${limit}`, limit })),
  )
  const editions = readCatalogueComposition(directory)?.editions ?? []
  const current = editions.find(({ base }) => base)?.edition
  // A rules version no longer listed keeps only the construction file its saved picks build from.
  const retired = fs
    .readdirSync(path.join(directory, 'summaries'))
    .flatMap((file) => /^(.+)\.construction\.json$/.exec(file)?.[1] ?? [])
    .filter((version) => !editions.some(({ edition }) => edition.id === version))
  // The chapters share most datasheets, and one book's reading of a retired pick stands for the others'.
  const savedIn = new Set<string>()
  const books = [...bookIdsOf(loaded)].toSorted()
  for (const [at, book] of books.entries()) {
    const detachments = loaded.detachments.get(book)?.options.map(({ id }) => id) ?? []
    const definitions = vsDefinitionsOf(loaded)
    if (!detachments.length || !definitions) continue
    // A list holds its book by its plain ID or by the current version's own, which read apart: every other list each.
    const add = (id: string, detachmentIds: string[], limit: number, picks: RosterPick[]) => {
      const catalogueId = current && lists.length % 2 ? editionCatalogueId(current.id, book) : book
      const waivedRules = limit === KOTC || picks.some(({ vs }) => vs?.enhancement) ? WAIVED : []
      lists.push({ id: `${book}/${id}`, catalogueId, detachmentIds, disposition: null, limit, picks, waivedRules })
    }
    const units = vsOnlyUnitsIn(loaded, book).map(({ entryId }) => entryId)
    const first = (entryId: string, detachment: string) =>
      vsFirstPickOf(loaded, { catalogueId: book, detachmentIds: [detachment] }, entryId)

    for (const [index, entryId] of units.entries()) {
      const detachment = detachments[index % detachments.length]!
      const vs = first(entryId, detachment)
      const unit = vsUnitIdOf(loaded, book, entryId)
      if (!vs || !unit) continue
      add(`unit/${entryId}`, [detachment], index % 4 < 2 ? KOTC : STRIKE_FORCE, [{ entryId, vs: variant(definitions, unit, vs, index) }])
      const larger = grown(definitions, unit, vs)
      if (larger) add(`size/${entryId}`, [detachment], STRIKE_FORCE, [{ entryId, vs: larger }])
      for (const version of retired) {
        const saved = savedVersionOf(loaded, version)
        const held = saved && vsDefinitionsOf(saved)
        const was = saved && vsUnitIdOf(saved, book, entryId)
        if (!held || !was || savedIn.has(`${version}/${entryId}`)) continue
        savedIn.add(`${version}/${entryId}`)
        const {
          unit: _unit,
          size: _size,
          models = {},
          options = {},
          ...rest
        } = vsFirstPick(held, was, { roster: { faction: '', detachments: [] } })
        // As first saved and with each option swapped, one marked with its version and one, as older lists are, without.
        for (const turn of [0, 1, 2]) {
          const pick = { entryId, vs: variant(held, was, { ...rest, models, options }, turn) }
          add(`${version}/${entryId}/${turn}`, [detachment], STRIKE_FORCE, [turn % 2 ? pick : { ...pick, rulesVersion: version }])
        }
      }
    }

    // Two Detachments, which a list pays for out of its size's budget, and a unit of another book.
    const [own] = units
    const ally = books[(at + 1) % books.length]!
    const [allied] = vsOnlyUnitsIn(loaded, ally)
    for (const [index, detachment] of detachments.entries()) {
      const vs = own && first(own, detachment)
      if (!vs) continue
      for (const limit of [1000, STRIKE_FORCE])
        add(`detachments/${detachment}/${limit}`, [detachment, detachments[(index + 1) % detachments.length]!], limit, [
          { entryId: own, vs },
        ])
      const theirs = allied && vsFirstPickOf(loaded, { catalogueId: ally, detachmentIds: [] }, allied.entryId)
      if (theirs)
        add(`ally/${detachment}`, [detachment], STRIKE_FORCE, [
          { entryId: own, vs },
          { entryId: allied.entryId, catalogueId: ally, vs: theirs },
        ])
    }

    // Each unit that can hold one of a Detachment's Enhancements or Upgrades, beside two others holding its next ones, at the size
    // that counts them itself and at one VS Data counts for.
    for (const detachment of detachments) {
      const bearers = units.flatMap((entryId) => {
        const vs = first(entryId, detachment)
        const unit = vsUnitIdOf(loaded, book, entryId)
        const vsDetachment = loaded.vsRoster?.detachments[detachment]
        if (!vs || !unit || !vsDetachment) return []
        const size = Object.values(vs.models).reduce((total, count) => total + count, 0)
        const roster = { faction: loaded.vsRoster?.books[book] ?? '', detachments: [vsDetachment] }
        const held = vsUnitChoices(definitions, { unit, size, ...vs }, { roster }).filter(
          ({ key }) => key === VS_ENHANCEMENT || key === VS_UPGRADE,
        )
        const offered = held.flatMap(({ options }) => options.map(({ id }) => id)).filter(Boolean)
        return offered.length ? [{ entryId, vs, offered }] : []
      })
      for (const [index, bearer] of bearers.entries()) {
        const taken = new Set<string>()
        const picks = [bearer, ...[1, 2].map((next) => bearers[(index + next) % bearers.length]!)].flatMap(({ entryId, vs, offered }) => {
          const enhancement = offered.find((id) => !taken.has(id))
          if (!enhancement) return []
          taken.add(enhancement)
          return [{ entryId, vs: { ...vs, enhancement } }]
        })
        add(`enhancements/${detachment}/${bearer.entryId}`, [detachment], index % 3 ? KOTC : STRIKE_FORCE, picks)
      }
    }
  }
  // Comparing nothing would pass whatever changed.
  for (const kind of ['/unit/', '/enhancements/'])
    if (!lists.some(({ id }) => id.includes(kind))) throw new Error(`No ${kind} list was generated`)
  return lists
}

const read = <T>(file: string) => JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) as T
const [command, ...files] = process.argv.slice(2)
if (command === 'compare') {
  const [base, head] = files.map((file) => read<Record<string, unknown>>(file))
  const changed = Object.keys(head!).filter((id) => !isDeepStrictEqual(base![id], head![id]))
  for (const id of changed.slice(0, 5)) console.log(`${id}\n  base ${JSON.stringify(base![id])}\n  head ${JSON.stringify(head![id])}`)
  if (changed.length) {
    console.log(
      `::error file=src/server/pricingFingerprint.ts::${changed.length} of ${Object.keys(head!).length} generated lists price or are judged differently than on the base, so stored prices would keep the old result. Bump ASSESSMENT_VERSION.`,
    )
    process.exitCode = 1
  } else console.log(`${Object.keys(head!).length} generated lists price and are judged as on the base`)
} else {
  const directory = catalogueDataDirectory()
  const { catalogue, rules } = loadSnapshot(directory)
  if (command === 'lists') fs.writeFileSync(path.resolve(files[0]!), JSON.stringify(generatedLists(catalogue, directory)))
  else if (command === 'price') {
    const editions = catalogueEditionLoaders(
      directory,
      () => catalogue,
      () => rules,
    )
    const stored = read<List[]>(files[0]!).map((list) => {
      const input = savedRosterPriceInput(list)
      const priced = calculateRosterAssessment(input, editions.catalogueFor(list.catalogueId), editions.rulesFor(list.catalogueId))
      const { points, verdict, fielded } = rosterAssessment(list, priced)
      return [list.id, { points, problem: verdict.problem, fielded }]
    })
    fs.writeFileSync(path.resolve(files[1]!), JSON.stringify(Object.fromEntries(stored)))
  } else throw new Error('usage: checkAssessmentVersion.ts lists <file> | price <lists> <out> | compare <base> <head>')
}
