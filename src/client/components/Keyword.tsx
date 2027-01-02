import { Fragment, useContext, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Datasheet } from '../../core/datasheet'
import { isFactionKeyword, keywordCapitals } from '../../core/printedKeyword'
import { ruleReferenceMatches } from '../../core/ruleReference'
import { RuleSummarySkeleton, RuleSummaryText } from './RuleSummaryText'
import { DatasheetUnit, useDatasheetAbilitySummary, useVsDataSummaryRead } from './UnitFromVsData'
import { useAbilitySummary, useKeywordSummary, useProfileKeywords, useUnitKeywordRecord } from '../ruleSummaries'
import { HoverTooltip } from './HoverTooltip'

/** `vsDataId` is the army or Detachment rule record of that name, where the glossary knows one. */
export type KeywordRule = { name: string; description: string; vsDataId?: string }
/** `catalogueId` picks the rules version. */
type KeywordRecord = { catalogueId: string; id: string }
export const KEYWORD_TAG_CLASS =
  'chip inline-flex min-h-6 items-center justify-center border-parchment/50 bg-parchment/10 py-0.5 leading-none text-parchment'
/** A keyword with no rule to open, so it doesn't look like the ones that have one. */
const PLAIN_TAG_CLASS = 'chip inline-flex min-h-6 items-center justify-center border-edge py-0.5 leading-none text-dim'
/** A chip for what something else in the list gives the unit, as a leader's ability does. */
export const GRANTED_TAG_CLASS =
  'chip inline-flex min-h-6 items-center justify-center border-info/50 bg-info/10 py-0.5 leading-none !text-info hover:!text-bone'
/** `abilityId` is the ability's BSData id. */
type GrantingAbility = { name: string; abilityId?: string }

export const conditionalName = (name: string, condition: string | undefined) => (condition ? `${name.replace(/\*$/, '')}*` : name)

export function Keyword({
  name,
  label,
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
  start,
  end,
}: {
  name: string
  /** What shows, where that isn't the name its rule is found by. */
  label?: string
  rules: KeywordRule[]
  className?: string
  /** A weapon or core ability's `kind:id` (`keywordRecordKey`, `abilityRecordKey`); null where it is no such record. */
  summaryKey?: string | null
  /** Set when something in the list gives the keyword rather than the datasheet. */
  note?: string
  /** When a granted ability holds, which an asterisk on its name stands for. */
  condition?: string
  grantSource?: string
  highlightNote?: boolean
  /** Set when the player's customisation alone put it here. */
  custom?: boolean
  /** A faction ability VS Data gives the unit. */
  record?: KeywordRecord
  /** A Detachment's grant, read where no weapon or core ability has its name. */
  grantRecord?: KeywordRecord
  /** The datasheet ability's BSData id, which VS Data's aliases tie to its record (`useDatasheetAbilitySummary`). */
  abilityId?: string
  /** As a Marker Drone grants MARKERLIGHT, read where the keyword has no rule. */
  grantedBy?: GrantingAbility
  /** Marks held to the first and last word, as a button beside them could wrap and leave them on a line alone. */
  start?: string
  end?: string
}) {
  const shown = conditionalName(label ?? name, condition)
  const rule = matchingRule(referenceName(name, condition), rules)
  if (!rule && !note && !condition && !summaryKey && !record)
    return (
      <span className={className === KEYWORD_TAG_CLASS ? PLAIN_TAG_CLASS : className}>
        <MarkedWords text={label ?? name} start={start} end={end} />
      </span>
    )

  return (
    <HoverTooltip
      className={`${className} ${note && highlightNote ? `font-semibold ${custom ? 'text-custom' : 'text-info'}` : 'text-parchment'} hover:text-bone`}
      title={label ? shown : (rule?.name ?? shown)}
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
      <MarkedWords text={shown} start={start} end={end} />
    </HoverTooltip>
  )
}

