import { useMutation, useQuery } from '@tanstack/react-query'
import { reviewRosterSetup, verifySetupReview, type RosterSetupReview as SetupReview } from './rosterSetupReview'
import { SetupConsequences } from './SetupConsequences'
import { rulesVersionChoices } from './rulesVersionChoices'
import { type RosterDraft, rosterSetupOf } from './rosterDraft'
import { errorMessage } from '../../queryClient'
import { RulesVersionLabel } from '../../components/RulesVersionLabel'
import { prepareFactionUnits } from '../../functions'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  allowsPointsBudget,
  type BattleSize,
  borrowedDispositionError,
  customPointsBudget,
  detachmentLimit,
  type FormatRuleId,
  battleSizeOptionLabel,
  GAME_SIZES,
  optionalRules,
  pickedOptionalRules,
  type OptionalRuleId,
  BORROWED_DISPOSITION_BUDGET,
  plays,
  pointsBudgetError,
  ROSTER_NAME_MAX_LENGTH,
} from '../../../core/battle'
import { rosterLabel } from '../../../core/rosterLabel'
import { ROSTER_VISIBILITIES, type RosterVisibility } from '../../../core/savedRoster'
import { VISIBILITY_NAME, visibilityDetail, visibilityReach } from './visibility'
import { factionQuery } from '../../queries'
import { advanceOnboarding } from '../onboarding/onboarding'
import { SearchableSelect, type SearchableGroup } from '../../components/SearchableSelect'
import { PointsTotalError, PointsTotalInput } from '../../components/PointsTotalInput'
import { OptionalRulesDialog } from './OptionalRulesDialog'
import { dispositionsFor, dispositionTag } from '../../components/rosterSetup'
import { type CatalogueEdition, rulesVersionLabel } from '../../../core/catalogueEdition'
import { currentCatalogueFamilyId } from '../../../core/retiredCatalogueIds'
import { Problem } from '../../components/Problem'
import { COMBAT_PATROL, type CombatPatrol, isPatrolList, PATROL_LIMIT, PATROL_SIZE_KEY } from '../../../core/combatPatrol'
import { PatrolField } from './PatrolField'
import { ChoiceMark, DetachmentsField, detachmentChoice, FactionField } from './ArmyChoiceFields'

type Detachment = {
  id: string
  slug: string
  name: string
  points: number | null
  dispositions: readonly { id: string; name: string }[]
  /** Absent from faction data cached before the catalogue named one-per-army detachment limits. */
  exclusiveWith?: readonly { id: string; limit: string }[]
}

export type RosterSetupFaction = {
  id: string
  slug: string
  name: string
  displayName: string
  icon: string | null
  detachments: Detachment[]
  /** Set for a faction whose own rules replace Detachment selection, as a Titan army's do: it takes no Detachment. */
  withoutDetachments?: { dispositions: readonly { id: string; name: string }[] }
  /** The battle sizes its rules version records; absent from faction data cached before they were served. */
  battleSizes?: readonly BattleSize[]
  /** The Combat Patrols it can take; absent where it has none, or from faction data cached before they were served. */
  patrols?: readonly CombatPatrol[]
  edition?: CatalogueEdition | null
  rulesName?: string
  isDefault?: boolean
}

export type RosterSetupFactionOption = Omit<RosterSetupFaction, 'detachments' | 'withoutDetachments' | 'patrols'> & {
  patrolNames?: readonly { id: string }[]
}

export type RosterSetup = {
  name: string
  catalogueId: string
  detachmentIds: string[]
  disposition: string | null
  limit: number
  /** Points agreed in place of the battle size's total; the battle size still sets every other limit. */
  pointsBudget: number | null
  /** The battle size's restrictions this roster is playing without. */
  waivedRules: FormatRuleId[]
  /** The homebrew this roster picked, none of it played unless it is named here. */
  optionalRules: OptionalRuleId[]
  /** The detachment whose Force Disposition this roster borrows under the KOTC optional rule. */
  borrowedDetachmentId: string | null
  visibility: RosterVisibility
}

