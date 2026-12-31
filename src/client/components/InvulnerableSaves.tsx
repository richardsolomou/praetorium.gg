import { type ReactNode, useContext } from 'react'
import type { RuleSummary } from '../../contracts/rules'
import type { Datasheet } from '../../core/datasheet'
import { datasheetCharacteristicKind, datasheetProfileKind } from '../../core/datasheetStructure'
import type { VsDataInvulnerableSave } from '../../shared/vsData'
import { hasCustomSave, typedSavesBeside } from '../../shared/vsDataSaves'
import { groupBy } from '../../core/collections'
import { CUSTOM_MODIFIER } from '../../core/customUnits'
import { plainQuotes } from '../../core/text'
import { ModifiedMark } from './DatasheetProfiles'
import { RuleSummaryText } from './RuleSummaryText'
import { DatasheetUnit, invulnerableSaveScope, useVsDataUnit } from './UnitFromVsData'

export type ShownSave = {
  key: string
  model?: string
  value: string
  scope?: string | null
  summary?: RuleSummary
  /** Set where only a narrative-play customisation changed the save, which marks it as changed. */
  customFrom?: string
  line?: string
}

const vsDataSaveShown = (save: VsDataInvulnerableSave): ShownSave => ({
  key: save.profile + (save.against ?? ''),
  model: save.model,
  value: `${save.roll}+`,
  scope: invulnerableSaveScope(save),
  summary: save.summary,
  line: save.profile,
})

/**
 * VS Data's typed saves, and the catalogue's figure where it has none, named by model where the datasheet has several.
 */
export function shownSaves(
  sheet: Pick<Datasheet, 'profiles' | 'bearerSaves' | 'customSaves'>,
  served: readonly VsDataInvulnerableSave[] | undefined,
): ShownSave[] {
  const models = sheet.profiles.filter((profile) => datasheetProfileKind(profile.type) === 'unit')
  const saveOf = (profile: (typeof models)[number]) =>
    profile.values.find((characteristic) => datasheetCharacteristicKind(characteristic.name) === 'invulnerable-save')
  // What else changed a save, a customisation aside: a save a bonus changes reads as the catalogue's, unmarked.
  const bonuses = (profile: (typeof models)[number]) => saveOf(profile)?.modifiers?.filter((source) => source !== CUSTOM_MODIFIER) ?? []
  const printed = (profile: (typeof models)[number]) => {
    const save = saveOf(profile)
    const value = save?.value
    const customFrom = save?.modifiers?.length && !bonuses(profile).length ? save.baseValue : undefined
    return value && value !== '-'
      ? [{ key: profile.id, model: models.length > 1 ? profile.name : undefined, value, ...(customFrom ? { customFrom } : {}) }]
      : []
  }
  // A line whose save a custom unit sets shows it as its sheet prints it, and VS Data's typed saves for the others.
  const typed = typedSavesBeside(sheet, served)
  const custom = models.filter((profile) => hasCustomSave(sheet, profile))
  // A save only the models bearing some wargear gain is shown by those models, as no profile is theirs alone.
  const borne = (sheet.bearerSaves ?? []).map(({ model, value, source }) => ({
    key: `bearer:${model}:${source}`,
    model: `${model} (${source})`,
    value,
  }))
  // A save the roster grants, as an enhancement does, is the catalogue's to show, as VS Data types only the datasheet's.
  if (typed?.length && !models.some((profile) => bonuses(profile).length))
    return [...typed.map(vsDataSaveShown), ...custom.flatMap(printed), ...borne]
  return [...models.flatMap(printed), ...borne]
}

/**
 * The catalogue's figure shows until VS Data's saves load; the sheet's own VS Data unit is read where its entry names
 * none.
 */
export function useInvulnerableSaves(sheet: Pick<Datasheet, 'id' | 'vsUnitId' | 'profiles' | 'bearerSaves' | 'customSaves'>) {
  return shownSaves(sheet, useTypedSaves(sheet))
}

