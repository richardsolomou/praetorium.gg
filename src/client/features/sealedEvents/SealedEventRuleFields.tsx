import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { allowsPointsBudget, battleSizeOptionLabel, GAME_SIZES, pointsBudgetError, pointsLabel } from '../../../core/battle'
import { useBattleSizes } from '../../components/battleSizes'
import { useState } from 'react'
import { PointsTotalError, PointsTotalInput } from '../../components/PointsTotalInput'
import {
  isNonMatchedPlayAllowance,
  sealedEventAllowanceOptions,
  sealedEventArmyPointsError,
  sealedEventRosterSplit,
  sealedEventSeatPoints,
  offeredSealedEventAllowances,
  SEALED_EVENT_DEFAULT_ROSTER_LIMIT,
  SEALED_EVENT_TEAM_ROSTER_LIMITS,
  type SealedEventAllowance,
  type SealedEventAllowanceOption,
  type SealedEventArmyPoints,
} from '../../../core/sealedEvent'
import { TABLE_SHAPES, TABLE_SHAPE_LABELS, type TableShape } from '../../../core/tableShape'
import { Choice } from '../../components/Choice'
import { Problem } from '../../components/Problem'
import { SWISS_ROUNDS_MAX } from '../../../core/swiss'
import { SQUAD_SIZES, type SquadRule, type SquadSize } from '../../../core/squad'
import { sealedEventAllowances } from './sealedEvent'
import { asSentence, countLabel } from '../../text'
import { DropdownMenuCheckboxItem, DropdownMenuLabel } from '../../components/Menu'

/** `rounds` is the Swiss rounds the organizer pairs, or null for open play. */
type SealedEventRuleValue = {
  format: TableShape
  rosterLimit: number
  allowances: SealedEventAllowance[]
  rounds: number | null
  /** A team tournament's team size and how a team match is won, or null when players play for themselves. */
  teams: SquadRule | null
  /** A duel's own points total under its battle size, or null for the size's full points. */
  pointsBudget: number | null
} & SealedEventArmyPoints

/** Drops what a new format or size no longer offers, so the form never holds an allowance it does not show. */
const offeredAllowances = (rule: SealedEventRuleValue): SealedEventRuleValue => ({
  ...rule,
  allowances: offeredSealedEventAllowances(rule.format, rule.rosterLimit, rule.allowances),
  // Swiss rounds and an own points total are for duels only, and points per army for team shapes.
  rounds: rule.format === '1v1' ? rule.rounds : null,
  teams: rule.format === '1v1' && rule.rounds !== null ? rule.teams : null,
  pointsBudget: rule.format === '1v1' && allowsPointsBudget(rule.rosterLimit) ? rule.pointsBudget : null,
  soloPoints: rule.format === '2v1' ? rule.soloPoints : null,
  allyPoints: rule.format === '2v2' ? rule.allyPoints : null,
  sharedPoints: rule.format === '2v2' && rule.sharedPoints,
})

/** What a team shape asks of an entrant's roster; a duel's points say it all. A tournament's organizer seats entrants, a group's players seat themselves. */
export const ROSTER_RULE: Partial<Record<TableShape, string>> = {
  '2v1': 'You give each player the solo seat or a place in the pair before they seal.',
  '2v2': 'You pair players into teams of two before they seal. Team-wide limits are yours to check.',
}
export const GROUP_ROSTER_RULE: Partial<Record<TableShape, string>> = {
  '2v1': 'Players take the solo seat or a place in the pair, then seal a list for it.',
  '2v2': 'Players join one of two teams, then each seals a list. Team-wide limits are up to each team.',
}

