import { useContext, type ComponentProps, type ReactNode } from 'react'
import type { Datasheet } from '../../core/datasheet'
import { printedKeyword } from '../../core/printedKeyword'
import { ruleReferenceMatches } from '../../core/ruleReference'
import { RuleSummarySkeleton, RuleSummaryText } from './RuleSummaryText'
import { DatasheetUnit, useDatasheetAbilitySummary, useVsDataSummaryRead } from './UnitFromVsData'
import { useAbilitySummary, useKeywordSummary, useProfileKeywords, useUnitKeywordRecord } from '../ruleSummaries'
import { HoverTooltip } from './HoverTooltip'

/** A rule a keyword names, with the VS Data army or Detachment rule record of that name where the glossary knows one. */
export type KeywordRule = { name: string; description: string; vsDataId?: string }
/** A VS Data ability by its id, read in the rules version `catalogueId` is of. */
export type KeywordRecord = { catalogueId: string; id: string }
export const KEYWORD_TAG_CLASS =
  'chip inline-flex min-h-6 items-center justify-center border-parchment/50 bg-parchment/10 py-0.5 leading-none text-parchment'
/** A chip for what something else in the list gives the unit, as a leader's ability or a wargear's keyword. */
export const GRANTED_TAG_CLASS =
  'chip inline-flex min-h-6 items-center justify-center border-info/50 bg-info/10 py-0.5 leading-none !text-info hover:!text-bone'
/** The unit's own ability that grants a keyword, by its name and BSData id, whose rule the keyword's tooltip reads. */
export type GrantingAbility = { name: string; abilityId?: string }

/** A granted ability's name with the asterisk its condition gives it. */
export const conditionalName = (name: string, condition: string | undefined) => (condition ? `${name.replace(/\*$/, '')}*` : name)

export function Keyword({
  name,
  rules,
  className = '',
  note,
  condition,
  grantSource,
  highlightNote = true,
  custom = false,
  summaryKey,
  record,
  grantRecord,
  abilityId,
  grantedBy,
}: {
  name: string
  rules: KeywordRule[]
  className?: string
  /**
   * The VS Data weapon or core ability the keyword is, by `kind:id` (`keywordRecordKey`, `abilityRecordKey`), whose
   * summary its tooltip reads exactly, with no printed rule needed; absent or null where it is no such record.
   */
  summaryKey?: string | null
  /** What put this keyword here, when something in the list did rather than the datasheet. */
  note?: string
  /** When a granted ability holds, which an asterisk on its name stands for. */
  condition?: string
  /** The datasheet ability that grants this conditional keyword. */
  grantSource?: string
  /** Whether an added rule uses the stronger derived-value colour. */
  highlightNote?: boolean
  /** Whether its player's customisation alone put it here, which reads in the customised colour. */
  custom?: boolean
  /** The VS Data ability the keyword is, as a faction ability VS Data gives the unit, whose summary its tooltip reads. */
  record?: KeywordRecord
  /** The VS Data ability a Detachment's grant links the keyword to, read where no weapon or core ability has its name. */
  grantRecord?: KeywordRecord
  /** The datasheet ability's BSData id, which VS Data's aliases tie to its record (`useDatasheetAbilitySummary`). */
  abilityId?: string
  /** The unit's ability granting the keyword, as a Marker Drone grants MARKERLIGHT, read where the keyword has no rule. */
  grantedBy?: GrantingAbility
}) {
  const shown = conditionalName(name, condition)
  const rule = matchingRule(referenceName(name, condition), rules)
  if (!rule && !note && !condition && !summaryKey && !record) return <span className={className}>{name}</span>

  return (
    <HoverTooltip
      className={`${className} ${note && highlightNote ? `font-semibold ${custom ? 'text-custom' : 'text-info'}` : 'text-parchment'} hover:text-bone`}
      title={rule?.name ?? shown}
      body={
        <KeywordExplanation
          name={name}
          rules={rules}
          note={note}
          condition={condition}
          grantSource={grantSource}
          summaryKey={summaryKey}
          record={record}
          grantRecord={grantRecord}
          abilityId={abilityId}
          grantedBy={grantedBy}
        />
      }
      note={note}
    >
      {shown}
    </HoverTooltip>
  )
}

const referenceName = (name: string, condition: string | undefined) => (condition ? name.replace(/\*$/, '') : name)

// A faction keyword VS Data prints as `Faction: Anathema Psykana` reads the rule named for the faction alone, as the
// datasheet links it.
const matchingRule = (reference: string, rules: KeywordRule[]) =>
  rules
    .filter(
      (candidate) =>
        ruleReferenceMatches(reference, candidate.name) || ruleReferenceMatches(reference.replace(/^Faction: /, ''), candidate.name),
    )
    .toSorted((left, right) => right.name.length - left.name.length)[0]

