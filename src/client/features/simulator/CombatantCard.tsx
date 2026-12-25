import { PICKER_POPUP } from './CombatControls'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useContext, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, Plus, ScrollText, Settings, WandSparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { MAX_COMBAT_MODELS } from '../../../core/combat'
import { modelCountChoices } from '../../../core/unitShape'
import { FactionLabel, FactionMark } from '../../components/FactionMark'
import { factionFor } from '../../factions'
import { showsOptionalDatasheet, useHiddenDatasheetSources } from '../../datasheetSources'
import { SearchableSelect } from '../../components/SearchableSelect'
import { combatLoadoutsQuery, combatUnitsQuery, factionIndexQuery, factionQuery, loadoutDatasheetsQuery } from '../../queries'
import { useBattleSizes } from '../../components/battleSizes'
import { Loadout } from '../rosters/builder/Loadout'
import { detachmentRuleOwners } from '../rosters/builder/useDetachmentRules'
import { frozenRulesBook } from '../../../shared/frozenArmyRules'
import { Stepper } from '../../components/Stepper'
import { CombatSurvivorControls } from './CombatSurvivorControls'
import { LoadoutOddsContext, LoadoutOddsStatus, LoadoutOptimizationContext, useOptionNote, useProfileNote } from './LoadoutOdds'
import { useLoadoutOdds } from './useLoadoutOdds'
import { namespaceLoadoutSpace } from '../../../core/combatLoadouts'
import { attachedProfilePrefix } from '../../../core/combatScenario'
import { WeaponProfileNote } from '../../components/DatasheetProfiles'
import type { Combatant } from './useCombatant'
import { useLoadoutOptimizer } from './useLoadoutOptimizer'
import { DetachmentPicker } from './DetachmentPicker'
import { type RosterNavigation, SideUnitPicker } from './SideUnitPicker'
import { OwnerName } from './rosterOwners'
import { attachedUnit } from '../../../core/attachedUnits'
import { rulesVersionLabel } from '../../../core/catalogueEdition'
import { Problem } from '../../components/Problem'
import { ControlTooltip } from '../../components/ControlTooltip'
import { countLabel, formatList } from '../../text'
import { DropdownMenuItem } from '../../components/Menu'

