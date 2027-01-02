import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { allowsPointsBudget, battleSizeTitle, pointsBudgetError, pointsLabel } from '../../../core/battleFormat'
import { useBattleSizes } from '../../components/battleSizes'
import { useState, type ReactNode } from 'react'
import { PointsLimitField } from '../../components/PointsTotalInput'
import { BattleSizeField, SETUP_FIELD, SetupChevron } from '../../components/SetupPicker'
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
import { FieldRow, FieldRows } from '../../components/FieldRow'
import { Problem } from '../../components/Problem'
import { Segments } from '../../components/Segments'
import { sealedEventAllowances } from './sealedEvent'
import { asSentence } from '../../text'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/Menu'

type SealedEventRuleValue = {
  format: TableShape
  rosterLimit: number
  allowances: SealedEventAllowance[]
  /** A duel's own points total under its battle size, or null for the size's full points. */
  pointsBudget: number | null
} & SealedEventArmyPoints

/** Drops what a new format or size no longer offers, so the form never holds an allowance it does not show. */
const offeredAllowances = (rule: SealedEventRuleValue): SealedEventRuleValue => ({
  ...rule,
  allowances: offeredSealedEventAllowances(rule.format, rule.rosterLimit, rule.allowances),
  // An own points total is for duels only, and points per army for team shapes.
  pointsBudget: rule.format === '1v1' && allowsPointsBudget(rule.rosterLimit) ? rule.pointsBudget : null,
  soloPoints: rule.format === '2v1' ? rule.soloPoints : null,
  allyPoints: rule.format === '2v2' ? rule.allyPoints : null,
  sharedPoints: rule.format === '2v2' && rule.sharedPoints,
})

export const ROSTER_RULE: Partial<Record<TableShape, string>> = {
  '2v1': 'Players take the solo seat or a place in the pair, then seal a list for it.',
  '2v2': 'Players join one of two teams, then each seals a list. Team-wide limits are up to each team.',
}

export function SealedEventRuleFields({
  value,
  shapeLock,
  disabled,
  children,
  onChange,
}: {
  value: SealedEventRuleValue
  /** Why the format, size and a duel's own total can no longer change, while points per army and house rules still can. */
  shapeLock: string | null
  disabled: boolean
  /** More rows under the house rules. */
  children?: ReactNode
  onChange: (value: SealedEventRuleValue) => void
}) {
  const shapeDisabled = disabled || shapeLock !== null
  return (
    <>
      <Segments
        label="Battle format"
        value={value.format}
        options={TABLE_SHAPES.map((shape) => ({ value: shape, ...TABLE_SHAPE_LABELS[shape] }))}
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
      {ROSTER_RULE[value.format] ? <p className="text-xs text-dim">{ROSTER_RULE[value.format]}</p> : null}
      {shapeLock ? <p className="text-xs text-dim">{shapeLock}</p> : null}
      <FieldRows>
        {/* A format drops the total typed for another. */}
        <SealedEventRuleRows key={value.format} value={value} shapeDisabled={shapeDisabled} disabled={disabled} onChange={onChange} />
        {children}
      </FieldRows>
    </>
  )
}

