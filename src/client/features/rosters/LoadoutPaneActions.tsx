import { isWarlordToggle } from '../../../core/unitChoices'
import { Calculator, Camera, Crown, Ellipsis, FoldVertical, NotebookPen, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Datasheet } from '../../../contracts/catalogue'
import { countLabel } from '../../text'
import { FullDatasheetLink, FullDatasheetLinkLoading } from './FullDatasheetLink'
import type { FrozenRoster } from './ListBuilder'
import type { useRosterEdits } from './useRosterEdits'
import type { useRosterPrice } from './useRosterPrice'
import { UnitSizeStepper } from './builder/UnitSizeStepper'
import { EditPencil } from './builder/EditPencil'
import { BaseSizes, type PickBases } from './builder/BaseSizes'
import { baseNeeds } from './builder/baseNeeds'
import { useVsDataUnit } from '../../components/UnitFromVsData'
import { ModelPhotosLink, modelPhotosUrl } from '../../components/ModelPhotosLink'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { COMPACT_LOADOUTS_LABEL, CompactLoadoutToggle, useCompactLoadoutChange } from './CompactLoadoutToggle'
import {
  ANNOTATIONS_LABEL,
  AnnotatedDot,
  annotated,
  UnitAnnotations,
  UnitAnnotationsFromMenu,
  type UnitAnnotationsProps,
} from './builder/UnitAnnotations'
import { usePaneToolsFolded } from './builder/Pane'
import { CustomTag, focusAfterCustomising, UnitPoints } from './builder/CustomUnit'
import type { CustomUnit } from '../../../core/customUnits'

type LoadoutUnit = ReturnType<typeof useRosterPrice>['units'][number]

/** What the header says of a unit not in the list yet: what adding it would put there. */
export type PreviewFacts = {
  catalogueId: string
  /** How many models it starts with, where the list's price says. */
  models?: number
  points?: number | null
  /** Points beyond the list's room. */
  over: number | null
  /** Why it can't be added: `note` is what the header has room to show of `message`. */
  limit: { message: string; note: string | null } | null
}

/** Its bases name no models, since only a unit in the list has its models counted. */
function PreviewModels({ entryId, facts }: { entryId: string; facts: PreviewFacts }) {
  const unit = useVsDataUnit(facts.catalogueId, entryId)
  const models = facts.models ?? (unit?.sizes.length ? Math.min(...unit.sizes) : null)
  if (models === null) return null
  return (
    <BaseSizes needs={baseNeeds(unit?.bases, [], models)} models={models}>
      <span className="text-sm text-dim">{countLabel(models, 'model')}</span>
    </BaseSizes>
  )
}

