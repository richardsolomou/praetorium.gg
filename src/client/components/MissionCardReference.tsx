import type { MissionAction } from '../../contracts/missions'
import { appliesInMode, groupKey, type MissionAward as Award, payoutJoin, roundLabel, timingLabel, title } from '../missionText'
import { RuleSummarySkeleton, RuleSummaryText } from './RuleSummaryText'
import { useMissionSummary } from '../ruleSummaries'
import { OUTLINE_TAG } from './rosterSetup'
import { groupBy } from '../../core/collections'
import { awardsOnce } from '../../core/scoring'

/**
 * Some secondaries print both a fixed and a tactical payout, so a known `mode` shows only the one that side can use.
 */
export function MissionCardReference({
  card,
  type,
  mode,
}: {
  card: { key: string; name: string; awards: Award[]; actions?: readonly MissionAction[] }
  /** Omit it when the page already says so. */
  type?: string
  /** Unset shows every way the card can pay. */
  mode?: string
}) {
  const groups = groupBy(awardsOnce(card.awards.filter((candidate) => appliesInMode(candidate, mode))), groupKey)
  const actions = card.actions ?? []
  const { summary, pending } = useMissionSummary('mission-card', card.key)
  return (
    <article className="space-y-4">
      {type ? <span className={TAG}>{type}</span> : null}
      {summary ? (
        <RuleSummaryText summary={summary} className="mt-0 text-base text-bone" />
      ) : pending ? (
        <RuleSummarySkeleton className="mt-0" />
      ) : null}
      {groups.size || actions.length ? (
        <ul className={V.list}>
          {[...groups].map(([key, awards]) => (
            <ScoringBlock key={key} entries={awards} />
          ))}
          {actions.map((action) => (
            <ActionBlock key={action.id} action={action} />
          ))}
        </ul>
      ) : null}
    </article>
  )
}

const TAG = `${OUTLINE_TAG} border-edge text-dim`

const V = {
  list: 'space-y-3',
  block: 'rounded-lg border border-edge px-4 pt-3 pb-1',
  head: 'space-y-1.5',
  body: 'mt-1',
  timing: 'text-base leading-tight font-semibold text-bone',
  label: 'mr-1.5 text-xs font-normal text-dim',
}

function ScoringBlock({ entries }: { entries: ReturnType<typeof awardsOnce> }) {
  const first = entries[0]
  if (!first) return null
  const awards = entries.map((entry) => entry.award)
  return (
    <li className={V.block}>
      <div className={V.head}>
        {first.triggers.map((trigger, at) => {
          const round = roundLabel(trigger)
          const timing = timingLabel(trigger)
          const mode = at === 0 ? first.award.mode : null
          return (
            <div
              key={`${trigger.timing}-${trigger.phase}-${trigger.roundMin}`}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2"
            >
              {timing ? (
                <p className={V.timing}>
                  <span className={V.label}>{at ? 'Or' : 'When'}</span>
                  {timing}
                </p>
              ) : null}
              {mode || round ? (
                <span className="flex flex-wrap gap-1">
                  {mode ? <span className={TAG}>{title(mode)}</span> : null}
                  {round ? <span className={TAG}>{round}</span> : null}
                </span>
              ) : null}
            </div>
          )
        })}
      </div>
      <div className={V.body}>
        {awards.map((award, at) => {
          const join = payoutJoin(award, awards[at - 1])
          return (
            <div key={`${award.vp}-${award.criteria ?? at}`}>
              {join ? <AwardJoin join={join} /> : null}
              <div className="flex items-baseline justify-between gap-6 py-3">
                <AwardCondition award={award} className="mt-0 min-w-0 text-base text-bone" />
                <span className="figure shrink-0 text-2xl leading-none text-bone">
                  {award.vp}
                  <span className="font-sans text-xs font-normal text-dim"> VP</span>
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </li>
  )
}

/** Shows nothing for an award with no VS Data ID, as in a battle saved before VS Data's missions. */
export function AwardCondition({ award, className }: { award: Award; className: string }) {
  const { summary, pending } = useMissionSummary('mission-award', award.id)
  if (summary) return <RuleSummaryText summary={summary} className={className} />
  // A row lays its summary out beside the VP, where only a growing skeleton has width.
  if (pending) return <RuleSummarySkeleton className={`${className} flex-1`} />
  return <span className="min-w-0 flex-1" />
}

/** What a card in hand pays, a line for each award, for a screen that has no room for the card itself. */
export function MissionPayouts({ awards, mode }: { awards: readonly Award[]; mode?: string }) {
  const paying = awardsOnce(awards.filter((candidate) => appliesInMode(candidate, mode)))
  return (
    <ul className="space-y-1.5">
      {paying.map(({ award }, at) => (
        <li key={`${award.vp}-${award.criteria ?? at}`} className="flex items-baseline justify-between gap-4">
          <AwardCondition award={award} className="mt-0 min-w-0 text-sm text-dim" />
          <span className="figure shrink-0 text-base leading-none text-bone">
            {award.vp}
            <span className="font-sans text-xs font-normal text-dim"> VP</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function AwardJoin({ join }: { join: 'or' | 'plus' }) {
  return (
    <div className="flex items-center gap-2" aria-label={join === 'or' ? 'Alternative objective' : 'Additional objective'}>
      <span className="h-px flex-1 bg-edge/60" />
      <span className="text-2xs text-faint">{join}</span>
      <span className="h-px flex-1 bg-edge/60" />
    </div>
  )
}

function ActionBlock({ action }: { action: MissionAction }) {
  const { summary, pending } = useMissionSummary('mission-action', action.id)
  return (
    <li className={V.block}>
      <p className={`flex flex-wrap items-baseline gap-x-2 gap-y-1 ${V.head}`}>
        <span className={V.label}>Action</span>
        <span className={V.timing}>{action.name}</span>
      </p>
      {summary ? (
        <RuleSummaryText summary={summary} className={`${V.body} mt-3 space-y-3 pb-2 text-base text-bone`} />
      ) : pending ? (
        <RuleSummarySkeleton className={`${V.body} mt-3`} />
      ) : null}
    </li>
  )
}
