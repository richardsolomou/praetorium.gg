import { PICKER_POPUP } from './CombatControls'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Plus, ScrollText, Settings, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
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
import { LoadoutOddsContext, LoadoutOddsStatus, LoadoutOptimizationContext, useOptionNote, useProfileNote } from './LoadoutOdds'
import { useLoadoutOdds } from './useLoadoutOdds'
import { namespaceLoadoutSpace } from '../../../core/combatLoadouts'
import { attachedUnit } from '../../../core/attachedUnits'
import { attachedProfilePrefix } from '../../../core/combatScenario'
import { WeaponProfileNote } from '../../components/DatasheetProfiles'
import { ModelsStepper, OptimizeControls, SurvivorsDialog, UnitTotals } from './CombatantCardParts'
import type { Combatant } from './useCombatant'
import { useLoadoutOptimizer } from './useLoadoutOptimizer'
import { DetachmentPicker } from './DetachmentPicker'
import { type RosterNavigation, SideUnitPicker } from './SideUnitPicker'
import { OwnerName } from './rosterOwners'
import { rulesVersionLabel } from '../../../core/catalogueEdition'
import { Problem } from '../../components/Problem'
import { ControlTooltip } from '../../components/ControlTooltip'
import { formatList } from '../../text'

const ATTACHMENT_WORDS = { bodyguard: 'squad', leader: 'leader', support: 'support' } as const

