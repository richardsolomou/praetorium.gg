import type { CanonicalDetachment } from '../contracts/catalogue'
import { rulesNamed } from './catalogueRules'
import { referencesIn } from './textFacts'
import { routeSlug } from '../core/slug'
import { catalogueDetachmentRules, describedEnhancements, detachmentCatalogueDetail, sameRuleName } from './catalogueDescriptions'
import { vsDetachmentRules } from './catalogue'
import { enhancementBearerOf, vsDetachmentRecord, withVsDetachmentRecord } from './detachmentRecords'
import { DATACARDS_ATTRIBUTION, descriptionKey } from './datacards'
import type { LoadedCatalogue } from './catalogueIndex'
import { type LoadedRules, rulesFaction } from './rules'
import { detachmentDispositions, detachmentNamed } from './factionReferences'
import { vsMfmDetachment } from './vsDataPoints'
import { pointsAt } from '../core/vsDataPoints'
import { vsDefinitionsOf } from './vsDataBuild'
import { enhancementKey } from './mfm'
import { compareText } from '../core/text'
import { factionContentOf } from './factionNames'
import { reminderSuggestionOf } from './datasheetDescriptions'
import { vsRecordFactsOf } from './vsDataLegality'
import { outsideArmyFaction } from './vsDataOffers'

