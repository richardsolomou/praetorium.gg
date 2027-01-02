import { useState } from 'react'
import { uniqueBy } from '../../../core/collections'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog'
import { Choice } from '../../components/Choice'
import { Stepper } from '../../components/Stepper'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/Select'
import { type BattleMoment, type Command, MAX_EXEMPT_CP } from '../../../core/battle'
import { type Phase, PHASES } from '../../../core/battlePhases'
import { isNewOrders, STRATAGEM_CP_MAX, stratagemRoundAllowed } from '../../../core/battleStratagems'
import { phaseName, stratagemTiming } from '../../../core/reminders'
import { type Side, sideName, sideOf } from '../../sides'
import type { SendCommand } from './useCommand'
import { stratagemVisibleNow } from './stratagemVisibility'
import { costChoices, stratagemRuleOptionKey, stratagemRuleOptionLabel } from './Stratagems'

type Action = 'stratagem' | 'score' | 'cp'

const ACTIONS: { value: Action; name: string }[] = [
  { value: 'stratagem', name: 'Stratagem' },
  { value: 'score', name: 'Victory points' },
  { value: 'cp', name: 'CP gained' },
]

type Allowance = 'standard' | 'exempt'

const ALLOWANCES: { value: Allowance; name: string }[] = [
  { value: 'standard', name: 'Standard (+1 CP)' },
  { value: 'exempt', name: 'Exempt from limit' },
]

const PHASE_SHORT: Record<Phase, string> = {
  command: 'Cmd',
  movement: 'Move',
  shooting: 'Shoot',
  charge: 'Charge',
  fight: 'Fight',
  end: 'End',
}

const PRIMARY = 'primary'
const STANDARD_USE = 'standard'

/** Where the dialog opens: the battle menu names nothing, a stratagem card names its side and stratagem. */
export type MissedActionDraft = { sideIndex?: number; stratagemKey?: string }

type ViewStratagem = Side['stratagems'][number]

/**
 * The domain judges the action as of its phase and refuses what it cannot place safely, so this only
 * steers away from phases a stratagem's printed timing rules out.
 */