export function CombatantCard({
  side,
  combatant,
  rosters,
  heading = side,
  headingAction,
  offerTargets = false,
}: {
  side: string
  combatant: Combatant
  rosters?: RosterNavigation
  heading?: string
  headingAction?: ReactNode
  /** Offers the benchmark units while the side waits for its unit, once the other side has one. */
  offerTargets?: boolean
}) {
  const [loadoutIndex, setLoadoutIndex] = useState<number | null>(null)
  const [survivorIndex, setSurvivorIndex] = useState<number | null>(null)
  const optimizer = useLoadoutOptimizer(combatant)
  const queryClient = useQueryClient()
  const factions = useQuery(factionIndexQuery())
  const catalogueUnits = useQuery({ ...combatUnitsQuery(), enabled: !combatant.roster || Boolean(rosters) })
  const hidden = useHiddenDatasheetSources()
  const attachmentOptions = combatant.sheets.data?.attachmentOptions.filter((option) => showsOptionalDatasheet(option, hidden)) ?? []
  const { unit, picks, ready, pick, pickIndex, battleUnit } = combatant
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
  // The first unit moves the picker into the card it opens, which leaves the keyboard's place behind.
  const card = useRef<HTMLDivElement>(null)
  const wasEmpty = useRef(!pick)
  const empty = !pick
  useEffect(() => {
    if (wasEmpty.current && !empty && document.activeElement === document.body)
      card.current?.querySelector<HTMLElement>('[data-slot=combobox-trigger]')?.focus({ preventScroll: true })
    wasEmpty.current = empty
  }, [empty])
  const failed = !combatant.retired && (factions.isError || catalogueUnits.isError || combatant.price.isError || combatant.sheets.isError)
  const unavailable =
    picks.positioned.length > 0 &&
    ((combatant.price.isSuccess && !unit) || (combatant.sheets.isSuccess && !combatant.sheets.data?.selected))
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
      empty={!pick}
      offerTargets={offerTargets}
      catalogue={{
        index: catalogueUnits.data ?? [],
        emptyText: catalogueUnits.isPending ? 'Loading units…' : undefined,
        extraBooks: selectedOutsideIndex,
        selected: pick && !combatant.roster ? { catalogueId: combatant.faction, entryId: pick.entryId } : undefined,
      }}
    />
  )
  const stepped = Boolean(battleUnit || !unit || unit.size.resizable)
  const joinable = (['bodyguard', 'leader', 'support'] as const).filter((kind) => attachmentOptions.some((option) => option.kind === kind))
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
    <div ref={card} className="min-w-0 py-3">
      <div className={pick ? '' : 'rounded-xl border border-dashed border-runner bg-panel p-3.5'}>
        <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1" aria-label={`${side} unit actions`}>
          <div className="flex shrink-0 items-center gap-2">
            <h2 className="rubric">{heading}</h2>
            {headingAction}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <UnitTotals combatant={combatant} models={totalModels} />
          </div>
        </div>
        {/* A saved roster's caption under the unit names it instead. */}
        {combatant.roster && !(rosters && combatant.rosterName && combatant.shared) ? (
          <div className="mb-3 flex h-8 min-w-0 items-center gap-2 text-sm text-dim" aria-label={`${side} faction`}>
            {selectedFaction ? <FactionLabel faction={selectedFaction} /> : 'Loading faction…'}
            <span className="ml-auto text-xs text-faint">{battleUnit ? 'Battle' : 'Roster'}</span>
          </div>
        ) : null}
        {pick ? null : unitPicker}
      </div>
      {pick ? (
        <div className="min-h-8 space-y-2">
          <div className="space-y-2" aria-label={`${side} unit members`}>
            {members.map((member) => {
              const main = member.index === pickIndex
              const hurt =
                battleUnit &&
                (main
                  ? combatant.models < battleUnit.startingModels
                  : combatant.companionSurvivors.some(
                      (candidate) =>
                        candidate.pickIndex === member.index &&
                        candidate.models < candidate.original.reduce((total, carrier) => total + carrier.models, 0),
                    ))
              const survivors = hurt ? (
                <ControlTooltip label="Choose which models are still alive">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={main ? undefined : `${side} ${member.name} survivors`}
                    onClick={() => setSurvivorIndex(member.index)}
                  >
                    Survivors
                  </Button>
                </ControlTooltip>
              ) : null
              const loadout = (
                <ControlTooltip label={unready ?? (main ? 'Choose weapons and wargear' : `Choose ${member.name}’s weapons and wargear`)}>
                  <Button
                    variant="outline"
                    size={main ? 'sm' : 'icon-sm'}
                    disabled={!ready}
                    onPointerEnter={() => warmLoadout(member.index)}
                    onFocus={() => warmLoadout(member.index)}
                    aria-label={main ? undefined : `${side} ${member.name} loadout`}
                    data-onboarding={side === 'Attacker' && main ? 'simulator-loadout' : undefined}
                    onClick={() => setLoadoutIndex(member.index)}
                  >
                    <Settings aria-hidden />
                    {main ? 'Loadout' : null}
                  </Button>
                </ControlTooltip>
              )
              return (
                <div key={member.index} className="space-y-2 text-sm" data-combat-member={member.name}>
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="min-w-0 flex-1 [&_[data-slot=combobox-trigger]>span]:truncate">
                      {main ? (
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
                    {main ? null : (
                      <>
                        <span
                          aria-label={`${side} ${member.name} models`}
                          aria-busy={!combatant.price.data?.units[member.index]}
                          className="readout w-6 shrink-0 text-center text-sm text-dim"
                        >
                          {combatant.price.data?.units[member.index] ? (
                            member.models
                          ) : (
                            <span aria-hidden className="inline-block h-4 w-5 animate-pulse bg-muted align-middle" />
                          )}
                        </span>
                        {survivors}
                        {loadout}
                      </>
                    )}
                    {!combatant.roster && members.length > 1 ? (
                      <ControlTooltip label={busy ?? `Remove ${member.name} from the unit`}>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={!ready || optimizer.busy}
                          aria-label={`Remove ${side.toLowerCase()} ${member.name}`}
                          onClick={() => combatant.removeMember(member.index)}
                        >
                          <X aria-hidden />
                        </Button>
                      </ControlTooltip>
                    ) : null}
                  </div>
                  {main ? (
                    <div className="flex min-h-7 flex-wrap items-center gap-2">
                      {stepped ? (
                        <ModelsStepper side={side} combatant={combatant} />
                      ) : (
                        <span className="text-dim">
                          <span className="readout text-bone" aria-label={`${side} models`}>
                            {member.models}
                          </span>{' '}
                          <span>{member.models === 1 ? 'model' : 'models'}</span>
                        </span>
                      )}
                      {survivors}
                      <div className="ml-auto">{loadout}</div>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
          {rosters && combatant.rosterName && combatant.shared ? (
            <RosterCaption side={side} name={combatant.rosterName} combatant={combatant} rosters={rosters} />
          ) : null}
          {!combatant.roster || optimizer.available ? (
            <div className="flex flex-wrap items-center gap-2">
              {combatant.roster ? null : (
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
              )}
              {optimizer.available ? <OptimizeControls side={side} optimizer={optimizer} busy={busy} unscored={unscored} /> : null}
              {/* Last, as it is known only once the unit loads and would push the others. */}
              {!combatant.roster && joinable.length ? (
                <ControlTooltip label={busy ?? 'Add a leader, bodyguard squad or support unit'}>
                  <SearchableSelect
                    ariaLabel={`${side} add attached unit`}
                    placeholder="Add member"
                    searchPlaceholder="Search unit members…"
                    value=""
                    disabled={Boolean(busy)}
                    trigger={
                      <span className="flex items-center gap-1">
                        <Plus className="size-3.5" aria-hidden />
                        {joinable.length > 1 ? 'Add unit' : `Add ${ATTACHMENT_WORDS[joinable[0]!]}`}
                      </span>
                    }
                    className="h-7 w-auto shrink-0 rounded-md px-2 text-sm"
                    onValueChange={combatant.addAttachment}
                    groups={joinable.map((kind) => ({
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
            </div>
          ) : null}
          {!unit && unavailable && !failed ? (
            <p className="text-sm text-faint">This unit cannot be configured. Choose another unit.</p>
          ) : null}
        </div>
      ) : null}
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
      <SurvivorsDialog side={side} combatant={combatant} index={survivorIndex} onClose={() => setSurvivorIndex(null)} />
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