/** Reads the sheet's own VS Data unit where its entry names none. */
export function useTypedSaves(sheet: Pick<Datasheet, 'id' | 'vsUnitId'>) {
  const [catalogueId = '', subject = ''] = useContext(DatasheetUnit)?.split('#') ?? []
  const entryId = subject && !subject.startsWith('@') ? subject : sheet.id
  return useVsDataUnit(catalogueId, entryId, Boolean(catalogueId), sheet.vsUnitId)?.invulnerableSaves
}

const NO_MODELS: readonly string[] = []

/** The line under a unit's stats that names its saves, or each save's own row where `figure` puts a control in it. */
export function InvulnerableSaves({
  saves,
  models = NO_MODELS,
  look = 'pane',
  figure,
  underStrip = false,
}: {
  saves: readonly ShownSave[]
  /** The unit's models by name, so a save they all hold alike names none of them. */
  models?: readonly string[]
  /** `page` and `pane` size the figures as the statline above them. */
  look?: 'page' | 'pane' | 'print'
  /** Under the six-figure strip of a unit of one line, a save that needs no words stands beneath the Save it goes with. */
  underStrip?: boolean
  /** With it, each save keeps its own row so its control changes that save alone; null leaves a save as it reads. */
  figure?: (save: ShownSave) => ReactNode
}) {
  if (look === 'print')
    return (
      <div data-slot="invulnerable-saves">
        {saves.map((save) => (
          <div key={save.key} data-slot="invulnerable-save">
            <p>
              <strong>Invulnerable save{save.model ? ` (${save.model})` : ''}:</strong> {save.value}
              {save.scope ? `, ${save.scope.toLowerCase()}` : ''}
            </p>
            {save.summary ? <RuleSummaryText summary={save.summary} className="mt-0 text-[length:inherit] leading-[inherit]" /> : null}
          </div>
        ))}
      </div>
    )
  if (figure) return <SaveControls saves={saves} figure={figure} />
  const lines = saveLines(saves, models)
  const only = lines.length === 1 && lines[0]!.figures.length === 1 ? lines[0]!.figures[0]! : undefined
  if (underStrip && only && !lines[0]!.holders.length && !only.scope && !only.summary)
    return (
      <div data-slot="invulnerable-save" className="phone-bleed grid grid-cols-6 items-center border-b border-edge py-2">
        <p className="eyebrow col-span-2 pl-[max(--spacing(3),var(--phone-bleed,0px))]">Invulnerable save</p>
        <p
          className={`text-center text-bone ${look === 'page' ? 'figure text-2xl leading-none font-semibold sm:text-3xl' : 'readout text-base'}`}
        >
          <SaveValue save={only} />
        </p>
      </div>
    )
  return (
    <div className="phone-bleed first:border-t first:border-edge">
      {lines.map(({ key, holders, figures }) => (
        <div key={key} data-slot="invulnerable-save" className="border-b border-edge bleed-px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-semibold text-bone">Invulnerable save</span>
              {holders.length ? <span className="text-dim">{holders.join(', ')}</span> : null}
            </p>
            <div className="flex shrink-0 items-baseline gap-4">
              {figures.map((save) => (
                <p key={save.key} className="flex items-baseline gap-1.5">
                  {save.scope || figures.length > 1 ? <span className="text-xs text-dim">{scopeLabel(save.scope)}</span> : null}
                  <span
                    className={
                      look === 'page' ? 'figure text-2xl leading-none font-semibold text-bone sm:text-3xl' : 'readout text-base text-bone'
                    }
                  >
                    <SaveValue save={save} />
                  </span>
                </p>
              ))}
            </div>
          </div>
          {figures.map((save) => (save.summary ? <RuleSummaryText key={save.key} summary={save.summary} className="mt-1" /> : null))}
        </div>
      ))}
    </div>
  )
}