export function MissedActionDialog({
  moments,
  table,
  draft,
  send,
  pending,
  onClose,
}: {
  moments: readonly BattleMoment[]
  table: readonly Side[]
  draft: MissedActionDraft
  send: SendCommand
  pending: boolean
  onClose: () => void
}) {
  const firstSide = table.find((side) => side.index === draft.sideIndex) ?? table.find((side) => side.isViewer) ?? table[0]
  const [sideIndex, setSideIndex] = useState(String(firstSide?.index ?? 0))
  const [action, setAction] = useState<Action>('stratagem')
  const [stratagemKey, setStratagemKey] = useState<string | null>(draft.stratagemKey ?? null)
  const [ruleKey, setRuleKey] = useState<string | null>(STANDARD_USE)
  const [cp, setCp] = useState<number | null>(null)
  const [chosenMoment, setChosenMoment] = useState<number | null>(null)
  const [scoreKey, setScoreKey] = useState(PRIMARY)
  const [vp, setVp] = useState(1)
  const [allowance, setAllowance] = useState<Allowance>('standard')
  const [gained, setGained] = useState(1)
  const exempt = allowance === 'exempt'

  const side = table.find((candidate) => String(candidate.index) === sideIndex) ?? table[0]
  const stratagems = side?.stratagems.filter((stratagem) => !isNewOrders(stratagem)) ?? []
  const stratagem = action === 'stratagem' ? stratagems.find((candidate) => candidate.key === stratagemKey) : undefined
  const ruleUses = stratagem?.ruleUses ?? []
  const rule = ruleUses.find((option) => stratagemRuleOptionKey(option) === ruleKey)
  const cost = cp ?? rule?.cp ?? stratagem?.cp ?? 0
  const cards = side?.secondaries.filter((card) => card.status === 'active' && card.key !== 'secret') ?? []

  const fits = (candidate: ViewStratagem | undefined, moment: BattleMoment) =>
    !candidate ||
    !side ||
    (stratagemRoundAllowed(candidate, moment.round) &&
      stratagemVisibleNow(candidate, moment.phase, sideOf(table, moment.turn)?.index === side.index))
  const latestFitting = (candidate: ViewStratagem | undefined) => moments.findLastIndex((moment) => fits(candidate, moment))
  // A choice the stratagem's timing rules out falls back to the latest phase it fits, so the record is always placeable.
  const momentAt =
    chosenMoment !== null && moments[chosenMoment] && fits(stratagem, moments[chosenMoment]) ? chosenMoment : latestFitting(stratagem)
  const moment = moments[momentAt]
  const turnName = (candidate: BattleMoment) => {
    const turn = sideOf(table, candidate.turn)
    return `${turn ? sideName(turn) : 'Unknown'}’s turn`
  }
  const label = (candidate: BattleMoment) => `Round ${candidate.round} · ${turnName(candidate)} · ${phaseName(candidate.phase)}`
  const turns = turnsOf(moments)

  const command = ((): Command | null => {
    if (!side || !moment) return null
    const target = { playerId: side.captain.id, missed: moment }
    if (action === 'cp') return { kind: 'adjust-cp', delta: exempt ? gained : 1, ...(exempt ? { exempt: true as const } : {}), ...target }
    if (action === 'stratagem') {
      if (!stratagem) return null
      return {
        kind: 'use-stratagem',
        key: stratagem.key,
        ...target,
        ...(rule ? { ruleUse: rule.ruleUse, playerId: rule.playerId } : {}),
        ...(rule || cost !== stratagem.cp ? { cp: cost } : {}),
      }
    }
    return {
      kind: 'score-settlement',
      scores: [scoreKey === PRIMARY ? { category: 'primary', delta: vp } : { category: 'secondary', key: scoreKey, delta: vp }],
      ...target,
    }
  })()

  const summary = (() => {
    if (!side) return null
    if (action === 'stratagem') return stratagem ? `${stratagem.name} for ${cost} CP${rule ? ` using ${rule.ability}` : ''}` : null
    // Read off the command it confirms, so the summary can't name a gain the dialog won't send.
    if (action === 'cp') return command?.kind === 'adjust-cp' ? `${command.delta} CP gained${command.exempt ? ' (exempt)' : ''}` : null
    return `${vp} VP for ${scoreKey === PRIMARY ? 'the primary mission' : (cards.find((card) => card.key === scoreKey)?.name ?? 'a mission')}`
  })()

  const record = () => {
    if (!command) return
    // A refusal arrives as a toast and leaves the dialog open to correct it.
    send(command, { complete: (appended) => appended && onClose() })
  }

  const choices = costChoices(stratagem?.cp ?? 0)
  const minCost = rule ? 0 : choices[0]!
  const maxCost = rule ? STRATAGEM_CP_MAX : choices.at(-1)!

  return (
    <Dialog sheet="tall" open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record a missed action</DialogTitle>
          <DialogDescription>
            Book it against the phase it happened in. It is judged by that phase’s limits and command points, and the battle events mark it
            as recorded late.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {table.length > 1 ? (
            <Choice
              label="Side"
              value={sideIndex}
              columns={2}
              options={table.map((entry) => ({ value: String(entry.index), name: sideName(entry) }))}
              onChange={(value) => {
                setSideIndex(value)
                setStratagemKey(null)
                setRuleKey(STANDARD_USE)
                setCp(null)
                setScoreKey(PRIMARY)
              }}
            />
          ) : null}
          <Choice label="Missed action" value={action} columns={3} options={ACTIONS} onChange={setAction} />
          {action === 'stratagem' ? (
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
              <div className="min-w-0">
                <Label className="eyebrow" htmlFor="missed-stratagem">
                  Stratagem
                </Label>
                <Select
                  value={stratagemKey}
                  onValueChange={(value) => {
                    setStratagemKey(value)
                    setRuleKey(STANDARD_USE)
                    setCp(null)
                  }}
                >
                  <SelectTrigger id="missed-stratagem" className="mt-1.5 w-full">
                    <SelectValue>
                      {(value: unknown) => stratagems.find((candidate) => candidate.key === value)?.name ?? 'Choose a stratagem'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {stratagems.map((candidate) => (
                      <SelectItem key={candidate.key} value={candidate.key} label={candidate.name} disabled={latestFitting(candidate) < 0}>
                        <span className="flex min-w-0 flex-col">
                          <span>
                            {candidate.name} · {candidate.cp} CP
                          </span>
                          <span className="text-2xs text-dim">{stratagemTiming(candidate).slice(0, 2).join(' · ')}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="pb-1.5">
                <Stepper
                  label="command points"
                  count={stratagem ? cost : null}
                  countLabel={`${cost} CP`}
                  onRemove={stratagem && cost > minCost ? () => setCp(cost - 1) : undefined}
                  onAdd={stratagem && cost < maxCost ? () => setCp(cost + 1) : undefined}
                  blocked={stratagem ? `Max ${maxCost} CP` : null}
                />
              </div>
            </div>
          ) : null}
          {side && ruleUses.length ? (
            <div className="min-w-0">
              <Label className="eyebrow" htmlFor="missed-stratagem-rule">
                Also allowed by
              </Label>
              <Select
                value={ruleKey}
                onValueChange={(value) => {
                  setRuleKey(value)
                  setCp(null)
                }}
              >
                <SelectTrigger id="missed-stratagem-rule" className="mt-1.5 w-full">
                  <SelectValue>{rule ? stratagemRuleOptionLabel(side, rule) : 'Standard use'}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={STANDARD_USE}>Standard use</SelectItem>
                  {ruleUses.map((option) => {
                    const key = stratagemRuleOptionKey(option)
                    const optionLabel = `${stratagemRuleOptionLabel(side, option)} · ${option.cp} CP`
                    return (
                      <SelectItem key={key} value={key} label={optionLabel}>
                        {optionLabel}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {action === 'score' ? (
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
              <div className="min-w-0">
                <Label className="eyebrow" htmlFor="missed-mission">
                  Mission
                </Label>
                <Select value={scoreKey} onValueChange={(value) => value !== null && setScoreKey(value)}>
                  <SelectTrigger id="missed-mission" className="mt-1.5 w-full">
                    <SelectValue>
                      {(value: unknown) =>
                        value === PRIMARY ? 'Primary mission' : (cards.find((card) => card.key === value)?.name ?? 'Choose a mission')
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PRIMARY}>Primary mission</SelectItem>
                    {cards.map((card) => (
                      <SelectItem key={card.key} value={card.key}>
                        {card.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="pb-1.5">
                <Stepper
                  label="victory points"
                  count={vp}
                  countLabel={`${vp} VP`}
                  onRemove={vp > 1 ? () => setVp(vp - 1) : undefined}
                  onAdd={() => setVp(vp + 1)}
                />
              </div>
            </div>
          ) : null}
          {action === 'cp' ? (
            <>
              <Choice label="Allowance" value={allowance} columns={2} options={ALLOWANCES} onChange={setAllowance} />
              {exempt ? (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                  <p className="min-w-0 text-sm text-dim">CP a rule grants outside the 1 CP limit, which leaves that round’s +1 CP open.</p>
                  <div className="pb-1.5">
                    <Stepper
                      label="command points"
                      count={gained}
                      countLabel={`${gained} CP`}
                      onRemove={gained > 1 ? () => setGained(gained - 1) : undefined}
                      onAdd={gained < MAX_EXEMPT_CP ? () => setGained(gained + 1) : undefined}
                      blocked={`Max ${MAX_EXEMPT_CP} CP`}
                    />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-dim">Records the side’s 1 additional CP for that battle round.</p>
              )}
            </>
          ) : null}
          <fieldset className="space-y-2">
            <legend className="eyebrow">When it happened</legend>
            {stratagem ? <p className="text-xs text-dim">Only the phases {stratagem.name} can be used in are open.</p> : null}
            {turns.map((turn) => (
              <div key={`${turn.round}-${turn.turn}`} className="space-y-1">
                <p className="eyebrow">
                  Round {turn.round} · {turnName(turn)}
                </p>
                <div className="grid grid-cols-6 gap-1">
                  {PHASES.map((phase) => {
                    const index = moments.findIndex(
                      (candidate) => candidate.round === turn.round && candidate.turn === turn.turn && candidate.phase === phase,
                    )
                    const candidate = moments[index]
                    if (!candidate) return <span key={phase} aria-hidden className="h-8 rounded-md bg-sunken/40" />
                    const chosen = index === momentAt
                    return (
                      <button
                        key={phase}
                        type="button"
                        aria-label={label(candidate)}
                        aria-pressed={chosen}
                        disabled={!fits(stratagem, candidate)}
                        onClick={() => setChosenMoment(index)}
                        className={`h-8 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:border-edge/60 disabled:bg-transparent disabled:text-dim/50 ${
                          chosen ? 'border-parchment/70 bg-parchment/10 text-parchment' : 'border-edge text-dim hover:text-bone'
                        }`}
                      >
                        {PHASE_SHORT[phase]}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </fieldset>
          {summary && moment ? (
            <p className="border-l-2 border-parchment/60 pl-3 text-sm">
              <span className="font-semibold text-bone">{summary}</span>
              <span className="text-dim"> · {label(moment)} phase</span>
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button disabled={pending || !command} onClick={record}>
            Record missed action
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function turnsOf(moments: readonly BattleMoment[]) {
  return uniqueBy(moments, (moment) => `${moment.round}:${moment.turn}`)
}