type Props = {
  open: boolean
  mode?: 'create' | 'edit' | 'convert'
  sourceCatalogueId?: string
  onOpenChange: (open: boolean) => void
  factionOptions: RosterSetupFactionOption[]
  initialFaction?: RosterSetupFaction | null
  value: RosterSetup
  onDraftChange?: (value: RosterSetup) => void
  hasUnits: boolean
  /**
   * What an unnamed list would be called, when the caller already knows.
   *
   * The units are the half of a label this dialog cannot see, so the builder hands
   * over the one it priced and the library falls back to the setup alone.
   */
  namePlaceholder?: string
  reviewSource?: RosterDraft | string
  onSave: (value: RosterSetup, review?: SetupReview, options?: { keepOriginal: boolean }) => void | Promise<void>
  /** A conversion of a saved roster can leave it as it was and save the result as a variant instead. */
  canKeepOriginal?: boolean
  pending?: boolean
  saveError?: string
  /** A visitor's list, which stays private until an account saves it, so its access is shown but not chosen. */
  guest?: boolean
  /** The list is started to take a unit, which a Combat Patrol never does. */
  forUnit?: boolean
}

const PATROL_CHOICE = { label: COMBAT_PATROL, value: PATROL_SIZE_KEY }
const POINTS_CHOICES = GAME_SIZES.map((size) => ({ label: battleSizeOptionLabel(size), value: String(size.limit) }))
const POINTS_SIZES: SearchableGroup[] = [{ label: '', items: POINTS_CHOICES }]
const ALL_SIZES: SearchableGroup[] = [{ label: '', items: [PATROL_CHOICE, ...POINTS_CHOICES] }]
/** A saved patrol stays one: its units are its own, so another size would have none of them to keep. */
const PATROL_SIZE: SearchableGroup[] = [{ label: '', items: [PATROL_CHOICE] }]