function MarkedWords({ text, start, end }: { text: string; start?: string; end?: string }) {
  if (!start && !end) return text
  // A block of its own is left out of the underline.
  const mark = (sign: string | undefined) =>
    sign ? (
      <span aria-hidden className="inline-block font-normal text-dim">
        {sign}
      </span>
    ) : null
  const words = text.split(' ')
  return words.map((word, at) => (
    // The words of one name keep their order, and two can read alike.
    // oxlint-disable-next-line react/no-array-index-key
    <Fragment key={at}>
      {at ? ' ' : null}
      <span className="whitespace-nowrap">
        {at ? null : mark(start)}
        {word}
        {at === words.length - 1 ? mark(end) : null}
      </span>
    </Fragment>
  ))
}

const referenceName = (name: string, condition: string | undefined) => (condition ? name.replace(/\*$/, '') : name)

// VS Data prints `Faction: Anathema Psykana` where the rule is named for the faction alone.
const matchingRule = (reference: string, rules: KeywordRule[]) =>
  rules
    .filter(
      (candidate) =>
        ruleReferenceMatches(reference, candidate.name) || ruleReferenceMatches(reference.replace(/^Faction: /, ''), candidate.name),
    )
    .toSorted((left, right) => right.name.length - left.name.length)[0]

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
  summaryKey?: string | null
  record?: KeywordRecord
  grantRecord?: KeywordRecord
  abilityId?: string
  grantedBy?: GrantingAbility
}) {
  // Other conditions can describe a specific attack or loadout choice, so only the source-only one expands.
  const grant = useDatasheetAbilitySummary(grantSource && condition === `while ${grantSource} applies` ? grantSource : undefined)
  // Record-backed and granted keywords have no text, so their summary is found by record, or failing one by name.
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

function GrantingRuleSummary({ grantedBy, className }: { grantedBy: GrantingAbility; className: string }) {
  const summary = useDatasheetAbilitySummary(grantedBy.name, grantedBy.abilityId)
  if (summary === undefined) return <RuleSummarySkeleton className={className} />
  return summary ? <RuleSummaryText summary={summary} className={className} abilities={false} /> : null
}

function RecordRuleSummary({ record, className, fallback = null }: { record: KeywordRecord; className: string; fallback?: ReactNode }) {
  const read = useVsDataSummaryRead(record.catalogueId, record.id)
  if (read === undefined) return <RuleSummarySkeleton className={className} />
  return read && read !== 'failed' ? <RuleSummaryText summary={read} className={className} abilities={false} /> : fallback
}

function KeyedRuleSummary({ summaryKey, className }: { summaryKey: string; className: string }) {
  const summary = useAbilitySummary({ key: summaryKey })
  if (summary === undefined) return <RuleSummarySkeleton className={className} />
  return summary ? <RuleSummaryText summary={summary} className={className} abilities={false} /> : null
}

/**
 * Precedence: VS Data's weapon or core ability of the name, the glossary's record, the granting record, the datasheet's
 * or faction's ability (by BSData id first), then the core rule.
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
  // VS Data's weapon or core ability comes first, as an owner can print the same rule in other words.
  const keyword = useKeywordSummary(rule.name)
  // Outside a datasheet, as in a Stratagem's glossary, only a rule with no words of its own reads its record, in the
  // current version.
  const catalogueId = useContext(DatasheetUnit)?.split('#', 1)[0]
  const record = rule.vsDataId && (catalogueId || !rule.description) ? { catalogueId: catalogueId ?? '', id: rule.vsDataId } : grantRecord
  const asked = keyword === null && !record
  const own = useDatasheetAbilitySummary(asked && rule.description ? rule.name : undefined, abilityId)
  const named = useAbilitySummary(asked && own === null ? { name: rule.name } : null)
  if (keyword === null && record) {
    // A rules version with no summary for the record reads the rule as it would without one.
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
  start,
  end,
}: {
  value: string
  rules: KeywordRule[]
  className?: string
  /** Keywords in `value` that were not on the printed profile. */
  added?: readonly string[]
  note?: string
  custom?: boolean
  /** What opens and closes the list. */
  start: string
  end: string
}) {
  return useProfileKeywords(value).map(({ key, label }, index, all) => (
    <Fragment key={label}>
      {index ? ' ' : null}
      {/* Whole on a line, but one longer than the line, as DEVASTATING WOUNDS: non-MONSTER/VEHICLE on a phone, wraps. */}
      <Keyword
        name={label}
        label={keywordCapitals(label)}
        rules={rules}
        className={cn('inline-block max-w-full', className)}
        note={added.includes(label) ? note : undefined}
        custom={custom}
        summaryKey={key}
        start={index ? undefined : start}
        end={index < all.length - 1 ? ',' : end}
      />
    </Fragment>
  ))
}