/** What a keyword's tooltip explains: when a granted ability holds, then its rule. */
export function KeywordExplanation({
  name,
  rules,
  note,
  condition,
  grantSource,
  summaryKey,
  record,
  grantRecord,
  abilityId,
  grantedBy,
}: {
  name: string
  rules: KeywordRule[]
  note?: string
  condition?: string
  grantSource?: string
  /** The VS Data record the keyword is, as `Keyword` takes it. */
  summaryKey?: string | null
  /** The VS Data ability the keyword is, by its id, as `Keyword` takes it. */
  record?: KeywordRecord
  /** The VS Data ability a grant links the keyword to, as `Keyword` takes it. */
  grantRecord?: KeywordRecord
  /** The datasheet ability's BSData id, as `Keyword` takes it. */
  abilityId?: string
  /** The unit's ability granting the keyword, as `Keyword` takes it. */
  grantedBy?: GrantingAbility
}) {
  // Only expand the catalogue's source-only condition. Other conditions can describe a specific attack or loadout choice.
  const grant = useDatasheetAbilitySummary(grantSource && condition === `while ${grantSource} applies` ? grantSource : undefined)
  // A keyword VS Data's ability answers to, or one something else in the list grants, has no text, so its summary is found
  // by its record, or failing one by name.
  const reference = referenceName(name, condition)
  const matched = matchingRule(reference, rules)
  const explained = matched ?? (note || summaryKey || record ? { name: reference, description: '' } : null)
  if (!condition && !explained) return null
  const className = condition ? 'mt-1.5 text-xs' : 'mt-0 text-xs'
  return (
    <>
      {grant ? (
        <RuleSummaryText summary={grant} className="mt-0 text-xs" abilities={false} links={false} />
      ) : condition ? (
        <p className="text-xs">* Only {condition}.</p>
      ) : null}
      {summaryKey ? (
        <KeyedRuleSummary summaryKey={summaryKey} className={className} />
      ) : record ? (
        <RecordRuleSummary record={record} className={className} />
      ) : grantedBy && !matched ? (
        <GrantingRuleSummary grantedBy={grantedBy} className={className} />
      ) : explained ? (
        <KeywordRuleSummary rule={explained} className={className} grantRecord={grantRecord} abilityId={abilityId} />
      ) : null}
    </>
  )
}

/** A granted keyword's rule as the unit's ability granting it states it, as a Marker Drone's MARKERLIGHT, which has none of its own. */
function GrantingRuleSummary({ grantedBy, className }: { grantedBy: GrantingAbility; className: string }) {
  const summary = useDatasheetAbilitySummary(grantedBy.name, grantedBy.abilityId)
  if (summary === undefined) return <RuleSummarySkeleton className={className} />
  return summary ? <RuleSummaryText summary={summary} className={className} abilities={false} /> : null
}

/** A keyword's rule by the VS Data ability it is, by its id in its rules version; else `fallback`. */
function RecordRuleSummary({ record, className, fallback = null }: { record: KeywordRecord; className: string; fallback?: ReactNode }) {
  const read = useVsDataSummaryRead(record.catalogueId, record.id)
  if (read === undefined) return <RuleSummarySkeleton className={className} />
  return read && read !== 'failed' ? <RuleSummaryText summary={read} className={className} abilities={false} /> : fallback
}

/** A keyword's rule by the VS Data record it is, read exactly, with no name matched. */
function KeyedRuleSummary({ summaryKey, className }: { summaryKey: string; className: string }) {
  const summary = useAbilitySummary({ key: summaryKey })
  if (summary === undefined) return <RuleSummarySkeleton className={className} />
  return summary ? <RuleSummaryText summary={summary} className={className} abilities={false} /> : null
}

/**
 * A keyword's rule, where the keyword itself is no VS Data record it was given: VS Data's weapon or core ability of its
 * name; else the army or Detachment rule record the glossary names for it, else the one a grant links it to, as Cursed
 * Legion's Strategic Commander; else the ability of that name of the datasheet around it or its faction, as a faction
 * ability chip names one (`useDatasheetAbilitySummary`), by its BSData id first where it has one, as a Dark Angels
 * datasheet's Transhuman Strategist is the Space Marines record; and else the core rule of that name.
 */
function KeywordRuleSummary({
  rule,
  className,
  grantRecord,
  abilityId,
}: {
  rule: KeywordRule
  className: string
  grantRecord?: KeywordRecord
  abilityId?: string
}) {
  // VS Data's weapon or core ability of the keyword's name comes first, as an owner can print the same rule in other words;
  // then the army or Detachment rule record the glossary names, read in the rules version of the datasheet around it.
  const keyword = useKeywordSummary(rule.name)
  // Outside a datasheet, as a Stratagem's glossary, only a rule with no words of its own reads it, in the current version.
  const catalogueId = useContext(DatasheetUnit)?.split('#', 1)[0]
  const record = rule.vsDataId && (catalogueId || !rule.description) ? { catalogueId: catalogueId ?? '', id: rule.vsDataId } : grantRecord
  const asked = keyword === null && !record
  const own = useDatasheetAbilitySummary(asked && rule.description ? rule.name : undefined, abilityId)
  const named = useAbilitySummary(asked && own === null ? { name: rule.name } : null)
  if (keyword === null && record) {
    // A rules version with no summary for the glossary's record reads the rule as it would without one, as by its words.
    const unrecorded = rule.vsDataId ? (
      <KeywordRuleSummary
        rule={{ name: rule.name, description: rule.description }}
        className={className}
        grantRecord={grantRecord}
        abilityId={abilityId}
      />
    ) : null
    return <RecordRuleSummary record={record} className={className} fallback={unrecorded} />
  }
  if (keyword === undefined || own === undefined || named === undefined) return <RuleSummarySkeleton className={className} />
  const shown = keyword ?? own ?? named
  return shown ? <RuleSummaryText summary={shown} className={className} abilities={false} /> : null
}

