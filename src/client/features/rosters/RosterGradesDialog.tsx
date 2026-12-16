import { GuideHelp } from '../onboarding/GuideHelp'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Bot, Crosshair, Flag, Footprints, Gauge as GaugeIcon, GitBranch, Globe, LoaderCircle, Shield } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { buttonClass } from '../../components/buttonClass'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { PageState } from '../../components/PageState'
import { Problem } from '../../components/Problem'
import { gradeOf, type Grade } from '../../../core/rosterGrades'
import { sharedRosterQuery } from '../../queries'
import type { GuestDraft } from './guestDraft'
import { AssessmentStatus, RosterAssessment } from './RosterAssessment'
import type { AssessmentTarget, RosterReview } from '../../../contracts/rosterAssessment'

/**
 * Colour and line form both carry the grade, solid for A and B and dashed for C and D, so it reads without colour
 * too. Each colour keeps its job: Map Green the best, Chart Blue a gauge, Amber a warning, Rust a loss.
 */
const GRADE_TONE: Record<Grade, { text: string; border: string; stroke: string; dashed: boolean }> = {
  A: { text: 'text-achieved', border: 'border-achieved', stroke: 'stroke-achieved', dashed: false },
  B: { text: 'text-info', border: 'border-info', stroke: 'stroke-info', dashed: false },
  C: { text: 'text-discarded', border: 'border-dashed border-discarded', stroke: 'stroke-discarded', dashed: true },
  D: { text: 'text-rust', border: 'border-dashed border-rust', stroke: 'stroke-rust', dashed: true },
}

const CATEGORIES = [
  { key: 'control', label: 'Board control', icon: Flag, area: 'md:[grid-area:control]' },
  { key: 'mobility', label: 'Mobility', icon: Footprints, area: 'md:[grid-area:mobility]' },
  { key: 'damage', label: 'Damage', icon: Crosshair, area: 'md:[grid-area:damage]' },
  { key: 'durability', label: 'Durability', icon: Shield, area: 'md:[grid-area:durability]' },
  { key: 'resilience', label: 'Plan resilience', icon: GitBranch, area: 'md:[grid-area:resilience]' },
] as const

/** Sharing the owner's private roster publicly, offered where built-in grades need it. */
export type MakePublic = { start: () => void; pending: boolean; error?: unknown }

