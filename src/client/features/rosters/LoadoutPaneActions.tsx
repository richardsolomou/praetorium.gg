import { Calculator, Camera, Crown, Ellipsis, FoldVertical, NotebookPen, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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
import { ModelPhotosLink, modelPhotosUrl } from '../../components/ModelPhotosLink'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DropdownMenuCheckboxItem, DropdownMenuItem } from '../../components/Menu'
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

/**
 * The loadout pane's header actions: adding a previewed datasheet, or the selected
 * unit's Warlord, points, and model count, then combat and the full datasheet.
 *
 * Read draws no stepper, so a list the player can edit offers a pencil beside the count that switches to Edit, where
 * the stepper takes the focus; and Add to list stays, since adding switches to Edit too.
 */
export function LoadoutPaneActions({
  preview,
  building,
  canAdd,
  limitMessageId,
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
  /** The id of the message saying why the previewed datasheet cannot be added, when there is one. */
  limitMessageId?: string
  onAdd: (entryId: string) => void
  /** The bases the loadout counted for a pick, shown on the selected unit's model count when they are its. */
  pickBases: PickBases | null
  unit: LoadoutUnit | null
  frozenUnit: FrozenRoster['units'][number] | null
  selected: number | null
  requiredWarlord?: { name: string }
  edit: ReturnType<typeof useRosterEdits>['edit']
  /** Switches the list from Read to Edit; given only while the player reads a list they can edit. */
  onEdit?: () => void
  /** The selected unit is customised for narrative play. */
  custom?: boolean
  /** The selected unit's customisation, whose points its cost shows, and while customising changes (`onChange`). */
  customisation?: { custom?: CustomUnit; onChange?: (custom: CustomUnit) => void; settled?: boolean }
  /**
   * Turns customise mode off, keeping every change: given while it is on, here in the header so it stays in reach from
   * the statline at the top of a tall pane.
   */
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
  const warlord = unit?.toggles.find((toggle) => toggle.name === 'Warlord')
  const models = frozenUnit?.models ?? unit?.size.models ?? 0
  const bases =
    pickBases && unit && pickBases.entryId === unit.entryId && pickBases.pick === selected && pickBases.models === models
      ? pickBases.needs
      : null
  // A fielded unit keeps only its total, so what it printed at is the total less the customisation's points. That can't
  // be told for a total held at 0, as by a cut below the printed cost or for a unit nothing priced, so that one reads plainly,
  // its Custom tag aside.
  const frozenPrinted = frozenUnit ? frozenUnit.points - (customisation?.custom?.points ?? 0) : 0
  const points = preview ? null : frozenUnit ? (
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
  // Done, or the Custom tag outside the mode, follows the model count a step further off than the row's gap, so it reads
  // apart from the count, and turning the mode on or off swaps one for the other in place.
  const mark = preview ? null : onDone ? (
    <Button
      variant="outline"
      size="sm"
      // As tall as the model stepper's buttons beside it, so the row's controls share their top and bottom. Custom Gold, as the
      // pane's top edge is while customising.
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
      {preview && (building || onEdit) ? (
        <Button size="sm" className="px-2" disabled={!canAdd} aria-describedby={limitMessageId} onClick={() => onAdd(preview.entryId)}>
          <Plus className="size-3" />
          Add to list
        </Button>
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
              onClick={() => selected !== null && edit.toggle(selected, warlord.key, warlord.name, !warlord.selected)}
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

/** What the loadout pane offers about the unit rather than its loadout, beside its name: simulate it, see its models, or open its datasheet. */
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
  /** The inspected unit's name, for its model photos. */
  unitName?: string
  /** Whether loadouts are drawn compact, while the player can change it. */
  compactLoadout?: boolean
  /** The selected unit's custom name and note, while the player can change them. */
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
            <DropdownMenuItem onClick={() => setAnnotating(true)}>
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