export function CombatantCard({
  side,
  combatant,
  rosters,
  heading = side,
  headingAction,
}: {
  side: string
  combatant: Combatant
  rosters?: RosterNavigation
  /** What the card is headed, where that says more than its side. */
  heading?: string
  headingAction?: ReactNode
}) {
  const [loadoutIndex, setLoadoutIndex] = useState<number | null>(null)
  const [survivorIndex, setSurvivorIndex] = useState<number | null>(null)
  const optimizer = useLoadoutOptimizer(combatant)
  const queryClient = useQueryClient()
  const factions = useQuery(factionIndexQuery())
  const catalogueUnits = useQuery({ ...combatUnitsQuery(), enabled: !combatant.roster || Boolean(rosters) })
  const hidden = useHiddenDatasheetSources()
  const attachmentOptions = combatant.sheets.data?.attachmentOptions.filter((option) => showsOptionalDatasheet(option, hidden)) ?? []
  const { unit, picks, edit, ready, pick, pickIndex, battleUnit } = combatant
  const companionSurvivors = combatant.companionSurvivors.find((member) => member.pickIndex === survivorIndex)
  const members = [pickIndex, ...attachedUnit(picks.positioned, pickIndex)]
    .filter((index) => !combatant.availablePicks || combatant.availablePicks[index])
    .map((index) => ({
      index,
      name:
        (index === pickIndex && battleUnit?.split ? battleUnit.name : undefined) ??
        combatant.price.data?.units[index]?.name ??
        combatant.sheets.data?.companions.find((member) => member.pickIndex === index)?.selected.name ??
        combatant.sheets.data?.attachmentOptions.find((option) => option.entryId === picks.positioned[index]?.entryId)?.name ??
        (picks.positioned[index] ? 'Loading…' : 'unit'),
      models:
        index === pickIndex
          ? combatant.models
          : (combatant.companionSurvivors.find((member) => member.pickIndex === index)?.models ??
            combatant.price.data?.units[index]?.size.models ??
            picks.positioned[index]?.models ??
            1),
    }))
  const totalModels = members.reduce((total, member) => total + member.models, 0)
  const indexedFaction = factions.data?.factions.find((entry) => entry.id === combatant.faction)
  // Exact root catalogue IDs are absent from the faction index, so a roster saved with one reads its own faction.
  const rosterFaction = useQuery({
    ...factionQuery(combatant.faction),
    enabled: combatant.roster && factions.isSuccess && !indexedFaction && !combatant.frozenFaction,
  })
  // A frozen army is named as its battle played it, ahead of whatever the index now files under its ID.
  const selectedFaction = combatant.frozenFaction ?? indexedFaction ?? (combatant.roster ? rosterFaction.data : undefined)
  const battleSizes = useBattleSizes(combatant.faction)
  const factionIcon = (catalogueId: string | undefined) => {
    const faction =
      (catalogueId ? factionFor(factions.data, catalogueId) : undefined) ??
      (catalogueId === combatant.faction ? selectedFaction : undefined)
    return faction ? <FactionMark faction={faction} size="sm" /> : undefined
  }
  const failed = !combatant.retired && (factions.isError || catalogueUnits.isError || combatant.price.isError || combatant.sheets.isError)
  const unavailable =
    picks.positioned.length > 0 &&
    ((combatant.price.isSuccess && !unit) || (combatant.sheets.isSuccess && !combatant.sheets.data?.selected))
  const models = combatant.models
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
  const selectedOutsideIndex =
    !combatant.roster &&
    ready &&
    pick &&
    unit &&
    !(catalogueUnits.data ?? []).some(
      (faction) => faction.catalogueId === combatant.faction && faction.units.some((entry) => entry.id === pick.entryId),
    )
      ? [
          {
            catalogueId: combatant.faction,
            name: selectedFaction ? `${selectedFaction.displayName} · ${rulesVersionLabel(selectedFaction)}` : 'Selected unit',
            units: [{ id: pick.entryId, name: unit.name, points: unit.points }],
            icon: factionIcon(combatant.faction),
          },
        ]
      : undefined
  const unitPicker = (
    <SideUnitPicker
      side={side}
      combatant={combatant}
      rosters={rosters}
      factionIcon={factionIcon}
      loading={Boolean(pick) && !ready}
      catalogue={{
        index: catalogueUnits.data ?? [],
        emptyText: catalogueUnits.isPending ? 'Loading units…' : undefined,
        extraBooks: selectedOutsideIndex,
        selected: pick && !combatant.roster ? { catalogueId: combatant.faction, entryId: pick.entryId } : undefined,
      }}
    />
  )
  const stepped = Boolean(battleUnit || !unit || unit.size.resizable)
  const unready = !pick ? 'Choose a unit first' : !ready ? 'Loading the unit…' : undefined
  const busy = optimizer.busy ? 'Wait for the optimization to finish' : unready
  const unscored =
    unready ??
    (optimizer.enabled
      ? undefined
      : combatant.sheets.data?.attachmentErrors.length
        ? 'Fix the attachments to optimize'
        : 'Choose a defender first')
  const warmLoadout = (index: number) => {
    const memberPick = picks.positioned[index]
    if (ready && memberPick)
      void queryClient
        .query(
          loadoutDatasheetsQuery(
            memberPick.catalogueId ?? combatant.catalogueId,
            memberPick.entryId,
            combatant.detachmentIds,
            picks.positioned,
            index,
            undefined,
            false,
            combatant.catalogueId,
          ),
        )
        .catch(() => undefined)
  }
  return (
    <div className="min-w-0 py-3">
      <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1" aria-label={`${side} unit actions`}>
        <div className="flex shrink-0 items-center gap-2">
          <h2 className="rubric">{heading}</h2>
          {!combatant.roster ? (
            <ControlTooltip
              label={
                busy ??
                (attachmentOptions.length
                  ? 'Add a leader, bodyguard squad or support unit'
                  : `Nothing can lead, join or support ${unit?.name ?? 'this unit'}`)
              }
            >
              <SearchableSelect
                ariaLabel={`${side} add attached unit`}
                placeholder="Add member"
                searchPlaceholder="Search unit members…"
                value=""
                disabled={Boolean(busy) || !attachmentOptions.length}
                trigger={<Plus className="size-4" aria-hidden />}
                className="size-7 shrink-0 justify-center p-0 text-primary"
                onValueChange={combatant.addAttachment}
                groups={(['bodyguard', 'leader', 'support'] as const).map((kind) => ({
                  label: kind === 'bodyguard' ? 'Squads' : kind === 'leader' ? 'Leaders' : 'Support',
                  items: attachmentOptions
                    .filter((option) => option.kind === kind)
                    .map((option) => ({
                      value: option.entryId,
                      label: option.name,
                      icon: factionIcon(option.factionSlug ?? option.catalogueId),
                    })),
                }))}
              />
            </ControlTooltip>
          ) : null}
          {headingAction}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {unit ? (
            <span className="flex min-h-5 items-center gap-2 whitespace-nowrap text-xs text-dim">
              <span>{countLabel(totalModels, 'model')}</span>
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
          )}
          {optimizer.available ? (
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
          ) : null}
        </div>
      </div>
      {/* A saved roster's caption under the unit names it instead. */}
      {combatant.roster && !(rosters && combatant.rosterName && combatant.shared) ? (
        <div className="mb-3 flex h-8 min-w-0 items-center gap-2 text-sm text-dim" aria-label={`${side} faction`}>
          {selectedFaction ? <FactionLabel faction={selectedFaction} /> : 'Loading faction…'}
          <span className="ml-auto text-xs text-faint">{battleUnit ? 'Battle' : 'Roster'}</span>
        </div>
      ) : null}
      <div className="min-h-8 space-y-2">
        <div className="space-y-1" aria-label={`${side} unit members`}>
          {members.map((member) => (
            <div
              key={member.index}
              // The stepper's cap hangs below it, so a member listed under it needs that room kept.
              className={`flex min-w-0 flex-wrap items-center gap-2 text-sm ${member.index === pickIndex && stepped && members.length > 1 ? 'pb-3' : ''}`}
              data-combat-member={member.name}
            >
              <div className="min-w-40 flex-1 [&_[data-slot=combobox-trigger]>span]:truncate">
                {member.index === pickIndex ? (
                  unitPicker
                ) : combatant.roster ? (
                  // A saved roster's attached units are fixed, so they read as names rather than choices.
                  <span className="flex h-8 min-w-0 items-center gap-1.5 px-2.5 text-bone" aria-label={`${side} ${member.name} unit`}>
                    {factionIcon(picks.positioned[member.index]?.catalogueId ?? combatant.faction)}
                    <span className="truncate">{member.name}</span>
                  </span>
                ) : (
                  <SearchableSelect
                    ariaLabel={`${side} ${member.name} unit`}
                    popupClassName={PICKER_POPUP}
                    placeholder={member.name}
                    loading={!ready}
                    value={picks.positioned[member.index]?.entryId ?? ''}
                    disabled={!ready || optimizer.busy}
                    searchPlaceholder="Search leaders and support…"
                    onValueChange={(entryId) => combatant.replaceAttachment(member.index, entryId)}
                    groups={[
                      {
                        label: 'Unit members',
                        items: combatant.sheets.data?.attachmentReplacements?.[member.index]
                          ?.filter((option) => showsOptionalDatasheet(option, hidden))
                          .map((option) => ({
                            value: option.entryId,
                            label: option.name,
                            icon: factionIcon(option.factionSlug ?? option.catalogueId),
                          })) ?? [
                          {
                            value: picks.positioned[member.index]?.entryId ?? '',
                            label: member.name,
                            icon: factionIcon(
                              combatant.sheets.data?.companions.find((companion) => companion.pickIndex === member.index)?.selected
                                .referenceRoute?.catalogueId ?? picks.positioned[member.index]?.catalogueId,
                            ),
                          },
                        ],
                      },
                    ]}
                  />
                )}
              </div>
              <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center gap-2">
                {member.index === pickIndex && stepped ? (
                  <Stepper
                    label={`${side.toLowerCase()} models`}
                    countLabel={`${side} models`}
                    count={pick ? models : null}
                    loading={Boolean(pick) && !unit}
                    onRemove={
                      unit && unit.entryId === pick?.entryId && fewer < models && fewer >= (battleUnit ? 1 : unit.size.min)
                        ? () =>
                            battleUnit ? combatant.setHealth({ models: fewer }) : edit.resize(pickIndex, (count) => nextSize(count, -1))
                        : undefined
                    }
                    onAdd={
                      unit && unit.entryId === pick?.entryId && more > models && more <= maximum
                        ? () =>
                            battleUnit
                              ? combatant.setHealth({ models: more })
                              : edit.resize(pickIndex, (count) => Math.min(maximum, nextSize(count, 1)))
                        : undefined
                    }
                    blocked={unit && unit.entryId === pick?.entryId ? maximumReason : null}
                    choices={
                      unit && unit.entryId === pick?.entryId
                        ? modelCountChoices(battleUnit ? { min: 1, max: maximum } : { ...unit.size, max: maximum })
                        : undefined
                    }
                    onChoose={(count) => (battleUnit ? combatant.setHealth({ models: count }) : edit.resize(pickIndex, () => count))}
                  />
                ) : (
                  <span
                    aria-label={member.index === pickIndex ? `${side} models` : `${side} ${member.name} models`}
                    aria-busy={!combatant.price.data?.units[member.index]}
                    className={`readout shrink-0 text-center text-sm text-dim ${stepped ? 'w-[5.5rem]' : 'w-8'}`}
                  >
                    {combatant.price.data?.units[member.index] ? (
                      member.models
                    ) : (
                      <span aria-hidden className="inline-block h-4 w-5 animate-pulse bg-muted align-middle" />
                    )}
                  </span>
                )}
                {member.index === pickIndex && !combatant.roster ? (
                  <DetachmentPicker
                    side={side}
                    options={combatant.detachmentOptions ?? []}
                    value={combatant.detachmentIds}
                    limit={combatant.limit}
                    battleSizes={battleSizes}
                    unavailable={
                      busy ??
                      (!combatant.detachmentOptions
                        ? 'Loading detachments…'
                        : combatant.detachmentOptions.length
                          ? undefined
                          : 'This faction has no detachments')
                    }
                    onChange={combatant.selectDetachments}
                  />
                ) : null}
                <ControlTooltip
                  label={
                    unready ?? (member.index === pickIndex ? 'Choose weapons and wargear' : `Choose ${member.name}’s weapons and wargear`)
                  }
                >
                  <Button
                    variant="outline"
                    size="icon-sm"
                    disabled={!ready}
                    onPointerEnter={() => warmLoadout(member.index)}
                    onFocus={() => warmLoadout(member.index)}
                    aria-label={member.index === pickIndex ? 'Loadout' : `${side} ${member.name} loadout`}
                    data-onboarding={side === 'Attacker' && member.index === pickIndex ? 'simulator-loadout' : undefined}
                    onClick={() => setLoadoutIndex(member.index)}
                  >
                    <Settings className="size-4" aria-hidden />
                  </Button>
                </ControlTooltip>
                {battleUnit &&
                (member.index === pickIndex
                  ? models < battleUnit.startingModels
                  : combatant.companionSurvivors.some(
                      (candidate) =>
                        candidate.pickIndex === member.index &&
                        candidate.models < candidate.original.reduce((total, carrier) => total + carrier.models, 0),
                    )) ? (
                  <ControlTooltip label="Choose which models are still alive">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={member.index === pickIndex ? undefined : `${side} ${member.name} survivors`}
                      onClick={() => setSurvivorIndex(member.index)}
                    >
                      Survivors
                    </Button>
                  </ControlTooltip>
                ) : null}
                {!combatant.roster ? (
                  <ControlTooltip
                    label={
                      busy ??
                      (members.length < 2 ? 'A unit can’t be empty; choose a different one instead' : `Remove ${member.name} from the unit`)
                    }
                  >
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={members.length < 2 || !ready || optimizer.busy}
                      aria-label={`Remove ${side.toLowerCase()} ${member.name}`}
                      onClick={() => combatant.removeMember(member.index)}
                    >
                      <X aria-hidden />
                    </Button>
                  </ControlTooltip>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        {rosters && combatant.rosterName && combatant.shared ? (
          <RosterCaption side={side} name={combatant.rosterName} combatant={combatant} rosters={rosters} />
        ) : null}
        {!unit && unavailable && !failed ? (
          <p className="text-sm text-faint">This unit cannot be configured. Choose another unit.</p>
        ) : null}
      </div>
      {optimizer.error ? <Problem className="mt-2 text-xs">{optimizer.error}</Problem> : null}
      {optimizer.notice ? (
        <output aria-live="polite" className="mt-2 block text-xs text-dim">
          {optimizer.notice}
        </output>
      ) : null}
      {combatant.sheets.data?.attachmentErrors.length ? (
        <p role="alert" className="mt-2 text-xs text-discarded">
          {combatant.sheets.data.attachmentErrors.map((error) => `${error.entryName}: ${error.message}`).join(' · ')}
        </p>
      ) : null}
      {battleUnit?.wounds && battleUnit.wounds > 1 ? (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-dim">
          <span>Wounded model · wounds left</span>
          <Stepper
            label={`${side.toLowerCase()} remaining wounds`}
            countLabel={`${side} remaining wounds`}
            count={battleUnit.wounds - combatant.damage}
            onRemove={combatant.damage < battleUnit.wounds - 1 ? () => combatant.setHealth({ damage: combatant.damage + 1 }) : undefined}
            onAdd={combatant.damage > 0 ? () => combatant.setHealth({ damage: combatant.damage - 1 }) : undefined}
            blocked="No wounds lost"
            reasonBeside
            choices={modelCountChoices({ min: 1, max: battleUnit.wounds })}
            onChoose={(left) => battleUnit.wounds && combatant.setHealth({ damage: battleUnit.wounds - left })}
          />
        </div>
      ) : null}
      {combatant.retired ? (
        <p className="mt-2 text-sm text-faint">The datasheet for the rules version this unit was played under is no longer available.</p>
      ) : null}
      {failed ? (
        <Problem className="mt-2">
          Unit data could not load.{' '}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void factions.refetch()
              if (!combatant.roster) void catalogueUnits.refetch()
              if (picks.positioned.length) void combatant.price.refetch()
              if (unit) void combatant.sheets.refetch()
            }}
          >
            Retry
          </Button>
        </Problem>
      ) : null}
      {!factions.isPending && !factions.data ? (
        <p className="mt-2 text-sm text-dim">
          Army data is not available yet.{' '}
          <Button size="sm" variant="outline" onClick={() => void factions.refetch()}>
            Retry
          </Button>
        </p>
      ) : null}
      <Dialog
        open={survivorIndex !== null}
        onOpenChange={(open) => {
          if (!open) setSurvivorIndex(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{side} survivors</DialogTitle>
          </DialogHeader>
          <DialogBody>
            {combatant.sheets.data ? (
              <CombatSurvivorControls
                key={companionSurvivors?.allocationKey ?? combatant.allocationKey}
                original={companionSurvivors?.original ?? combatant.sheets.data.carriers}
                models={companionSurvivors?.models ?? models}
                selected={companionSurvivors ? companionSurvivors.selected : combatant.survivors}
                onSelect={(carriers) => {
                  if (companionSurvivors) combatant.setAllocation(companionSurvivors.allocationKey, carriers)
                  else combatant.setSurvivors(carriers)
                  setSurvivorIndex(null)
                }}
              />
            ) : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
      <Dialog
        open={loadoutIndex !== null}
        onOpenChange={(open) => {
          if (!open) setLoadoutIndex(null)
        }}
      >
        <DialogContent size="md" fill>
          <DialogHeader>
            <DialogTitle className="min-w-0">
              {side} · {loadoutIndex === null ? 'Loadout' : (members.find((member) => member.index === loadoutIndex)?.name ?? 'Loadout')}
            </DialogTitle>
          </DialogHeader>
          <div className="min-h-0 min-w-0 flex-1" aria-busy={!ready}>
            {loadoutIndex !== null ? (
              <CombatMemberLoadout key={picks.picks[loadoutIndex]?.key} combatant={combatant} index={loadoutIndex} busy={optimizer.busy} />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Where a roster side's unit comes from, and the way back to choosing any datasheet. */
function RosterCaption({
  side,
  name,
  combatant,
  rosters,
}: {
  side: string
  name: string
  combatant: Combatant
  rosters: RosterNavigation
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-dim" aria-label={`${side} roster`}>
      <span className="flex min-w-0 flex-1 basis-32 items-center gap-2">
        <ScrollText className="size-4 shrink-0 text-info" aria-hidden />
        <span className="min-w-0 truncate">
          From <span className="text-bone">{name}</span>
          {combatant.detachmentNames.length ? ` · ${formatList(combatant.detachmentNames)}` : ''}
        </span>
      </span>
      {rosters.owner ? <OwnerName owner={rosters.owner} className="ml-auto shrink-0" /> : null}
      <ControlTooltip label="Use this unit without the roster">
        <Button
          variant="ghost"
          size="icon-sm"
          className={rosters.owner ? 'shrink-0' : 'ml-auto shrink-0'}
          aria-label={`Use ${side.toLowerCase()} unit without ${name}`}
          onClick={() => {
            const { roster: _roster, ...unit } = combatant.shared!
            rosters.replace({ ...unit, ...(combatant.detachmentIds.length ? { detachmentIds: [...combatant.detachmentIds] } : {}) })
          }}
        >
          <X aria-hidden />
        </Button>
      </ControlTooltip>
    </div>
  )
}

function CombatMemberLoadout({ combatant, index, busy }: { combatant: Combatant; index: number; busy: boolean }) {
  const mainOdds = useContext(LoadoutOddsContext)
  const context = useContext(LoadoutOptimizationContext)
  const primary = index === combatant.pickIndex
  const memberIndex = (combatant.sheets.data?.companions.findIndex((member) => member.pickIndex === index) ?? -1) + 1
  const prefix = primary ? '' : attachedProfilePrefix(index)
  const loadouts = useQuery({
    ...combatLoadoutsQuery({
      catalogueId: combatant.catalogueId,
      detachmentIds: combatant.detachmentIds,
      picks: combatant.picks.positioned,
      pickIndex: index,
    }),
    enabled: !primary && Boolean(context) && combatant.ready && !combatant.battleUnit,
    placeholderData: (previous, query) => (query?.queryKey[4] === index ? previous : undefined),
  })
  const memberOdds = useLoadoutOdds({
    space: !primary && loadouts.data ? namespaceLoadoutSpace(loadouts.data, prefix) : null,
    scoring: !primary && memberIndex && context?.scoring ? { ...context.scoring, memberIndex } : null,
    expected: context?.expected ?? { ranged: null, melee: null },
    pending: !combatant.ready && !combatant.price.isError && !combatant.sheets.isError,
  })
  return (
    <LoadoutOddsContext.Provider value={primary ? mainOdds : memberOdds}>
      <CombatMemberLoadoutEditor combatant={combatant} index={index} busy={busy} prefix={prefix} />
    </LoadoutOddsContext.Provider>
  )
}

function CombatMemberLoadoutEditor({
  combatant,
  index,
  busy,
  prefix,
}: {
  combatant: Combatant
  index: number
  busy: boolean
  prefix: string
}) {
  const optionNote = useOptionNote()
  const profileNote = useProfileNote(prefix)
  const unit = combatant.price.data?.units[index]
  const { frozenFaction, catalogueId } = combatant
  // A frozen army's Detachments are the ones its battle froze, read on the base rules version (see `ArmyLoadout`).
  const frozenRuleOwners = useMemo(
    () => (frozenFaction ? detachmentRuleOwners(frozenRulesBook(catalogueId), frozenFaction) : undefined),
    [frozenFaction, catalogueId],
  )
  return (
    <WeaponProfileNote.Provider value={profileNote}>
      <LoadoutOddsStatus />
      <Loadout
        catalogueId={combatant.picks.positioned[index]?.catalogueId ?? combatant.catalogueId}
        listCatalogueId={combatant.catalogueId}
        unit={unit ?? null}
        loading={!unit}
        detachmentIds={combatant.detachmentIds}
        picks={combatant.picks.positioned}
        pickIndex={index}
        controlsDisabled={!combatant.ready || busy}
        onChoose={(key, id) => combatant.edit.choose(index, key, id)}
        onSpread={(key, update) => combatant.edit.spread(index, key, update)}
        optionNote={optionNote}
        {...(frozenRuleOwners ? { detachmentRuleOwners: frozenRuleOwners } : {})}
      />
    </WeaponProfileNote.Provider>
  )
}