export function RosterGradesDialog({
  open,
  onClose,
  loading = false,
  failed = false,
  assessment,
  assessmentReady = true,
  makePublic,
}: {
  open: boolean
  onClose: () => void
  loading?: boolean
  failed?: boolean
  assessment?: AssessmentTarget
  assessmentReady?: boolean
  makePublic?: MakePublic
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="md" actions={<GuideHelp task="roster-grades">Grades guide</GuideHelp>}>
        <DialogHeader>
          <DialogTitle>Roster grades</DialogTitle>
        </DialogHeader>
        <DialogBody className="gap-5">
          {loading ? (
            <>
              <AssessmentStatus>Loading this roster…</AssessmentStatus>
              <AssessmentLoading />
            </>
          ) : failed ? (
            <Problem>Could not load this roster for assessment.</Problem>
          ) : assessment ? (
            <RosterAssessment source={assessment} ready={open && assessmentReady}>
              {(review, waiting) => (review ? <AssessmentResults review={review} /> : waiting ? <AssessmentLoading marked /> : null)}
            </RosterAssessment>
          ) : (
            <div data-onboarding="grades-access">
              <PageState
                headingLevel={2}
                icon={GaugeIcon}
                title={makePublic ? 'Make this roster public to grade it?' : 'No built-in grades for this roster'}
                explanation={
                  makePublic
                    ? 'Built-in AI grades cover public and unlisted rosters and tournament examples. A public roster is listed on your profile, and anyone can open and copy it.'
                    : 'Built-in AI grades cover public and unlisted rosters and tournament examples. Your own assistant can grade any roster you can open.'
                }
                action={
                  <div className="grid justify-items-center gap-3">
                    <div className="flex flex-wrap justify-center gap-3">
                      {makePublic ? (
                        <Button disabled={makePublic.pending} onClick={makePublic.start}>
                          {makePublic.pending ? <LoaderCircle className="animate-spin" /> : <Globe />}
                          Make public and grade
                        </Button>
                      ) : null}
                      <Link
                        to="/docs/$docId"
                        params={{ docId: 'connect-an-assistant' }}
                        className={buttonClass({ variant: 'outline' })}
                        onClick={onClose}
                      >
                        <Bot /> Use your own assistant
                      </Link>
                    </div>
                    {makePublic?.error ? <Problem error={makePublic.error} /> : null}
                  </div>
                }
              />
            </div>
          )}
        </DialogBody>
        <DialogFooter className="border-t border-edge bg-sunken px-4 py-3 text-xs text-dim sm:justify-start">
          <Link
            to="/docs/$docId"
            params={{ docId: 'roster-grades' }}
            data-onboarding="grades-how"
            className="text-info underline-offset-4 hover:underline"
            onClick={onClose}
          >
            How scores work
          </Link>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function SavedRosterGradesDialog({
  id,
  guest,
  onClose,
  makePublic,
}: {
  id: string
  guest: GuestDraft | null
  onClose: () => void
  /** The owner's way to share the roster publicly; offered only while it is private. */
  makePublic?: MakePublic
}) {
  const saved = useQuery({ ...sharedRosterQuery(id), enabled: !guest })
  return (
    <RosterGradesDialog
      open
      onClose={onClose}
      loading={!guest && saved.isPending}
      failed={!guest && (saved.isError || saved.data === null)}
      assessment={!guest && saved.data && saved.data.visibility !== 'private' ? { source: 'public', id, roster: saved.data } : undefined}
      makePublic={saved.data?.visibility === 'private' ? makePublic : undefined}
    />
  )
}

/** `marked` while grades are worked out, so the grades guide points at where they arrive instead of skipping them. */
function AssessmentLoading({ marked = false }: { marked?: boolean }) {
  return (
    <div className="grid gap-5" aria-hidden>
      <Skeleton className="h-40 rounded-xl" data-onboarding={marked ? 'grades-overall' : undefined} />
      <div className="grid gap-5 md:grid-cols-2" data-onboarding={marked ? 'grades-categories' : undefined}>
        {CATEGORIES.map(({ key }) => (
          <Skeleton key={key} className="h-48 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

function AssessmentResults({ review }: { review: RosterReview }) {
  return (
    <>
      <section aria-label="Scores" data-onboarding="grades-overall" className="grid gap-4 border-b border-edge pb-4">
        <div className="grid items-center gap-4 sm:grid-cols-[auto_1fr] sm:gap-6">
          <div className="grid justify-items-center gap-1.5">
            <Gauge score={review.overall} grade={gradeOf(review.overall)} large />
            <span className="grid justify-items-center text-center">
              <span className="text-sm font-semibold text-bone">Overall</span>
              <span className="text-xs text-dim">Game plan · AI</span>
            </span>
          </div>
          <ol aria-label="Categories" className="grid grid-cols-3 items-start gap-2 min-[480px]:grid-cols-5">
            {CATEGORIES.map(({ key, label }) => {
              const { score } = review.categories[key]
              return (
                <li key={key} className="grid content-start justify-items-center gap-1.5 text-center">
                  <Gauge score={score} grade={gradeOf(score)} />
                  <span className="text-xs leading-tight text-dim">{label}</span>
                </li>
              )
            })}
          </ol>
        </div>
        <div className="grid gap-3 border-t border-edge pt-3 text-sm">
          <p className="text-dim">{review.plan}</p>
          {review.improvement ? (
            <section className="grid gap-1" aria-label="What to work on">
              <h3 className="font-semibold text-bone">What to work on</h3>
              <p className="text-dim">{review.improvement}</p>
            </section>
          ) : null}
        </div>
      </section>
      <div
        data-onboarding="grades-categories"
        className="grid gap-5 md:grid-cols-2 md:grid-rows-[auto_auto_1fr] md:items-start md:[grid-template-areas:'control_damage'_'mobility_resilience'_'durability_resilience']"
      >
        {CATEGORIES.map(({ key, label, icon: Icon, area }) => {
          const { score, insight, measures } = review.categories[key]
          const grade = gradeOf(score)
          return (
            <section key={key} aria-label={label} className={`grid gap-2 ${area}`}>
              <h3 className="flex items-baseline justify-between gap-3">
                <span className="rubric inline-flex items-center gap-1.5">
                  <Icon className="size-3.5 shrink-0 text-faint" aria-hidden />
                  {label}
                </span>
                <span className={`figure text-sm ${grade ? GRADE_TONE[grade].text : 'text-faint'}`}>
                  {score ?? '–'}
                  <span className="text-faint">/100</span>
                </span>
              </h3>
              <p className="text-sm text-bone">{insight}</p>
              <ul className="phone-bleed divide-y divide-edge border-y border-edge">
                {measures.map((row) => (
                  <Measure key={row.label} row={row} />
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </>
  )
}

/** A ring whose arc is the score out of 100; it is dashed below a B so it reads without colour too. */
function Gauge({ score, grade, large = false }: { score: number | null; grade: Grade | null; large?: boolean }) {
  const tone = grade ? GRADE_TONE[grade] : null
  // The ring is drawn in a 100-unit box, so the large gauge's thinner stroke keeps it as thick on screen as before.
  const width = large ? 6 : 9
  return (
    <span className={`relative grid place-items-center ${large ? 'size-28' : 'size-14'}`}>
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 -rotate-90">
        <circle cx="50" cy="50" r="42" fill="none" strokeWidth={width} className="stroke-edge" />
        {score !== null && tone ? (
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="none"
            pathLength={100}
            strokeWidth={width}
            strokeLinecap={tone.dashed ? 'butt' : 'round'}
            strokeDasharray={tone.dashed ? dashedArc(score) : `${score} 100`}
            className={tone.stroke}
          />
        ) : null}
      </svg>
      <span className={`relative grid justify-items-center leading-none ${tone?.text ?? 'text-faint'}`}>
        <span className={`figure font-semibold ${large ? 'text-3xl' : 'text-lg'}`}>{score ?? '–'}</span>
        {large && grade ? <span className="mt-1 text-xs font-medium">Grade {grade}</span> : null}
      </span>
      <span className="sr-only">{score === null ? 'Not scored' : `${score} out of 100, grade ${grade}`}</span>
    </span>
  )
}

/** Short dashes that still end at the score, so a low score keeps both its length and its line form. */
function dashedArc(score: number) {
  const count = Math.max(1, Math.round(score / 5))
  const step = score / count
  return `${Array.from({ length: count }, () => `${(step * 0.6).toFixed(2)} ${(step * 0.4).toFixed(2)}`).join(' ')} 0 100`
}

function Measure({ row }: { row: RosterReview['categories']['control']['measures'][number] }) {
  const grade = gradeOf(row.score)
  return (
    <li className="flex items-start gap-3 bleed-px-1 py-2.5">
      <span
        aria-hidden
        className={`grid size-9 shrink-0 place-items-center rounded-lg border-[1.5px] font-display text-lg leading-none font-semibold ${
          grade ? `${GRADE_TONE[grade].border} ${GRADE_TONE[grade].text}` : 'border-dotted border-runner text-faint'
        }`}
      >
        {grade ?? '–'}
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-bone">{row.label}</span>
          <span aria-hidden className="figure text-xs text-faint">
            {row.score ?? '–'}
          </span>
        </span>
        <span className="sr-only">{grade ? `Grade ${grade}, ${row.score} out of 100` : 'Not graded'}</span>
        <span className="text-sm text-dim">{row.detail}</span>
      </span>
    </li>
  )
}
