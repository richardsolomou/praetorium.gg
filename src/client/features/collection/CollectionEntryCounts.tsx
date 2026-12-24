import { ModelCounter } from '../../components/ModelCounter'
import { useCollectionProgressMutation } from '../../useCollection'
import { CollectionCount } from './CollectionCount'

type Counts = { models: number | null; built: number | null; painted: number | null }

/**
 * Built models are some of those owned, and painted models some of those built, so each counter is bounded by the one before.
 * The three stack as rows of one grid, so their buttons line up; too narrow for that, as with large text, each row wraps.
 */
export function CollectionEntryCounts({ entryId, name, models, built, painted }: { entryId: string; name: string } & Counts) {
  const mutation = useCollectionProgressMutation()
  return (
    <span data-onboarding="collection-counts" className="@container block">
      <span className="grid grid-cols-1 items-center justify-start gap-x-2 gap-y-1.5 @[13.5rem]:grid-cols-[auto_auto_auto]">
        <CollectionCount entryId={entryId} name={name} row caption="Owned" />
        <ModelCounter
          count={built}
          label={`built ${name}`}
          inputLabel={`${name} models built`}
          min={0}
          max={models ?? 0}
          blocked={`Only ${models ?? 0} owned`}
          row
          caption="Built"
          maxAction
          onChange={(next) => mutation.mutateAsync({ entryId, built: next, painted: Math.min(painted ?? 0, next) })}
        />
        <ModelCounter
          count={painted}
          label={`painted ${name}`}
          inputLabel={`${name} models painted`}
          min={0}
          max={built ?? 0}
          blocked={built ? `Only ${built} built` : 'None built yet'}
          row
          caption="Painted"
          maxAction
          onChange={(next) => mutation.mutateAsync({ entryId, built: built ?? 0, painted: next })}
        />
      </span>
    </span>
  )
}

/** The same three counts in words as one text, a line for each of the rows their counters take once the entry draws them. */
export function EntryCountsText({ models, built, painted }: Counts) {
  return (
    <p className="-my-0.75 text-xs leading-7.5 @max-[13.5rem]/card:pb-7 whitespace-pre-line text-dim">
      {`Owned ${models ?? '—'}\nBuilt ${built ?? '—'}\nPainted ${painted ?? '—'}`}
    </p>
  )
}