/** The size, points and house rules lists are sealed under, which are all a one-on-one league chooses. */
export function SealedEventRuleRows({
  value,
  shapeDisabled,
  disabled,
  onChange,
}: {
  value: SealedEventRuleValue
  shapeDisabled: boolean
  disabled: boolean
  onChange: (value: SealedEventRuleValue) => void
}) {
  // The text is kept so a half-typed total stays as typed.
  const budgeted = value.format === '1v1' && allowsPointsBudget(value.rosterLimit)
  const battleSizes = useBattleSizes()
  const [budgetText, setBudgetText] = useState(value.pointsBudget === null ? '' : String(value.pointsBudget))
  const budgetError = budgetText.trim() ? pointsBudgetError(value.rosterLimit, Number(budgetText)) : null
  const pointsError = budgeted ? budgetError : sealedEventArmyPointsError(value.format, value)
  const resize = (rosterLimit: number) => {
    const next = offeredAllowances({ ...value, rosterLimit })
    if (next.pointsBudget === null) setBudgetText('')
    onChange(next)
  }

  return (
    <>
      <FieldRow
        label="Battle size"
        htmlFor="sealed-event-size"
        help={
          pointsError ? (
            <span className="text-destructive">{asSentence(pointsError)}</span>
          ) : (
            (sealedEventRosterSplit(value) ?? pointsLabel(value.pointsBudget ?? value.rosterLimit))
          )
        }
      >
        <BattleSizeField
          id="sealed-event-size"
          limit={value.rosterLimit}
          limits={value.format === '1v1' ? undefined : SEALED_EVENT_TEAM_ROSTER_LIMITS}
          value={battleSizeTitle(value.rosterLimit)}
          sizes={battleSizes}
          align="end"
          disabled={value.format === '1v1' ? shapeDisabled : disabled}
          busy={shapeDisabled}
          onChoose={resize}
        >
          {budgeted ? (
            <div>
              <PointsLimitField
                id="sealed-event-points-budget"
                limit={value.rosterLimit}
                value={budgetText}
                error={budgetError}
                disabled={shapeDisabled}
                onChange={(text) => {
                  setBudgetText(text)
                  onChange({ ...value, pointsBudget: text.trim() ? Number(text) : null })
                }}
              />
            </div>
          ) : null}
          {value.format === '1v1' ? null : <ArmyPointsFields value={value} disabled={disabled} onChange={onChange} />}
        </BattleSizeField>
      </FieldRow>
      <HouseRules value={value} disabled={disabled} onChange={onChange} />
    </>
  )
}

/**
 * A 2v1 pair spends its side's points between them, so only the solo player may be set apart; a box left empty plays an even
 * share of the battle size, which its placeholder shows.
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
  const solo = value.format === '2v1'
  const key = solo ? 'soloPoints' : 'allyPoints'
  const error = sealedEventArmyPointsError(value.format, value)
  const pairPoints = sealedEventSeatPoints(value, false)! * 2
  const splitExample = `such as ${(pairPoints / 2 - 100).toLocaleString('en')} and ${(pairPoints / 2 + 100).toLocaleString('en')}`
  return (
    <>
      <div>
        <Label htmlFor="sealed-event-army-points" className="eyebrow block">
          {solo ? 'Solo player’s points' : 'Points per army'}
        </Label>
        <Input
          id="sealed-event-army-points"
          inputMode="numeric"
          autoComplete="off"
          placeholder={String(sealedEventSeatPoints({ rosterLimit: value.rosterLimit }, solo))}
          value={value[key] === null ? '' : String(value[key])}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          className="mt-1 h-11 text-base"
          onChange={(event) => onChange({ ...value, [key]: event.target.value.trim() ? Number(event.target.value) : null })}
        />
        {error ? <Problem className="mt-1.5 text-xs">{asSentence(error)}</Problem> : null}
        <p className="mt-1.5 text-xs text-dim">
          {solo
            ? `The pair splits theirs however they agree, ${splitExample}.`
            : `Lists are built at the battle size or smaller.${value.sharedPoints ? '' : ' Allies bring lists saved to the same total.'}`}
        </p>
      </div>
      {solo ? null : (
        <label htmlFor="sealed-event-shared-points" className="flex items-start justify-between gap-3">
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
      )}
    </>
  )
}

/** A ticked restriction is enforced, while ticked Legends, Crucible and custom units are what lists may bring. */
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
    <FieldRow label="House rules" htmlFor="sealed-event-house-rules">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              id="sealed-event-house-rules"
              aria-describedby="sealed-event-house-rules-summary"
              disabled={disabled}
              className={cn(SETUP_FIELD, 'max-w-3/5 min-w-0 shrink gap-1.5')}
            />
          }
        >
          <span id="sealed-event-house-rules-summary" className="min-w-0 truncate">
            {sealedEventAllowances(value)}
          </span>
          <SetupChevron />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Lists must follow</DropdownMenuLabel>
            {options.filter((option) => !isNonMatchedPlayAllowance(option.id)).map((option) => item(option, !allowed(option.id)))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Lists may include</DropdownMenuLabel>
            {options.filter((option) => isNonMatchedPlayAllowance(option.id)).map((option) => item(option, allowed(option.id)))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </FieldRow>
  )
}
