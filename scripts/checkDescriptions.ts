import { baselineShortfall } from './lib/baselines'
import { detachmentCatalogueDetail } from '../src/shared/catalogueDescriptions'
import { vsDetachmentRules } from '../src/shared/catalogue'
import { routeSlug } from '../src/core/slug'
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'

/** Add `--details` to print every missing item as faction | detachment | name. */
const { catalogue, rules } = loadSnapshotWithRules(catalogueDataDirectory())

const detachments = Array.from(rules.detachmentDetails, ([faction, details]) =>
  Array.from(details.values(), (detail) => {
    const options = Array.from(catalogue.index.catalogues.values()).flatMap((book) =>
      routeSlug(book.name) === faction
        ? (catalogue.detachments.get(book.id)?.options.filter((option) => routeSlug(option.name) === routeSlug(detail.name)) ?? []).map(
            (option) => ({
              book,
              option,
            }),
          )
        : [],
    )
    const catalogueDetails = options.flatMap(({ book, option }) => {
      const found = detachmentCatalogueDetail(
        catalogue,
        book.id,
        option.id,
        [...detail.enhancements, ...detail.upgrades].map((enhancement) => enhancement.name),
      )
      return found ? [found] : []
    })
    // A Detachment's rules are its VS Data record's, each with its summary, and the catalogue's, with their words.
    const vsRules = options.some(({ book, option }) => vsDetachmentRules(catalogue, book.id, option.id)?.length)
    return { faction, detail, catalogueDetails, vsRules }
  }),
).flat()
const missing = {
  detachmentRules: detachments.filter(
    ({ vsRules, catalogueDetails }) => !vsRules && !catalogueDetails.some((candidate) => candidate.rules.some((rule) => rule.description)),
  ),
  enhancements: detachments.flatMap(({ faction, detail, catalogueDetails }) =>
    [...detail.enhancements, ...detail.upgrades]
      .filter(
        (enhancement) =>
          !enhancement.description &&
          !catalogueDetails.some((candidate) =>
            candidate.enhancements.some(
              (found) => found.name.toLocaleLowerCase() === enhancement.name.toLocaleLowerCase() && found.description,
            ),
          ),
      )
      .map((enhancement) => ({ faction, detachment: detail.name, name: enhancement.name })),
  ),
  stratagems: detachments.flatMap(({ faction, detail }) =>
    detail.stratagems
      .filter((stratagem) => !stratagem.description)
      .map((stratagem) => ({ faction, detachment: detail.name, name: stratagem.name })),
  ),
}

console.log(`detachment rules without descriptions: ${missing.detachmentRules.length}`)
console.log(`enhancements without descriptions: ${missing.enhancements.length}`)
console.log(`stratagems without descriptions: ${missing.stratagems.length}`)

if (process.argv.includes('--details')) {
  const print = (heading: string, entries: readonly { faction: string; detachment: string; name: string }[]) => {
    console.log(`\n${heading}`)
    for (const entry of entries) console.log(`${entry.faction} | ${entry.detachment} | ${entry.name}`)
  }
  print(
    'Detachment rules',
    missing.detachmentRules.map(({ faction, detail }) => ({ faction, detachment: detail.name, name: 'Detachment rule' })),
  )
  print('Enhancements', missing.enhancements)
  print('Stratagems', missing.stratagems)
}

if (missing.detachmentRules.length || missing.enhancements.length || missing.stratagems.length) {
  baselineShortfall('description coverage fell below the pinned catalogue baseline')
}

for (const name of ['Hand of the Dynasty', 'Skyshroud Spearhead', 'The Phaeron’s Armoury']) {
  if (
    missing.detachmentRules.some(({ detail }) => detail.name === name) ||
    missing.enhancements.some((entry) => entry.detachment === name) ||
    missing.stratagems.some((entry) => entry.detachment === name)
  ) {
    baselineShortfall(`${name} is missing description data`)
  }
}