/** Read draws no stepper, so its pencil switches to Edit, where the stepper takes the focus. */
export function LoadoutPaneActions({
  preview,
  building,
  canAdd,
  previewFacts,
  onAdd,
  pickBases,
  unit,
  frozenUnit,
  selected,
  requiredWarlord,
  edit,
  onEdit,
  custom = false,
  customisation,
  onDone,
}: {
  preview: { entryId: string } | null
  building: boolean
  canAdd: boolean
  previewFacts?: PreviewFacts
  onAdd: (entryId: string) => void
  pickBases: PickBases | null
  unit: LoadoutUnit | null
  frozenUnit: FrozenRoster['units'][number] | null
  selected: number | null
  requiredWarlord?: { name: string }
  edit: ReturnType<typeof useRosterEdits>['edit']
  /** Switches the list from Read to Edit; given only while the player reads a list they can edit. */
  onEdit?: () => void
  custom?: boolean
  customisation?: { custom?: CustomUnit; onChange?: (custom: CustomUnit) => void; settled?: boolean }
  /** Given only while customise mode is on. */
  onDone?: () => void
}) {
  // The pencil leaves with Read, so the stepper Edit draws in its place takes the focus.
  const stepper = useRef<HTMLSpanElement>(null)
  const focusStepper = useRef(false)
  useEffect(() => {
    if (!building || !focusStepper.current) return
    focusStepper.current = false
    stepper.current?.querySelector<HTMLElement>(`[aria-label$=" models"]`)?.focus()
  }, [building])
  const limitId = useId()
  const warlord = unit?.toggles.find(isWarlordToggle)
  const models = frozenUnit?.models ?? unit?.size.models ?? 0
  const bases =
    pickBases && unit && pickBases.entryId === unit.entryId && pickBases.pick === selected && pickBases.models === models
      ? pickBases.needs
      : null
  // A fielded unit keeps only its total, so its printed cost is the total less the customisation's points, which can't
  // be told for a total held at 0.
  const frozenPrinted = frozenUnit ? frozenUnit.points - (customisation?.custom?.points ?? 0) : 0
  const points = preview ? (
    previewFacts?.points == null ? null : (
      <UnitPoints points={previewFacts.points} over={previewFacts.over} />
    )
  ) : frozenUnit ? (
    <UnitPoints points={frozenUnit.points} printed={frozenUnit.points > 0 && frozenPrinted >= 0 ? frozenPrinted : undefined} />
  ) : unit ? (
    <UnitPoints
      points={unit.points}
      printed={unit.printedPoints}
      custom={customisation?.custom}
      onChange={customisation?.onChange}
      settled={customisation?.settled}
    />
  ) : null
  // Set a step further off than the row's gap so it reads apart from the count, and in one place so turning the mode on or off swaps them.
  const mark = preview ? null : onDone ? (
    <Button
      variant="outline"
      size="sm"
      // As tall as the model stepper's buttons beside it, in the Custom Gold of the pane's top edge.
      className="ml-1 h-6 border-custom bg-custom px-2 font-semibold text-void hover:bg-custom/85 hover:text-void dark:border-custom dark:bg-custom dark:hover:bg-custom/85"
      onClick={(event) => {
        focusAfterCustomising(event.currentTarget)
        onDone()
      }}
    >
      Done
    </Button>
  ) : custom ? (
    <CustomTag className="ml-1" />
  ) : null
  return (
    <>
      {preview ? (
        <span className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1.5">
          {building || onEdit ? (
            <Button
              size="sm"
              className="px-2"
              disabled={!canAdd}
              aria-describedby={previewFacts?.limit ? limitId : undefined}
              onClick={() => onAdd(preview.entryId)}
            >
              <Plus className="size-3" />
              Add to list
            </Button>
          ) : null}
          {previewFacts ? <PreviewModels entryId={preview.entryId} facts={previewFacts} /> : null}
          {previewFacts?.limit ? (
            <span className="text-xs text-discarded">
              {previewFacts.limit.note ? <span aria-hidden>{previewFacts.limit.note}</span> : null}
              <span id={limitId} className="sr-only">
                {previewFacts.limit.message}
              </span>
            </span>
          ) : null}
        </span>
      ) : unit ? (
        <span className="flex max-w-full shrink-0 flex-wrap items-center justify-start gap-x-3 gap-y-1.5">
          {warlord && building ? (
            <button
              type="button"
              title={
                requiredWarlord
                  ? `${requiredWarlord.name} must be your Warlord`
                  : `${warlord.selected ? 'Remove' : 'Make'} ${unit.name} Warlord`
              }
              aria-label={`${warlord.selected ? 'Remove' : 'Make'} ${unit.name} Warlord`}
              aria-pressed={warlord.selected}
              disabled={Boolean(requiredWarlord)}
              className={`${WARLORD} border ${warlord.selected ? 'border-parchment/60 bg-parchment/10 text-parchment' : requiredWarlord ? 'cursor-not-allowed border-edge text-faint' : 'border-edge text-dim hover:border-parchment/60 hover:text-bone'}`}
              onClick={() => selected !== null && edit.warlord(selected, warlord.key, !warlord.selected)}
            >
              <Crown className={`size-3.5 ${warlord.selected ? 'fill-current' : ''}`} />
              Warlord
            </button>
          ) : null}
          {warlord?.selected && !building ? (
            <span className={`${WARLORD} text-parchment`}>
              <Crown className="size-3.5 fill-current" /> Warlord
            </span>
          ) : null}
          {/* A frozen list costs what it was fielded at, whatever its datasheet is priced at now. */}
          {unit.size.resizable && building ? (
            <span ref={stepper} className="inline-flex">
              <UnitSizeStepper
                name={unit.name}
                size={unit.size}
                onResize={(step) => selected !== null && edit.resize(selected, step)}
                bases={bases}
              />
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <BaseSizes needs={bases} models={models}>
                <span className="text-sm text-dim">{countLabel(models, 'model')}</span>
              </BaseSizes>
              {unit.size.resizable && onEdit ? (
                <EditPencil
                  label={`Change how many models ${unit.name} fields`}
                  tooltip="Change the model count in Edit"
                  onClick={() => {
                    focusStepper.current = true
                    onEdit()
                  }}
                />
              ) : null}
            </span>
          )}
          {mark}
        </span>
      ) : frozenUnit ? (
        // The list as fought, before the price behind it has said anything.
        <span className="flex shrink-0 flex-wrap items-center justify-start gap-x-3 gap-y-1.5">
          <span className="text-sm text-dim">{countLabel(frozenUnit.models, 'model')}</span>
          {mark}
        </span>
      ) : (
        // Before the unit is priced, Done stays in reach on its own.
        mark
      )}
      {points}
    </>
  )
}