function SaveControls({ saves, figure }: { saves: readonly ShownSave[]; figure: (save: ShownSave) => ReactNode }) {
  const list = (
    <div className="phone-bleed">
      {saves.map((save) => (
        <div key={save.key} data-slot="invulnerable-save" className="border-b border-edge bleed-px-2 py-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="rubric text-xs text-bone">{save.model ?? 'Invulnerable save'}</p>
              {save.scope ? <p className="text-sm text-dim">{save.scope}</p> : null}
            </div>
            <span className="readout text-base">{figure(save) ?? <SaveValue save={save} />}</span>
          </div>
          {save.summary ? <RuleSummaryText summary={save.summary} className="mt-1" /> : null}
        </div>
      ))}
    </div>
  )
  // A lone save names itself in its row; rows named by model need the heading to say what they are.
  if (saves.every((save) => !save.model)) return list
  return (
    <section>
      <h2 className="rubric">Invulnerable saves</h2>
      <div className="mt-2">{list}</div>
    </section>
  )
}

const SaveValue = ({ save }: { save: ShownSave }) =>
  save.customFrom ? (
    <ModifiedMark name="Invulnerable save" value={save.value} from={save.customFrom} sources={[CUSTOM_MODIFIER]} />
  ) : (
    save.value
  )

/** For a view with no other use for VS Data's unit. `sheet` holds every line, since VS Data can save only some of those that read alike. */
export function DatasheetSaves({
  sheet,
  underStrip,
}: {
  sheet: Pick<Datasheet, 'id' | 'vsUnitId' | 'profiles' | 'bearerSaves' | 'customSaves'>
  underStrip?: boolean
}) {
  const saves = useInvulnerableSaves(sheet)
  return saves.length ? <InvulnerableSaves saves={saves} models={unitModels(sheet)} underStrip={underStrip} /> : null
}

export const unitModels = (sheet: Pick<Datasheet, 'profiles'>) =>
  sheet.profiles.filter((profile) => datasheetProfileKind(profile.type) === 'unit').map((profile) => profile.name)

/** "Against ranged attacks" reads as "Ranged". */
const scopeLabel = (scope: string | null | undefined) => {
  const rest = (scope ?? 'All attacks').replace(/^against\s+/i, '').replace(/\s+attacks?$/i, '')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** The catalogue's "6+ (Ranged) / 4+ (Melee)" as the two saves VS Data types, so nothing moves when those load. */
const splitByAttacks = (save: ShownSave): ShownSave[] => {
  const parts = save.value.split(' / ').map((part) => /^(\d\+) \((Ranged|Melee)\)$/.exec(part))
  if (save.scope || save.customFrom || !parts.every((part) => part !== null)) return [save]
  return parts.map(([, value, attacks]) => ({
    ...save,
    key: `${save.key}:${attacks}`,
    value: value!,
    scope: `Against ${attacks!.toLowerCase()} attacks`,
  }))
}

type SaveLine = { key: string; holders: string[]; figures: ShownSave[] }

/** One line for each set of saves, whichever models hold it, naming them only where the unit has others. */
export function saveLines(saves: readonly ShownSave[], models: readonly string[]): SaveLine[] {
  const held: { model?: string; figures: ShownSave[] }[] = []
  for (const save of saves.flatMap(splitByAttacks)) {
    // A condition needs its own words beside its save, and two saves against the same attacks are never one set.
    const beside = held.find(
      ({ model, figures }) =>
        model === save.model && !save.summary && figures.every((other) => !other.summary && (other.scope ?? '') !== (save.scope ?? '')),
    )
    if (beside) beside.figures.push(save)
    else held.push({ model: save.model, figures: [save] })
  }
  const sets = groupBy(held, ({ figures }) =>
    JSON.stringify(figures.map(({ value, scope, summary, customFrom }) => [value, scope ?? null, summary ?? null, customFrom ?? null])),
  )
  return [...sets.values()].map((set) => {
    const holders = [...new Set(set.flatMap(({ model }) => model ?? []))]
    const names = new Set(holders.map(plainQuotes))
    // A save naming no model is the whole unit's.
    const shared = set.some(({ model }) => !model) || (models.length > 0 && models.every((model) => names.has(plainQuotes(model))))
    const figures = set[0]!.figures
    return { key: figures[0]!.key, holders: shared ? [] : holders, figures }
  })
}
