import { ChevronDown, WandSparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MAX_COMBAT_MODELS } from '../../../core/combat'
import { modelCountChoices } from '../../../core/unitShape'
import { ControlTooltip } from '../../components/ControlTooltip'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DropdownMenuItem } from '../../components/Menu'
import { Stepper } from '../../components/Stepper'
import { countLabel } from '../../text'
import { CombatSurvivorControls } from './CombatSurvivorControls'
import type { Combatant } from './useCombatant'
import type { useLoadoutOptimizer } from './useLoadoutOptimizer'

type CombatantProps = { side: string; combatant: Combatant }

/** The models and points of the unit with everything attached to it, or their places while it loads. */
export function UnitTotals({ combatant, models }: { combatant: Combatant; models: number }) {
  const { unit, battleUnit, pick } = combatant
  return unit ? (
    <span className="flex min-h-5 items-center gap-2 whitespace-nowrap text-xs text-dim">
      <span>{countLabel(models, 'model')}</span>
      <span className="readout text-sm font-medium text-bone">
        {(battleUnit?.split?.points ?? unit.points) +
          (combatant.sheets.data?.companions ?? []).reduce(
            (total, member) => total + (combatant.price.data?.units[member.pickIndex]?.points ?? 0),
            0,
          )}{' '}
        pts
      </span>
    </span>
  ) : pick ? (
    <span aria-hidden className="flex min-h-5 items-center gap-2">
      <span className="h-4 w-14 animate-pulse bg-muted" />
      <span className="h-4 w-12 animate-pulse bg-muted" />
    </span>
  ) : (
    <span className="flex min-h-5 items-center gap-2 text-xs text-dim">
      <span className="w-14">— models</span>
      <span className="readout w-12 text-sm text-dim">— pts</span>
    </span>
  )
}

type OptimizeControlsProps = {
  side: string
  optimizer: ReturnType<typeof useLoadoutOptimizer>
  /** Why the unit cannot be changed now. */
  busy: string | undefined
  /** Why no loadout can be scored now. */
  unscored: string | undefined
}

export function OptimizeControls({ side, optimizer, busy, unscored }: OptimizeControlsProps) {
  return (
    <div data-onboarding={side === 'Attacker' ? 'simulator-optimize' : undefined} className="flex items-center">
      <ControlTooltip
        label={
          optimizer.busy
            ? 'Cancel optimization and keep improvements'
            : (unscored ?? 'Optimize the whole unit’s loadout for the best chance to destroy the defender')
        }
      >
        <Button
          size="sm"
          className="relative h-7 w-12 shrink-0 overflow-hidden rounded-r-none px-1 tabular-nums"
          disabled={!optimizer.enabled && !optimizer.busy}
          onClick={() => (optimizer.busy ? optimizer.cancel() : void optimizer.optimize())}
          aria-label={optimizer.busy ? `Cancel optimization, approximately ${optimizer.progress}% complete` : 'Optimize'}
        >
          {optimizer.busy ? <span>{optimizer.progress}%</span> : <WandSparkles className="size-4" aria-hidden />}
        </Button>
      </ControlTooltip>
      <ControlTooltip label={busy ?? unscored ?? 'Optimize for ranged or melee only'}>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                className="h-7 w-6 rounded-l-none border-l border-background/30 px-0"
                aria-label="Optimization options"
                disabled={!optimizer.enabled || optimizer.busy}
              />
            }
          >
            <ChevronDown className="size-3" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto">
            <DropdownMenuItem onClick={() => void optimizer.optimize('ranged')}>Optimize for ranged</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void optimizer.optimize('melee')}>Optimize for melee</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ControlTooltip>
    </div>
  )
}

/** Resizes a lone unit, or says how many of a battle's unit still stand. */
export function ModelsStepper({ side, combatant }: CombatantProps) {
  const { unit, pick, pickIndex, battleUnit, models, edit } = combatant
  const current = unit?.entryId === pick?.entryId ? unit : undefined
  const sizeLimit = battleUnit?.startingModels ?? unit?.size.max ?? 0
  const maximum = Math.min(MAX_COMBAT_MODELS, sizeLimit)
  const maximumReason =
    sizeLimit > MAX_COMBAT_MODELS
      ? `Simulator max ${MAX_COMBAT_MODELS} models`
      : `${battleUnit ? 'Started with' : 'Max'} ${countLabel(maximum, 'model')}`
  const nextSize = (count: number, direction: -1 | 1) =>
    !battleUnit && unit?.size.options
      ? ((direction === 1 ? unit.size.options.find((size) => size > count) : unit.size.options.findLast((size) => size < count)) ?? count)
      : count + direction
  const more = nextSize(models, 1)
  const fewer = nextSize(models, -1)
  return (
    <Stepper
      label={`${side.toLowerCase()} models`}
      countLabel={`${side} models`}
      count={pick ? models : null}
      loading={Boolean(pick) && !unit}
      onRemove={
        current && fewer < models && fewer >= (battleUnit ? 1 : current.size.min)
          ? () => (battleUnit ? combatant.setHealth({ models: fewer }) : edit.resize(pickIndex, (count) => nextSize(count, -1)))
          : undefined
      }
      onAdd={
        current && more > models && more <= maximum
          ? () =>
              battleUnit ? combatant.setHealth({ models: more }) : edit.resize(pickIndex, (count) => Math.min(maximum, nextSize(count, 1)))
          : undefined
      }
      blocked={current ? maximumReason : null}
      choices={current ? modelCountChoices(battleUnit ? { min: 1, max: maximum } : { ...current.size, max: maximum }) : undefined}
      onChoose={(count) => (battleUnit ? combatant.setHealth({ models: count }) : edit.resize(pickIndex, () => count))}
    />
  )
}

type SurvivorsDialogProps = CombatantProps & {
  /** The member whose survivors are chosen, or null while closed. */
  index: number | null
  onClose: () => void
}

export function SurvivorsDialog({ side, combatant, index, onClose }: SurvivorsDialogProps) {
  const companion = combatant.companionSurvivors.find((member) => member.pickIndex === index)
  return (
    <Dialog
      sheet="fit"
      open={index !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{side} survivors</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {combatant.sheets.data ? (
            <CombatSurvivorControls
              key={companion?.allocationKey ?? combatant.allocationKey}
              original={companion?.original ?? combatant.sheets.data.carriers}
              models={companion?.models ?? combatant.models}
              selected={companion ? companion.selected : combatant.survivors}
              onSelect={(carriers) => {
                if (companion) combatant.setAllocation(companion.allocationKey, carriers)
                else combatant.setSurvivors(carriers)
                onClose()
              }}
            />
          ) : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