/** The unit's keywords and its faction's apart, as a printed datasheet's foot has them; beside each other where there is room. */
export function UnitKeywords({
  sheet,
  ...props
}: {
  sheet: Pick<Datasheet, 'keywords' | 'modelKeywords' | 'grantedKeywords' | 'keywordRules' | 'abilities'>
} & ComponentProps<'div'>) {
  // Shows the granting ability's rule, as a keyword such as MARKERLIGHT has none of its own.
  const granted = new Map(
    (sheet.grantedKeywords ?? []).map(({ keyword, sources }) => {
      const source = sheet.abilities.find((ability) => sources.includes(ability.name))
      const grantedBy = source ? { name: source.name, abilityId: source.id } : undefined
      return [keyword.toUpperCase(), { note: `Added by ${sources.join(', ')}`, grantedBy }]
    }),
  )
  // A core keyword VS Data explains, as MOBILE, reads that record before the rule granting it.
  const recordOf = useUnitKeywordRecord()
  const tags = (keywords: readonly string[]) =>
    keywords.map((keyword) => {
      const grant = granted.get(keyword.toUpperCase())
      return (
        <Keyword
          key={keyword}
          name={keyword}
          label={keywordCapitals(keyword)}
          rules={sheet.keywordRules}
          className={grant ? GRANTED_TAG_CLASS : KEYWORD_TAG_CLASS}
          note={grant?.note}
          highlightNote={false}
          grantedBy={grant?.grantedBy}
          summaryKey={recordOf(keyword)}
        />
      )
    })
  const { rows, faction } = keywordRows(sheet)
  return (
    <div {...props} className={cn('@container', props.className)}>
      <div className="grid gap-x-6 gap-y-3 @xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-1.5">
          <h3 className="eyebrow">Keywords</h3>
          {rows.map((row) => (
            <div key={row.label ?? ''} className="flex flex-wrap items-center gap-1">
              {row.label ? <span className="eyebrow mr-1">{row.label}</span> : null}
              {tags(row.keywords)}
            </div>
          ))}
        </div>
        {faction.length ? (
          <div className="space-y-1.5 @xl:border-l @xl:border-edge @xl:pl-6">
            <h3 className="eyebrow">Faction keywords</h3>
            <div className="flex flex-wrap items-center gap-1">{tags(faction)}</div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

type KeywordSheet = Pick<Datasheet, 'keywords' | 'modelKeywords'>

/** A row per set of models where some hold keywords others don't, named only then. */
function keywordRows(sheet: KeywordSheet): { rows: { label?: string; keywords: string[] }[]; faction: string[] } {
  const groups = sheet.modelKeywords ?? []
  const modelOnly = new Set(groups.flatMap((group) => group.keywords))
  const own = sheet.keywords.filter((keyword) => !isFactionKeyword(keyword) && !modelOnly.has(keyword))
  return {
    rows: groups.length
      ? [{ label: 'All models', keywords: own }, ...groups.map((group) => ({ label: group.models.join(', '), keywords: group.keywords }))]
      : [{ keywords: own }],
    faction: sheet.keywords.filter((keyword) => isFactionKeyword(keyword) && !modelOnly.has(keyword)),
  }
}

/** For print. */
export function unitKeywordsText(sheet: KeywordSheet): { unit: string; faction: string } {
  const { rows, faction } = keywordRows(sheet)
  const listed = (keywords: readonly string[]) => keywords.map(keywordCapitals).join(', ')
  return {
    unit: rows.map((row) => (row.label ? `${row.label}: ${listed(row.keywords)}` : listed(row.keywords))).join('; '),
    faction: listed(faction),
  }
}