export function detachmentReference(loaded: LoadedCatalogue, rules: LoadedRules, catalogueId: string, detachmentSlug: string) {
  const faction = loaded.index.catalogues.get(catalogueId)
  if (!faction) return null
  const option = loaded.detachments.get(catalogueId)?.options.find((candidate) => routeSlug(candidate.name) === detachmentSlug)
  if (!option) return null
  const rulesId = rulesFaction(rules, routeSlug(faction.name))
  const detail = detachmentNamed(rules.detachmentDetails.get(rulesId), option.name)
  const attribution = factionContentOf(loaded, faction.name)?.attribution
  const record = vsDetachmentRecord(loaded, rules, option.id)
  // Which rules, Enhancements, Upgrades and Stratagems the Detachment has is its VS Data record's; a card lends a row its
  // text and type, and a card the record does not list stays (`withVsDetachmentRecord`). A rule's text is the catalogue's,
  // where it prints the rule, with its BSData id, by which VS Data's alias names its record.
  const ruleCards: { name: string; description: string | null; vsDataId?: string; bsdataId?: string }[] = catalogueDetachmentRules(
    detachmentCatalogueDetail(loaded, catalogueId, option.id, [])?.rules ?? [],
    detail?.absentRules,
  )
  const listed = withVsDetachmentRecord(
    {
      rules: ruleCards,
      enhancements: detail?.enhancements ?? [],
      upgrades: detail?.upgrades ?? [],
      stratagems: detail?.stratagems ?? [],
    },
    record,
  )
  const { catalogue: catalogueDetail, described } = describedEnhancements(loaded, catalogueId, option, listed)
  // An Enhancement or Upgrade costs what VS Data prices it at, by its VS Data id: as the builder offers it, else, for one no
  // catalogue option offers, as VS Data's points price its record. One VS Data does not price has no points to show.
  const priced = vsMfmDetachment(loaded.vsPoints, option.id)?.enhancements ?? []
  const definitions = vsDefinitionsOf(loaded)
  const vsFaction = record && definitions?.get('detachment', record.vsDataId)?.data.faction
  const recordPoints = (enhancement: string) => {
    const found =
      record && vsFaction && definitions
        ? pointsAt(definitions.points, { kind: 'enhancement', faction: vsFaction, detachment: record.vsDataId, enhancement })
        : null
    return found?.ok ? found.points : null
  }
  const pointsOf = ({ vsDataId: id }: { vsDataId?: string }) =>
    id === undefined ? null : (priced.find((entry) => entry.id === id)?.points ?? recordPoints(id))
  // An Enhancement or Upgrade VS Data keeps a record of shows that record's summary and links the rules its record
  // references, never a card's or the catalogue's words; only one the record does not list keeps them.
  const wordsOf = (special: { name: string; vsDataId?: string }) =>
    special.vsDataId ? null : (described.get(descriptionKey(option.name, special.name)) ?? null)
  const enhancements: CanonicalDetachment['enhancements'] = [
    ...listed.enhancements.map((enhancement) => ({
      name: enhancement.name,
      points: pointsOf(enhancement),
      description: wordsOf(enhancement),
      ...vsDataIdOf(enhancement.vsDataId),
      ...enhancementBearerOf(loaded, enhancement.vsDataId),
    })),
    ...(catalogueDetail?.forcedEnhancements.filter(
      (forced) => !listed.enhancements.some((enhancement) => enhancementKey(enhancement.name) === enhancementKey(forced.name)),
    ) ?? []),
  ].toSorted((left, right) => left.name.localeCompare(right.name))
  const upgrades = listed.upgrades.map((upgrade) => ({
    name: upgrade.name,
    points: pointsOf(upgrade),
    description: upgrade.vsDataId ? null : upgradeDescription(wordsOf(upgrade), upgrade.description),
    ...vsDataIdOf(upgrade.vsDataId),
  }))
  const stratagems = listed.stratagems.toSorted((left, right) => compareText(left.name, right.name))
  const sourceAttribution = attribution ? '' : 'Catalogue data from BSData/wh40k-11e'
  const vsDataId = loaded.vsRoster?.detachments[option.id]
  const vsRules = vsDetachmentRules(loaded, catalogueId, option.id)
  // A rule VS Data holds under another Army Faction than the book's does nothing in its lists, so it suggests no alert,
  // from its record or from its card's words: its empty suggestion keeps the alert editor from reading the words.
  const outside = (record?.rules ?? []).filter((rule) => !vsRules?.some(({ id }) => id === rule.id))
  return {
    ...detail,
    name: option.name,
    ...(vsDataId ? { vsDataId } : {}),
    points: vsMfmDetachment(loaded.vsPoints, option.id)?.dp ?? null,
    dispositions: detachmentDispositions(loaded, detail, option).map((disposition) => rules.dispositions?.get(disposition) ?? disposition),
    // An alert for a rule suggests when the rule's VS Data record says it acts, else when its card's words do
    // (`reminderSuggestionOf`). A card naming a record the Detachment's VS Data rules miss still reads that record.
    rules: listed.rules.map((rule) => {
      const sameRule = (candidate: { id: string; name: string }) =>
        rule.vsDataId ? rule.vsDataId === candidate.id : sameRuleName(rule.name, candidate.name)
      const vsFacts = vsRules?.find(sameRule)?.facts ?? (rule.vsDataId ? vsRecordFactsOf(loaded, `ability:${rule.vsDataId}`) : undefined)
      // A card's record the Detachment's rules miss can still hold its rule under another Army Faction.
      if (outside.some(sameRule) || outsideArmyFaction(loaded, catalogueId, vsFacts)) return { ...rule, reminder: { timings: [] } }
      const reminder = reminderSuggestionOf(loaded, rule.description, vsFacts)
      return reminder ? { ...rule, reminder } : rule
    }),
    enhancements,
    upgrades,
    stratagems,
    // A Stratagem, Enhancement or Upgrade names the rules its VS Data record references; the cards' words name the rest.
    keywordRules: rulesNamed(loaded, [
      ...referencesIn(
        [
          ...listed.rules.map((rule) => rule.description),
          ...enhancements.map((enhancement) => enhancement.description),
          ...upgrades.map((upgrade) => upgrade.description),
        ],
        loaded.index.textFacts,
      ),
      ...[
        ...listed.enhancements.map((special) => special.vsDataId),
        ...listed.upgrades.map((special) => special.vsDataId),
        ...stratagems.map(({ id }) => id),
      ].flatMap((recordId) => (recordId ? (vsRecordFactsOf(loaded, `ability:${recordId}`)?.references ?? []) : [])),
    ]),
    attribution: detail ? [attribution ?? DATACARDS_ATTRIBUTION, sourceAttribution].filter(Boolean).join('. ') : sourceAttribution,
  }
}

function upgradeDescription(catalogue: string | null, card: string | null) {
  if (!catalogue) return card
  const eligibility = card?.match(/^(.+?\b(?:unit|model) only)\.(?:\s|$)/i)?.[1]
  if (!eligibility || /\b(?:unit|model) only\./i.test(catalogue)) return catalogue
  return `${eligibility}. ${catalogue}`
}

const vsDataIdOf = (vsDataId: string | undefined): { vsDataId?: string } => (vsDataId ? { vsDataId } : {})