const nothingAdded: string[] = []

export function KeywordList({
  value,
  rules,
  className,
  added = nothingAdded,
  note,
  custom,
}: {
  value: string
  rules: KeywordRule[]
  className?: string
  /** The keywords in `value` that were not on the printed profile. */
  added?: readonly string[]
  /** What added them, said once and shown on each. */
  note?: string
  /** Whether the player's customisation alone added them (`Keyword`). */
  custom?: boolean
}) {
  // Each keyword reads its VS Data record by key once the abilities are answered (`useProfileKeywords`).
  return useProfileKeywords(value).map(({ key, label }, index) => (
    <span key={label}>
      {index ? ', ' : null}
      <Keyword
        name={label}
        rules={rules}
        className={className}
        note={added.includes(label) ? note : undefined}
        custom={custom}
        summaryKey={key}
      />
    </span>
  ))
}

/** A datasheet's keywords, split into every model's and those only some models have. */
export function UnitKeywords({
  sheet,
  heading,
  ...props
}: {
  sheet: Pick<Datasheet, 'keywords' | 'modelKeywords' | 'grantedKeywords' | 'keywordRules' | 'abilities'>
  /** A heading the chips flow beside, in the first row, rather than under. */
  heading?: ReactNode
} & ComponentProps<'div'>) {
  const groups = sheet.modelKeywords ?? []
  // A keyword the unit's selections or wargear give it shows as a granted ability does: the granted chip, naming what adds
  // it, with that ability's rule, as a keyword such as MARKERLIGHT has no rule of its own.
  const granted = new Map(
    (sheet.grantedKeywords ?? []).map(({ keyword, sources }) => {
      const source = sheet.abilities.find((ability) => sources.includes(ability.name))
      const grantedBy = source ? { name: source.name, abilityId: source.id } : undefined
      return [keyword.toUpperCase(), { note: `Added by ${sources.join(', ')}`, grantedBy }]
    }),
  )
  // A core keyword VS Data explains, as MOBILE, reads that record before the rule granting it, here and on a reference page.
  const recordOf = useUnitKeywordRecord()
  const tags = (keywords: readonly string[]) =>
    keywords.map((keyword) => {
      const grant = granted.get(keyword.toUpperCase())
      return (
        <Keyword
          key={keyword}
          name={printedKeyword(keyword)}
          rules={sheet.keywordRules}
          className={grant ? GRANTED_TAG_CLASS : KEYWORD_TAG_CLASS}
          note={grant?.note}
          highlightNote={false}
          grantedBy={grant?.grantedBy}
          summaryKey={recordOf(keyword)}
        />
      )
    })
  if (!groups.length) {
    return (
      <div {...props} className={`flex flex-wrap items-center gap-1 ${props.className ?? ''}`}>
        {heading}
        {tags(sheet.keywords)}
      </div>
    )
  }
  const modelOnly = new Set(groups.flatMap((group) => group.keywords))
  const rows = [
    { label: 'All models', keywords: sheet.keywords.filter((keyword) => !modelOnly.has(keyword)) },
    ...groups.map((group) => ({ label: group.models.join(', '), keywords: group.keywords })),
  ]
  return (
    <div {...props} className={`space-y-1.5 ${props.className ?? ''}`}>
      {rows.map((row, index) => (
        <div key={row.label} className="flex flex-wrap items-center gap-1">
          {index === 0 ? heading : null}
          <span className="eyebrow mr-1 text-dim">{row.label}</span>
          {tags(row.keywords)}
        </div>
      ))}
    </div>
  )
}

/** The same split as plain text, for print. */
export function unitKeywordsText(sheet: Pick<Datasheet, 'keywords' | 'modelKeywords'>): string {
  const groups = sheet.modelKeywords ?? []
  if (!groups.length) return sheet.keywords.join(', ')
  const modelOnly = new Set(groups.flatMap((group) => group.keywords))
  return [
    `All models: ${sheet.keywords.filter((keyword) => !modelOnly.has(keyword)).join(', ')}`,
    ...groups.map((group) => `${group.models.join(', ')}: ${group.keywords.join(', ')}`),
  ].join('; ')
}