/** The Warlord mark, a small rounded toggle in the colour the roster's own Warlord line wears. */
const WARLORD = 'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm font-semibold transition-colors'

export function LoadoutPaneTools({
  frozen,
  preview,
  selected,
  combatDisabled,
  onCombat,
  showReference,
  referenceRoute,
  unitName,
  compactLoadout,
  annotations,
}: {
  frozen: boolean
  preview: { entryId: string } | null
  selected: number | null
  combatDisabled: boolean
  onCombat: (pickIndex: number) => void
  showReference: boolean
  referenceRoute: Datasheet['referenceRoute'] | undefined | null
  unitName?: string
  compactLoadout?: boolean
  annotations?: UnitAnnotationsProps
}) {
  // Where a long name needs the room, the tools about how the unit is drawn and named fold behind one button.
  const folded = usePaneToolsFolded()
  return (
    <>
      {folded ? null : (
        <>
          {compactLoadout === undefined ? null : <CompactLoadoutToggle compact={compactLoadout} />}
          {annotations ? <UnitAnnotations {...annotations} /> : null}
          {unitName ? <ModelPhotosLink name={unitName} /> : null}
        </>
      )}
      {!frozen && !preview && selected !== null ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Simulate combat"
                disabled={combatDisabled}
                onClick={() => onCombat(selected)}
              />
            }
          >
            <Calculator aria-hidden />
          </TooltipTrigger>
          <TooltipContent role="tooltip" side="bottom">
            Simulate combat
          </TooltipContent>
        </Tooltip>
      ) : null}
      {showReference && referenceRoute !== null ? (
        referenceRoute ? (
          <FullDatasheetLink route={referenceRoute} />
        ) : (
          <FullDatasheetLinkLoading />
        )
      ) : null}
      {folded ? <FoldedTools compactLoadout={compactLoadout} annotations={annotations} unitName={unitName} /> : null}
    </>
  )
}

/** The unit pane's tools about how the unit is drawn and named, behind one button, last among the tools. */
function FoldedTools({
  compactLoadout,
  annotations,
  unitName,
}: {
  compactLoadout?: boolean
  annotations?: UnitAnnotationsProps
  unitName?: string
}) {
  const changeCompactLoadout = useCompactLoadoutChange()
  const [annotating, setAnnotating] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const filled = annotations ? annotated(annotations) : false
  if (compactLoadout === undefined && !annotations && !unitName) return null
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              ref={trigger}
              size="icon-sm"
              variant="ghost"
              aria-label={filled ? 'More unit tools, custom name or note filled in' : 'More unit tools'}
              className="relative"
            />
          }
        >
          <Ellipsis aria-hidden />
          {filled ? <AnnotatedDot /> : null}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {compactLoadout === undefined ? null : (
            <DropdownMenuCheckboxItem checked={compactLoadout} onCheckedChange={changeCompactLoadout}>
              <FoldVertical /> {COMPACT_LOADOUTS_LABEL}
            </DropdownMenuCheckboxItem>
          )}
          {annotations ? (
            <DropdownMenuItem opens onClick={() => setAnnotating(true)}>
              <NotebookPen className={filled ? 'text-parchment' : undefined} /> {ANNOTATIONS_LABEL}
            </DropdownMenuItem>
          ) : null}
          {unitName ? (
            <DropdownMenuItem
              render={
                <a
                  href={modelPhotosUrl(unitName)}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label="Model photos, opens in a new tab"
                />
              }
            >
              <Camera /> Model photos
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {annotations ? <UnitAnnotationsFromMenu {...annotations} open={annotating} onOpenChange={setAnnotating} anchor={trigger} /> : null}
    </>
  )
}