export function SealedEventRuleFields({
  value,
  pairing,
  duel = false,
  shapeLock,
  disabled,
  onChange,
}: {
  value: SealedEventRuleValue
  /** Whether the organizer may choose Swiss rounds, which a group's hidden-list game never plays. */
  pairing: boolean
  /** Whether the format is fixed one on one, as a league's is, so only its points and house rules are chosen. */
  duel?: boolean
  /** Why the format, size, pairing and a duel's own total can no longer change, while points per army and house rules still can. */
  shapeLock: string | null
  disabled: boolean
  onChange: (value: SealedEventRuleValue) => void
}) {
  const shapeDisabled = disabled || shapeLock !== null
  const limits = value.format === '1v1' ? GAME_SIZES.map((size) => size.limit) : SEALED_EVENT_TEAM_ROSTER_LIMITS
  // A duel may play its size at its own total, typed beside the size; the text is kept so a half-typed total stays as typed.
  const budgeted = value.format === '1v1' && allowsPointsBudget(value.rosterLimit)
  const [budgetText, setBudgetText] = useState(value.pointsBudget === null ? '' : String(value.pointsBudget))
  const budgetError = budgetText.trim() ? pointsBudgetError(value.rosterLimit, Number(budgetText)) : null
  const label = (limit: number) => {
    const size = GAME_SIZES.find((candidate) => candidate.limit === limit)
    return size ? battleSizeOptionLabel(size) : pointsLabel(limit)
  }

  return (
    <>
      {duel ? null : (
        <Choice
          label="Battle format"
          value={value.format}
          options={TABLE_SHAPES.map((shape) => ({ value: shape, ...TABLE_SHAPE_LABELS[shape] }))}
          columns={3}
          disabled={shapeDisabled}
          onChange={(format) =>
            onChange(
              offeredAllowances({
                ...value,
                format,
                rosterLimit:
                  format !== '1v1' && !SEALED_EVENT_TEAM_ROSTER_LIMITS.some((limit) => limit === value.rosterLimit)
                    ? SEALED_EVENT_DEFAULT_ROSTER_LIMIT
                    : value.rosterLimit,
              }),
            )
          }
        />
      )}
      <div className="space-y-1.5">
        {limits.length > 1 ? (
          <>
            <Label htmlFor="sealed-event-roster-limit">Points</Label>
            <div className="flex items-stretch gap-2">
              <Select
                value={String(value.rosterLimit)}
                disabled={shapeDisabled}
                onValueChange={(limit) => limit && onChange(offeredAllowances({ ...value, rosterLimit: Number(limit) }))}
              >
                <SelectTrigger id="sealed-event-roster-limit" className="h-11 min-w-0 flex-1">
                  <SelectValue>{() => label(value.rosterLimit)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {limits.map((limit) => (
                    <SelectItem key={limit} value={String(limit)}>
                      {label(limit)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {budgeted ? (
                <PointsTotalInput
                  id="sealed-event-points-budget"
                  className="h-auto"
                  limit={value.rosterLimit}
                  value={budgetText}
                  error={budgetError}
                  disabled={shapeDisabled}
                  onChange={(text) => {
                    setBudgetText(text)
                    onChange({ ...value, pointsBudget: text.trim() ? Number(text) : null })
                  }}
                />
              ) : null}
            </div>
            <PointsTotalError id="sealed-event-points-budget" error={budgetError} />
            {value.format === '1v1' ? null : <ArmyPointsFields value={value} disabled={disabled} onChange={onChange} />}
          </>
        ) : (
          // One size on offer is a fact to read, not a choice to make.
          <>
            <p className="text-sm leading-none font-medium">Points</p>
            <p className="font-semibold">{label(value.rosterLimit)}</p>
          </>
        )}
        {(pairing ? ROSTER_RULE : GROUP_ROSTER_RULE)[value.format] ? (
          <p className="text-xs text-dim">{(pairing ? ROSTER_RULE : GROUP_ROSTER_RULE)[value.format]}</p>
        ) : null}
      </div>
      {shapeLock ? <p className="text-xs text-dim">{shapeLock}</p> : null}
      {pairing && value.format === '1v1' ? <Pairing value={value} disabled={shapeDisabled} onChange={onChange} /> : null}
      <HouseRules value={value} disabled={disabled} onChange={onChange} />
    </>
  )
}

/**
 * What each army may spend at a team event. A 2v1 pair spends its side's points between them, so only the solo player
 * may be set apart, to 1,750 against the pair's 2,000, say; doubles players take a number each and may share it.
 *
 * Most events play the battle size on each side, so it reads as one line until the organizer asks for the boxes or has
 * set their own numbers. A box left empty plays an even share of the battle size, which its placeholder shows.
 */
function ArmyPointsFields({
  value,
  disabled,
  onChange,
}: {
  value: SealedEventRuleValue
  disabled: boolean
  onChange: (value: SealedEventRuleValue) => void
}) {
  const pairAlwaysShares = value.format === '2v1'
  const seats: { key: 'soloPoints' | 'allyPoints'; label: string; solo: boolean }[] = pairAlwaysShares
    ? [{ key: 'soloPoints', label: 'Solo player', solo: true }]
    : [{ key: 'allyPoints', label: 'Each player', solo: false }]
  const error = sealedEventArmyPointsError(value.format, value)
  const [open, setOpen] = useState(false)
  const pairPoints = sealedEventSeatPoints(value, false)! * 2
  const splitExample = `such as ${(pairPoints / 2 - 100).toLocaleString('en')} and ${(pairPoints / 2 + 100).toLocaleString('en')}`
  const sharing = pairAlwaysShares ? null : (
    <label htmlFor="sealed-event-shared-points" className="flex items-start justify-between gap-3 pt-2">
      <span>
        <span className="block text-sm font-medium">Allies split their points</span>
        <span className="block text-xs text-dim">
          Each pair spends {pointsLabel(pairPoints)} between them however they agree, {splitExample}.
        </span>
      </span>
      <Switch
        id="sealed-event-shared-points"
        checked={value.sharedPoints}
        disabled={disabled}
        onCheckedChange={(sharedPoints) => onChange({ ...value, sharedPoints })}
      />
    </label>
  )
  const pairNote = pairAlwaysShares ? ` The pair splits theirs however they agree, ${splitExample}.` : ''
  if (!open && value.soloPoints === null && value.allyPoints === null)
    return (
      <>
        <p className="text-xs text-dim">
          {sealedEventRosterSplit(value)}
          {pairAlwaysShares || value.sharedPoints ? '.' : ', an even split.'}
          {pairNote}{' '}
          <Button variant="link" size="xs" className="h-auto px-0 text-xs text-info" disabled={disabled} onClick={() => setOpen(true)}>
            {pairAlwaysShares ? 'Set the solo player’s points' : 'Set points per army'}
          </Button>
        </p>
        {sharing}
      </>
    )
  return (
    <div className="space-y-1.5 pt-2">
      <p className="text-sm leading-none font-medium">{pairAlwaysShares ? 'Solo player’s points' : 'Points per army'}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {seats.map((seat) => (
          <div key={seat.key} className="space-y-1">
            <Label htmlFor={`sealed-event-${seat.key}`} className="text-xs text-dim">
              {seat.label}
            </Label>
            <Input
              id={`sealed-event-${seat.key}`}
              inputMode="numeric"
              autoComplete="off"
              placeholder={String(sealedEventSeatPoints({ rosterLimit: value.rosterLimit }, seat.solo))}
              value={value[seat.key] === null ? '' : String(value[seat.key])}
              disabled={disabled}
              aria-invalid={Boolean(error)}
              className="h-11 text-base"
              onChange={(event) => onChange({ ...value, [seat.key]: event.target.value.trim() ? Number(event.target.value) : null })}
            />
          </div>
        ))}
      </div>
      {error ? <Problem className="text-xs">{asSentence(error)}</Problem> : null}
      <p className="text-xs text-dim">
        {pairAlwaysShares
          ? `${sealedEventRosterSplit(value)}. Lists are built at the battle size or smaller.${pairNote}`
          : `Lists are built at the battle size or smaller and spend up to their seat’s points.${value.sharedPoints ? '' : ' Allies bring lists saved to the same total.'}`}{' '}
        <Button
          variant="link"
          size="xs"
          className="h-auto px-0 text-xs text-info"
          disabled={disabled}
          onClick={() => {
            setOpen(false)
            onChange({ ...value, soloPoints: null, allyPoints: null })
          }}
        >
          {pairAlwaysShares ? 'Use the battle size' : 'Use an even split'}
        </Button>
      </p>
      {sharing}
    </div>
  )
}

/** Open play lets entrants choose their opponents; Swiss rounds have the organizer pair each round on the scores so far. */
function Pairing({
  value,
  disabled,
  onChange,
}: {
  value: SealedEventRuleValue
  disabled: boolean
  onChange: (value: SealedEventRuleValue) => void
}) {
  return (
    <div className="space-y-3">
      <Choice
        label="Pairing"
        value={value.rounds === null ? 'open' : 'swiss'}
        options={[
          { value: 'open', name: 'Open play', detail: 'Players choose who to play, as often as they like.' },
          { value: 'swiss', name: 'Swiss rounds', detail: 'You pair each round on the scores so far, without rematches.' },
        ]}
        columns={2}
        disabled={disabled}
        onChange={(pairing) =>
          onChange(
            pairing === 'open' ? { ...value, rounds: null, teams: null } : { ...value, rounds: value.rounds ?? SWISS_DEFAULT_ROUNDS },
          )
        }
      />
      {value.rounds === null ? null : (
        <div className="space-y-1.5">
          <Label htmlFor="sealed-event-rounds">Rounds</Label>
          <Select
            value={String(value.rounds)}
            disabled={disabled}
            onValueChange={(rounds) => rounds && onChange({ ...value, rounds: Number(rounds) })}
          >
            <SelectTrigger id="sealed-event-rounds" className="h-11 w-full">
              <SelectValue>{() => `${value.rounds} rounds`}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: SWISS_ROUNDS_MAX }, (_, index) => index + 1).map((rounds) => (
                <SelectItem key={rounds} value={String(rounds)}>
                  {countLabel(rounds, 'round')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-dim">
            {value.teams ? 'Three suits up to eight teams, four up to sixteen.' : 'Three suits up to eight players, four up to sixteen.'}
          </p>
        </div>
      )}
      {value.rounds === null ? null : <Teams value={value} disabled={disabled} onChange={onChange} />}
    </div>
  )
}

/** Whether Swiss rounds pair players or teams, and for teams how big each is and how a team match is won. */
function Teams({
  value,
  disabled,
  onChange,
}: {
  value: SealedEventRuleValue
  disabled: boolean
  onChange: (value: SealedEventRuleValue) => void
}) {
  const { teams } = value
  return (
    <div className="space-y-3">
      <Choice
        label="Players"
        value={teams ? 'teams' : 'solo'}
        options={[
          { value: 'solo', name: 'Individual', detail: 'Each player is paired on their own score.' },
          {
            value: 'teams',
            name: 'Teams',
            detail: 'Teams meet each round and choose who plays whom through defenders and attackers.',
          },
        ]}
        columns={2}
        disabled={disabled}
        onChange={(players) =>
          onChange({ ...value, teams: players === 'solo' ? null : (teams ?? { size: SQUAD_DEFAULT_SIZE, scoring: 'games' }) })
        }
      />
      {teams ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="sealed-event-team-size">Players per team</Label>
            <Select
              value={String(teams.size)}
              disabled={disabled}
              onValueChange={(size) => size && onChange({ ...value, teams: { ...teams, size: Number(size) as SquadSize } })}
            >
              <SelectTrigger id="sealed-event-team-size" className="h-11 w-full">
                <SelectValue>{() => countLabel(teams.size, 'player')}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SQUAD_SIZES.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {countLabel(size, 'player')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Choice
            label="Team result"
            value={teams.scoring}
            options={[
              { value: 'games', name: 'Games won', detail: 'The team that wins more of its games wins; a draw counts half.' },
              { value: 'points', name: 'Victory points', detail: 'The team with more victory points across its games wins.' },
            ]}
            columns={2}
            disabled={disabled}
            onChange={(scoring) => onChange({ ...value, teams: { ...teams, scoring } })}
          />
        </>
      ) : null}
    </div>
  )
}

const SQUAD_DEFAULT_SIZE: SquadSize = 5

const SWISS_DEFAULT_ROUNDS = 3

/**
 * The event's restrictions read as the roster picker's menu does, ticked while enforced, so an organizer unticks what
 * lists may switch off. Legends, Crucible and custom units are the other way round: ticked is what lists may bring.
 */
function HouseRules({
  value,
  disabled,
  onChange,
}: {
  value: SealedEventRuleValue
  disabled: boolean
  onChange: (value: SealedEventRuleValue) => void
}) {
  const options = sealedEventAllowanceOptions(value.format, value.rosterLimit, useBattleSizes())
  const allowed = (id: SealedEventAllowance) => value.allowances.includes(id)
  const toggle = (id: SealedEventAllowance) =>
    onChange({ ...value, allowances: allowed(id) ? value.allowances.filter((other) => other !== id) : [...value.allowances, id] })
  const item = (option: SealedEventAllowanceOption, checked: boolean) => (
    <DropdownMenuCheckboxItem key={option.id} className="items-start" checked={checked} onCheckedChange={() => toggle(option.id)}>
      <span className="min-w-0">
        <span className="block">{option.label}</span>
        <span className="mt-0.5 block text-2xs leading-tight text-wrap text-dim">{option.hint}</span>
      </span>
    </DropdownMenuCheckboxItem>
  )
  return (
    <div className="space-y-1.5">
      <Label htmlFor="sealed-event-house-rules">House rules</Label>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              id="sealed-event-house-rules"
              aria-describedby="sealed-event-house-rules-summary"
              variant="outline"
              disabled={disabled}
              className="h-11 w-full justify-between font-normal"
            />
          }
        >
          <span id="sealed-event-house-rules-summary" className="min-w-0 truncate">
            {sealedEventAllowances(value)}
          </span>
          <ChevronDown className="text-dim" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Format restrictions</DropdownMenuLabel>
            {options.filter((option) => !isNonMatchedPlayAllowance(option.id)).map((option) => item(option, !allowed(option.id)))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Lists may include</DropdownMenuLabel>
            {options.filter((option) => isNonMatchedPlayAllowance(option.id)).map((option) => item(option, allowed(option.id)))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <p className="text-xs text-dim">A list that breaks a ticked restriction or brings anything unticked can’t be sealed.</p>
    </div>
  )
}
