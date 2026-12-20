import type { CanonicalDetachment } from '../contracts/catalogue'
import { rulesNamed } from './catalogueRules'
import { routeSlug } from '../core/slug'
import { sameRuleName } from './catalogueDescriptions'
import { vsDetachmentRules } from './catalogue'
import { enhancementBearerOf, vsDetachmentRecord, withVsDetachmentRecord } from './detachmentRecords'
import type { LoadedCatalogue } from './catalogueIndex'
import { type LoadedRules, rulesFaction } from './rules'
import { detachmentDispositions, detachmentNamed } from './factionReferences'
import { vsMfmDetachment } from './vsDataPoints'
import { pointsAt } from '../core/vsDataPoints'
import { vsDefinitionsOf } from './vsDataBuild'
import { compareText } from '../core/text'
import { reminderSuggestionOf } from './datasheetDescriptions'
import { vsRecordFactsOf } from './vsDataLegality'
import { outsideArmyFaction } from './vsDataOffers'
import { VS_DATA_ATTRIBUTION } from './vsData'
import { bookNameIn } from './factionNames'

export function detachmentReference(loaded: LoadedCatalogue, rules: LoadedRules, catalogueId: string, detachmentSlug: string) {
  // A Detachment's page sits under a book the rules version lists, as a catalogue with no BSData books lists VS Data's.
  const bookName = bookNameIn(loaded, catalogueId)
  if (!bookName) return null
  const option = loaded.detachments.get(catalogueId)?.options.find((candidate) => routeSlug(candidate.name) === detachmentSlug)
  if (!option) return null
  const rulesId = rulesFaction(rules, routeSlug(bookName))
  const detail = detachmentNamed(rules.detachmentDetails.get(rulesId), option.name)
  const record = vsDetachmentRecord(loaded, rules, option.id)
  // Which rules, Enhancements and Upgrades the Detachment has, and their names, is its VS Data record's alone: each shows
  // its record's summary, never a card's or the catalogue's words. Its Stratagems are the release's typed cards
  // (`loadRules`), which the record orders and completes.
  const listed = withVsDetachmentRecord(
    {
      rules: [] as CanonicalDetachment['rules'],
      enhancements: [] as CanonicalDetachment['enhancements'],
      upgrades: [] as CanonicalDetachment['upgrades'],
      stratagems: detail?.stratagems ?? [],
    },
    record,
  )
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
  // Each Enhancement and Upgrade shows its record's summary (`vsDataId`), so it carries no words of its own.
  const enhancements: CanonicalDetachment['enhancements'] = listed.enhancements
    .map((enhancement) => ({
      name: enhancement.name,
      points: pointsOf(enhancement),
      description: null,
      ...vsDataIdOf(enhancement.vsDataId),
      ...enhancementBearerOf(loaded, enhancement.vsDataId),
    }))
    .toSorted((left, right) => left.name.localeCompare(right.name))
  const upgrades = listed.upgrades.map((upgrade) => ({
    name: upgrade.name,
    points: pointsOf(upgrade),
    description: null,
    ...vsDataIdOf(upgrade.vsDataId),
  }))
  const stratagems = listed.stratagems.toSorted((left, right) => compareText(left.name, right.name))
  const vsDataId = loaded.vsRoster?.detachments[option.id]
  const vsRules = vsDetachmentRules(loaded, catalogueId, option.id)
  // A rule VS Data holds under another Army Faction than the book's does nothing in its lists, so it suggests no alert: its
  // empty suggestion keeps the alert editor from guessing one.
  const outside = (record?.rules ?? []).filter((rule) => !vsRules?.some(({ id }) => id === rule.id))
  return {
    ...detail,
    name: option.name,
    ...(vsDataId ? { vsDataId } : {}),
    points: vsMfmDetachment(loaded.vsPoints, option.id)?.dp ?? null,
    dispositions: detachmentDispositions(loaded, detail, option).map((disposition) => rules.dispositions?.get(disposition) ?? disposition),
    // An alert for a rule suggests when the rule's VS Data record says it acts (`reminderSuggestionOf`). A record the
    // Detachment's VS Data rules miss still reads its own facts.
    rules: listed.rules.map((rule) => {
      const sameRule = (candidate: { id: string; name: string }) =>
        rule.vsDataId ? rule.vsDataId === candidate.id : sameRuleName(rule.name, candidate.name)
      const vsFacts = vsRules?.find(sameRule)?.facts ?? (rule.vsDataId ? vsRecordFactsOf(loaded, `ability:${rule.vsDataId}`) : undefined)
      // A record the Detachment's rules miss can still hold its rule under another Army Faction.
      if (outside.some(sameRule) || outsideArmyFaction(loaded, catalogueId, vsFacts)) return { ...rule, reminder: { timings: [] } }
      const reminder = reminderSuggestionOf(loaded, null, vsFacts)
      return reminder ? { ...rule, reminder } : rule
    }),
    enhancements,
    upgrades,
    stratagems,
    // A rule, Stratagem, Enhancement or Upgrade names the rules its VS Data record references.
    keywordRules: rulesNamed(loaded, [
      ...[
        ...listed.rules.map((rule) => rule.vsDataId),
        ...listed.enhancements.map((special) => special.vsDataId),
        ...listed.upgrades.map((special) => special.vsDataId),
        ...stratagems.map(({ id }) => id),
      ].flatMap((recordId) => (recordId ? (vsRecordFactsOf(loaded, `ability:${recordId}`)?.references ?? []) : [])),
    ]),
    // Everything its page lists is VS Data's, by its record or its rules version's release (`loadRules`), and no card's; the
    // Detachment itself is BSData's option only where the book is one of BSData's.
    attribution: [
      ...(detail || record ? [VS_DATA_ATTRIBUTION] : []),
      ...(loaded.index.catalogues.has(catalogueId) ? [BSDATA_ATTRIBUTION] : []),
    ].join('. '),
  }
}

const BSDATA_ATTRIBUTION = 'Catalogue data from BSData/wh40k-11e'

const vsDataIdOf = (vsDataId: string | undefined): { vsDataId?: string } => (vsDataId ? { vsDataId } : {})