export function RosterSetupDialog({
  open,
  mode = 'edit',
  sourceCatalogueId,
  onOpenChange,
  factionOptions,
  initialFaction,
  value,
  onDraftChange,
  hasUnits,
  namePlaceholder,
  onSave,
  reviewSource,
  pending = false,
  saveError,
  guest = false,
  canKeepOriginal = false,
  forUnit = false,
}: Props) {
  const [draft, setDraft] = useState(value)
  const [budgetText, setBudgetText] = useState(value.pointsBudget == null ? '' : String(value.pointsBudget))
  const [review, setReview] = useState<SetupReview | null>(null)
  const [keepOriginal, setKeepOriginal] = useState(false)
  const keepOriginalId = useId()
  // Changing the rules version can leave the original as it was, from either the setup or the out-of-date notice.
  const offerKeepOriginal = canKeepOriginal && mode !== 'create' && draft.catalogueId !== (sourceCatalogueId ?? value.catalogueId)
  const reviewing = useMutation({ mutationFn: (setup: RosterSetup) => reviewRosterSetup(reviewSource!, setup), onSuccess: setReview })
  const confirming = useMutation({
    mutationFn: async () => {
      if (!review) return
      await verifySetupReview(review)
      await onSave(rosterSetupOf(review.candidate), review, { keepOriginal: offerKeepOriginal && keepOriginal })
    },
  })
  const [editingOptionalRules, setEditingOptionalRules] = useState(false)
  const { data: loadedFaction } = useQuery({
    ...factionQuery(draft.catalogueId),
    enabled: open && Boolean(draft.catalogueId) && initialFaction?.id !== draft.catalogueId,
  })
  const faction = loadedFaction ?? (initialFaction?.id === draft.catalogueId ? initialFaction : null)

  useEffect(() => {
    if (open && draft.catalogueId) prepareFactionUnits(draft.catalogueId)
  }, [open, draft.catalogueId])

  const changeDraft = (next: RosterSetup) => {
    setDraft(next)
    onDraftChange?.(next)
  }

  const loadingFaction = Boolean(draft.catalogueId && !faction)
  const [patrolSize, setPatrolSize] = useState(isPatrolList(value))
  // The size shows only where the army data has patrols to take at it.
  const patrolsOffered = factionOptions.some((option) => option.patrolNames?.length)
  // A faction's only patrol is its choice already, as a list's only Force Disposition is.
  const patrol = patrolSize
    ? (faction?.patrols?.find((candidate) => candidate.id === draft.detachmentIds[0]) ??
      (faction?.patrols?.length === 1 ? faction.patrols[0] : undefined))
    : undefined
  const { selected, unavailableIds: unavailableDetachmentIds, spent, pointsError, toggled } = detachmentChoice(faction, draft)
  // The King of the Colosseum optional rule. Nothing offers it unasked: a roster only sees it
  // at a size that plays it, and it borrows a disposition alone — never the detachment's
  // rules, enhancements or stratagems.
  const ownPoints = selected.some((detachment) => detachment.points == null) ? null : spent
  const offeredOptionalRules = optionalRules(draft.limit)
  const pickedRules = pickedOptionalRules(draft.limit, draft.optionalRules)
  const borrowing = plays(draft.optionalRules, 'kotc-borrowed-disposition')
  const borrowable = borrowing
    ? (faction?.detachments ?? []).filter(
        (detachment) =>
          !draft.detachmentIds.includes(detachment.id) &&
          detachment.points != null &&
          ownPoints !== null &&
          ownPoints + detachment.points <= BORROWED_DISPOSITION_BUDGET,
      )
    : []
  const borrowed = borrowable.find((detachment) => detachment.id === draft.borrowedDetachmentId) ?? null
  const borrowedError = borrowedDispositionError(
    draft.limit,
    draft.optionalRules,
    { points: ownPoints },
    draft.borrowedDetachmentId ? { points: borrowed?.points ?? null } : null,
  )
  const takesNone = faction?.withoutDetachments
  const dispositions =
    takesNone?.dispositions ??
    dispositionsFor(faction?.detachments ?? [], borrowed ? [...draft.detachmentIds, borrowed.id] : draft.detachmentIds)
  const selectedDisposition = dispositions.length === 1 ? (dispositions[0]?.id ?? null) : draft.disposition
  const placeholder =
    namePlaceholder ||
    rosterLabel({
      factionName: faction?.displayName ?? factionOptions.find((entry) => entry.id === draft.catalogueId)?.displayName,
      detachmentNames: selected.map((detachment) => detachment.name),
      limit: draft.limit,
    })
  const factionChanged = currentCatalogueFamilyId(value.catalogueId) !== currentCatalogueFamilyId(draft.catalogueId)
  const editions = rulesVersionChoices(factionOptions, draft.catalogueId, sourceCatalogueId, value.catalogueId)

  const toggleDetachment = (id: string) => {
    advanceOnboarding('roster', 'roster-detachment', 'roster-optional-rules')
    const ids = toggled(id)
    const offered = dispositionsFor(faction?.detachments ?? [], ids)
    changeDraft({
      ...draft,
      detachmentIds: ids,
      disposition:
        offered.length === 1
          ? (offered[0]?.id ?? null)
          : offered.some((entry) => entry.id === draft.disposition)
            ? draft.disposition
            : null,
    })
  }

  const typedBudget = (text: string) => (text.trim() ? Number(text) : null)
  const savedBudget = (limit: number, text: string) => {
    const budget = typedBudget(text)
    return pointsBudgetError(limit, budget) ? null : customPointsBudget(limit, budget)
  }
  const budgetError = budgetText.trim() ? pointsBudgetError(draft.limit, typedBudget(budgetText)) : null
  const changeBudget = (text: string) => {
    setBudgetText(text)
    changeDraft({ ...draft, pointsBudget: savedBudget(draft.limit, text) })
  }
  const changeSize = (next: string) => {
    advanceOnboarding('roster', 'roster-size', 'roster-detachment')
    const toPatrol = next === PATROL_SIZE_KEY
    setPatrolSize(toPatrol)
    const limit = toPatrol ? PATROL_LIMIT : Number(next)
    // A points limit the player typed survives a change of size, unless the new size takes none or it was the old size's total.
    const typed = typedBudget(budgetText)
    const text = allowsPointsBudget(limit) && typed !== draft.limit ? budgetText : ''
    setBudgetText(text)
    changeDraft({
      ...draft,
      limit,
      pointsBudget: savedBudget(limit, text),
      detachmentIds: toPatrol || patrolSize ? [] : draft.detachmentIds.slice(0, detachmentLimit(limit, draft.waivedRules)),
      disposition: limit === draft.limit ? draft.disposition : null,
    })
  }

  const title = mode === 'create' ? 'Create roster' : mode === 'convert' ? 'Convert rules version' : 'Edit roster setup'
  // The form shows what is left to choose, so the disabled action says nothing of its own.
  const incomplete =
    !draft.catalogueId ||
    loadingFaction ||
    (mode === 'convert' && draft.catalogueId === (sourceCatalogueId ?? value.catalogueId)) ||
    Boolean(budgetError) ||
    (patrolSize ? !patrol : (!draft.detachmentIds.length && !takesNone) || unavailableDetachmentIds.length > 0 || Boolean(pointsError))
  const description = (
    <>
      {mode === 'create'
        ? patrolSize
          ? 'Choose the army and its Combat Patrol.'
          : 'Choose the army and its rules before adding units.'
        : mode === 'convert'
          ? 'Convert this roster to another rules version. Your units and choices are kept and checked against its rules.'
          : 'Set the roster identity and the rules that shape its available units.'}
      {guest ? (
        <>
          {' '}
          Already have an account?{' '}
          <Link to="/sign-in" search={{ next: '/rosters' }} className="text-info underline-offset-4 hover:underline">
            Sign in
          </Link>
        </>
      ) : null}
    </>
  )
  const fields = (
    <div className="space-y-5">
      <div className={`grid gap-4 ${editions.length > 1 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <div data-onboarding="setup-faction">
          <FactionField
            id="setup-faction"
            open={open}
            disabled={mode === 'convert'}
            factionOptions={factionOptions}
            faction={faction}
            catalogueId={draft.catalogueId}
            onChange={(catalogueId) => {
              advanceOnboarding('roster', 'roster-faction', 'roster-size')
              changeDraft({
                ...draft,
                catalogueId,
                detachmentIds: [],
                disposition: null,
              })
            }}
          />
        </div>
        {editions.length > 1 ? (
          <div>
            <Label className="eyebrow block" htmlFor="setup-edition">
              Rules version
            </Label>
            <SearchableSelect
              id="setup-edition"
              ariaLabel="Rules version"
              placeholder="Choose a rules version"
              popupClassName="min-w-80 max-w-[calc(100vw-2rem)]"
              value={draft.catalogueId}
              groups={[
                {
                  label: '',
                  items: editions.map((entry) => ({
                    value: entry.id,
                    label: rulesVersionLabel(entry),
                    content: <RulesVersionLabel faction={entry} />,
                  })),
                },
              ]}
              onValueChange={(catalogueId) => changeDraft({ ...draft, catalogueId })}
              className="mt-1 h-11"
            />
            {hasUnits && value.catalogueId !== draft.catalogueId && !factionChanged ? (
              <p className="mt-2 text-sm text-dim">
                Your units and choices will be checked against this rules version. Unavailable choices remain in the list until you replace
                them.
              </p>
            ) : null}
          </div>
        ) : null}

        <div data-onboarding="setup-size">
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <Label className="eyebrow block" htmlFor="setup-size">
                Battle size
              </Label>
              <SearchableSelect
                id="setup-size"
                disabled={mode === 'convert'}
                ariaLabel="Battle size"
                value={patrolSize ? PATROL_SIZE_KEY : String(draft.limit)}
                groups={mode === 'create' && patrolsOffered && !forUnit ? ALL_SIZES : patrolSize ? PATROL_SIZE : POINTS_SIZES}
                onValueChange={changeSize}
                placeholder="Battle size"
                popupClassName="min-w-[min(22rem,var(--available-width))]"
                className="mt-1 h-11 w-full"
              />
            </div>
            {allowsPointsBudget(draft.limit) ? (
              <div>
                <Label className="eyebrow block" htmlFor="setup-budget">
                  Points limit
                </Label>
                <PointsTotalInput
                  id="setup-budget"
                  className="mt-1"
                  limit={draft.limit}
                  value={budgetText}
                  error={budgetError}
                  disabled={mode === 'convert'}
                  onChange={changeBudget}
                />
              </div>
            ) : null}
          </div>
          <PointsTotalError id="setup-budget" error={budgetError} />
        </div>
      </div>

      {patrolSize ? (
        <PatrolField
          factionName={faction?.displayName}
          patrols={faction?.patrols}
          chosenId={patrol?.id}
          onChoose={({ id }) => changeDraft({ ...draft, detachmentIds: [id], disposition: null })}
        />
      ) : (
        <DetachmentsField
          key={draft.catalogueId}
          open={open}
          faction={faction}
          setup={draft}
          onToggle={toggleDetachment}
          onRemoveUnavailable={() =>
            changeDraft({
              ...draft,
              detachmentIds: selected.map((detachment) => detachment.id),
              disposition: null,
            })
          }
        />
      )}

      {offeredOptionalRules.length ? (
        <div data-onboarding="setup-optional-rules">
          <h3 className="rubric">Optional rules</h3>
          <div className="phone-bleed mt-2">
            <button
              type="button"
              onClick={() => setEditingOptionalRules(true)}
              className="flex min-h-12 w-full items-center justify-between gap-3 border-y border-edge bleed-px-2 py-2 text-left hover:bg-raised"
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium text-bone">
                  {pickedRules.length ? pickedRules.map((rule) => rule.label).join(', ') : 'None'}
                </span>
                <span className="mt-0.5 block text-xs text-dim">{offeredOptionalRules.length} available at this battle size</span>
              </span>
              <span className="shrink-0 text-xs text-info">Choose</span>
            </button>
          </div>
          {borrowedError ? <Problem className="mt-2">{borrowedError}</Problem> : null}
        </div>
      ) : null}

      {dispositions.length && !patrolSize ? (
        <fieldset>
          <legend className="rubric">Force disposition</legend>
          <p className="mt-1 text-xs text-dim">
            {dispositions.length > 1
              ? 'Your detachments offer these. You choose one before each battle, or when you seal the list for an event. Pick one now to have it chosen already.'
              : 'Your Force disposition helps decide your primary mission in battle.'}
          </p>
          <div className="phone-bleed mt-2 grid border-t border-edge sm:grid-cols-2 sm:gap-x-4">
            {dispositions.map((entry) => {
              const chosen = selectedDisposition === entry.id
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    if (dispositions.length > 1) changeDraft({ ...draft, disposition: chosen ? null : entry.id })
                  }}
                  aria-pressed={chosen}
                  className={`flex min-h-12 items-center gap-3 border-b border-edge bleed-px-2 text-left transition-colors ${chosen ? 'bg-parchment/6' : 'hover:bg-raised'}`}
                >
                  <ChoiceMark chosen={chosen} />
                  <span className={dispositionTag(entry.id)}>{entry.name}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
      ) : null}

      {/* A new roster is named from its army until the builder's List name renames it. */}
      {mode === 'create' ? null : (
        <div>
          <Label className="eyebrow block" htmlFor="setup-name">
            Roster name
          </Label>
          <Input
            id="setup-name"
            disabled={mode === 'convert'}
            value={draft.name}
            onChange={(event) => changeDraft({ ...draft, name: event.target.value })}
            placeholder={placeholder}
            maxLength={ROSTER_NAME_MAX_LENGTH}
            className="mt-1 h-11 text-base"
          />
          <p className="mt-1.5 text-xs text-dim">Leave this empty to name the list from your army.</p>
        </div>
      )}

      {/* A visitor's draft stays on their device, and signing up gives it the account's default access. */}
      {guest ? null : (
        <div>
          <Label className="eyebrow block" htmlFor="setup-visibility">
            Access
          </Label>
          <Select
            disabled={mode === 'convert'}
            value={draft.visibility}
            onValueChange={(visibility: RosterVisibility | null) => changeDraft({ ...draft, visibility: visibility ?? 'private' })}
          >
            <SelectTrigger id="setup-visibility" aria-describedby="setup-visibility-reach" className="mt-1 h-11 w-full">
              <SelectValue>
                {(visibility: unknown) => VISIBILITY_NAME[visibility as RosterVisibility] ?? VISIBILITY_NAME.private}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {ROSTER_VISIBILITIES.map((visibility) => (
                <SelectItem key={visibility} value={visibility}>
                  {visibilityDetail(visibility, patrolSize)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="setup-visibility-reach" className="mt-1.5 text-xs text-dim">
            {visibilityReach(draft.visibility, patrolSize)}
          </p>
        </div>
      )}
    </div>
  )
  const actions = (
    <>
      {saveError || reviewing.isError || confirming.isError ? (
        <Problem className="mr-auto self-center">
          Could not save roster: {saveError ?? errorMessage(reviewing.error ?? confirming.error)}
        </Problem>
      ) : null}
      <Button variant="outline" disabled={confirming.isPending} onClick={() => onOpenChange(false)}>
        Cancel
      </Button>
      {review ? (
        <Button
          variant="outline"
          disabled={confirming.isPending}
          onClick={() => {
            setReview(null)
            confirming.reset()
            reviewing.reset()
          }}
        >
          Back
        </Button>
      ) : null}
      <Button
        data-onboarding="setup-create"
        className="sm:min-w-40"
        disabled={pending || reviewing.isPending || confirming.isPending || (!review && incomplete)}
        onClick={() => {
          if (review) confirming.mutate()
          else {
            const setup = {
              ...draft,
              name: draft.name.trim(),
              disposition: patrolSize ? null : selectedDisposition,
              ...(patrol ? { detachmentIds: [patrol.id] } : {}),
            }
            if (reviewSource) reviewing.mutate(setup)
            else void onSave(setup)
          }
        }}
      >
        {review
          ? confirming.isPending
            ? 'Saving…'
            : 'Confirm changes'
          : reviewing.isPending
            ? 'Reviewing…'
            : loadingFaction
              ? 'Loading faction…'
              : pending
                ? mode === 'create'
                  ? 'Creating…'
                  : 'Saving…'
                : mode === 'create'
                  ? 'Create roster'
                  : mode === 'convert'
                    ? 'Convert roster'
                    : reviewSource
                      ? 'Review changes'
                      : 'Save changes'}
      </Button>
    </>
  )

  return (
    <>
      <OptionalRulesDialog
        open={editingOptionalRules}
        onOpenChange={setEditingOptionalRules}
        offered={offeredOptionalRules}
        picked={draft.optionalRules}
        onTogglePicked={(rule) => {
          const on = plays(draft.optionalRules, rule.id)
          changeDraft({
            ...draft,
            optionalRules: on ? draft.optionalRules.filter((id) => id !== rule.id) : [...draft.optionalRules, rule.id],
            // Dropping a rule drops what it bought, so a list cannot keep playing a
            // disposition it is no longer paying for.
            ...(on && rule.id === 'kotc-borrowed-disposition' ? { borrowedDetachmentId: null, disposition: null } : {}),
          })
        }}
        borrowable={borrowable}
        borrowedDetachmentId={draft.borrowedDetachmentId}
        borrowedError={borrowedError}
        onChooseBorrowed={(detachmentId) => changeDraft({ ...draft, borrowedDetachmentId: detachmentId, disposition: null })}
      />
      <Dialog open={open} onOpenChange={(next) => !confirming.isPending && onOpenChange(next)}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle className="text-2xl">{review ? 'Review roster changes' : title}</DialogTitle>
            <DialogDescription>{review ? 'Check the changes before saving.' : description}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {review ? (
              <>
                <SetupConsequences review={review} guest={guest} />
                {offerKeepOriginal ? (
                  <label htmlFor={keepOriginalId} className="mt-5 flex items-start justify-between gap-3 border-t border-edge pt-4">
                    <span>
                      <span className="block text-sm font-semibold">Keep the original</span>
                      <span className="block text-xs text-dim">
                        Leave this roster on its current rules and save the converted roster as a variant.
                      </span>
                    </span>
                    <Switch id={keepOriginalId} checked={keepOriginal} disabled={confirming.isPending} onCheckedChange={setKeepOriginal} />
                  </label>
                ) : null}
              </>
            ) : (
              fields
            )}
          </DialogBody>
          <DialogFooter className="flex-row flex-wrap items-center justify-end">{actions}</DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
