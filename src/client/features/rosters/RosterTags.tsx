import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Check, EllipsisVertical, Merge, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Combobox, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import {
  applyRosterTagChange,
  isReservedTagName,
  liveRosterTags,
  NO_ROSTER_TAGS,
  ROSTER_TAG_NAME_MAX_LENGTH,
  ROSTER_TAGS_MAX,
  ROSTER_TAGS_PER_LIST_MAX,
  rosterTagNames,
  sameTagName,
  tagKey,
  tagsOn,
  type RosterTagChange,
  UNTAGGED_NAME,
} from '../../../core/rosterTags'
import { toggled } from '../../../core/collections'
import { facetText, type FacetAddress } from '../../../core/listFilter'
import { buttonClass } from '../../components/buttonClass'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { ChoiceBox, CHOICE, CHOICE_ROW, CHOICE_SIDE_BUTTON } from '../../components/FilterBar'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { DropdownMenuItem } from '../../components/Menu'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { SearchableSelect, ungrouped } from '../../components/SearchableSelect'
import { SearchField } from '../../components/SearchField'
import { changeRosterTags } from '../../functions'
import { localOwner } from '../../offline/localRuntime'
import { OfflineRefusal } from '../../offline/offlineRefusal'
import { rosterTagsQuery } from '../../queries'
import { countLabel, matchesSearch } from '../../text'
import { useNameLocale } from '../../useClientValue'
import { UNTAGGED } from './rosterSearch'
import { NO_MATCHES_BESIDE_FILTERS } from './RosterFilters'

type Listed = { id: string; baseRosterId?: string | null }

/**
 * The player's tags on the lists in `groups`, the variant groups the library still holds, so a list deleted on this
 * device takes its tags with it at once. Each change shows at once and is saved on its own, so the server applies it to
 * whatever it holds by then rather than to what this device last read; once the last save settles, the tags are read back.
 */
export function useRosterTags(ownerId: string | undefined, groups: ReadonlySet<string> | undefined) {
  const signedIn = Boolean(ownerId)
  const queryClient = useQueryClient()
  const { queryKey } = rosterTagsQuery()
  const query = useQuery({ ...rosterTagsQuery(), enabled: signedIn })
  const read = query.data ?? NO_ROSTER_TAGS
  const saved = groups ? liveRosterTags(read, groups) : read
  const save = useMutation({
    mutationKey: queryKey,
    scope: { id: 'roster-tags' },
    // A change waits its turn behind the saves before it, so it keeps the account that made it and is never saved for
    // another account that signed in meanwhile, which may use the same tag names.
    mutationFn: ({ change, owner }: { change: RosterTagChange; owner: string }) => {
      if (localOwner()?.id !== owner) throw new Error('Another account signed in, so that tag change was not saved.')
      return changeRosterTags({ data: { ...change, expectedOwner: owner } })
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: queryKey }) <= 1) void queryClient.invalidateQueries({ queryKey })
    },
  })
  const apply = (change: RosterTagChange) => {
    if (!ownerId || localOwner()?.id !== ownerId) return
    const current = queryClient.getQueryData(queryKey)
    if (current) queryClient.setQueryData(queryKey, applyRosterTagChange(current, change))
    save.mutate({ change, owner: ownerId })
  }
  /** The tags on a list, a variant carrying its base's. */
  const namesOf = (roster: Listed) => tagsOn(saved, roster.baseRosterId ?? roster.id)
  return {
    names: rosterTagNames(saved),
    namesOf,
    /**
     * What a tag's address knows a list by: its tags whatever their case, so renaming `GT` to `gt` keeps it open,
     * or Untagged when it has none.
     */
    filterValuesOf: (roster: Listed) => {
      const names = namesOf(roster)
      return names.length ? names.map(tagKey) : [UNTAGGED]
    },
    pending: signedIn && query.isPending,
    /**
     * No tags were ever read, so none can be told apart. A failed refresh keeps the last read, and offline with no saved
     * tags the library still opens, as if the player had none.
     */
    failed: signedIn && query.isError && query.data === undefined && !(query.error instanceof OfflineRefusal),
    retry: () => query.refetch(),
    error: save.error,
    add: (rosterIds: readonly string[], names: readonly string[]) => apply({ kind: 'add', rosterIds: [...rosterIds], names: [...names] }),
    remove: (rosterIds: readonly string[], name: string) => apply({ kind: 'remove', rosterIds: [...rosterIds], names: [name] }),
    /** Renames a tag; into another tag's name only when `merge` says the player agreed to merge them. */
    rename: (from: string, to: string, merge = false) => apply({ kind: 'rename', from, to, ...(merge ? { merge } : {}) }),
    delete: (name: string) => apply({ kind: 'delete', name }),
  }
}

export type RosterTagActions = ReturnType<typeof useRosterTags>

/** The lists a picker tags, one or every selected one, and what its title calls them. They are bases; variants follow them. */
export type TagTarget = { rosterIds: string[]; title: string }

type TagOption = { value: string; label: string; create: boolean }

/**
 * Tags lists in a dialog named for them, as GitHub's labels and Linear's do: one checklist of every tag, the ones the
 * lists carry ticked and first, filtered by a search that offers to make a name it doesn't find. Each change saves as it
 * is made. A tag only some of the lists carry is partly ticked, and ticking it puts it on the rest. The search and its
 * choices are the app's combobox, which keeps the highlighted choice in view and announces it.
 */
export function TagPicker({
  target,
  tags,
  usage,
  onClose,
}: {
  target: TagTarget | null
  tags: RosterTagActions
  /** How many lists, variants included, carry each tag. */
  usage: ReadonlyMap<string, number>
  onClose: () => void
}) {
  const [typed, setTyped] = useState('')
  const search = useRef<HTMLInputElement>(null)
  /** Why the highlighted choice is highlighted: the player moved to it, or the list put it there. */
  const highlightedBy = useRef<string>('none')
  const rosterIds = target?.rosterIds ?? []
  const carries = (id: string, name: string) => tags.namesOf({ id }).some((used) => sameTagName(used, name))
  const carrying = (name: string) => rosterIds.filter((id) => carries(id, name)).length
  const stateOf = (name: string) => {
    const count = carrying(name)
    return count === 0 ? 'off' : count === rosterIds.length ? 'on' : 'some'
  }
  const room = (id: string) => tags.namesOf({ id }).length < ROSTER_TAGS_PER_LIST_MAX
  /** Whether every list that lacks the tag has room for another. */
  const fits = (name: string) => rosterIds.every((id) => carries(id, name) || room(id))
  // The tags carried as the picker opened lead it, held there so a row ticked or unticked stays where it was tapped.
  const [opened, setOpened] = useState<{ target: TagTarget; carried: ReadonlySet<string> } | null>(null)
  if (target && opened?.target !== target) {
    setOpened({ target, carried: new Set(tags.names.filter((used) => carrying(used))) })
  }
  const carried = opened?.carried ?? new Set<string>()
  const name = typed.trim()
  const exact = tags.names.find((used) => sameTagName(used, name))
  const listed = tags.names
    .filter((used) => matchesSearch(used, typed))
    .toSorted(
      (left, right) =>
        Number(sameTagName(right, name)) - Number(sameTagName(left, name)) ||
        Number(carried.has(right)) - Number(carried.has(left)) ||
        (usage.get(right) ?? 0) - (usage.get(left) ?? 0) ||
        left.localeCompare(right),
    )
  // Why what was typed cannot be added, said rather than refused without a word.
  const refusal = !name
    ? null
    : exact
      ? stateOf(exact) === 'on' || fits(exact)
        ? null
        : `A roster can carry ${ROSTER_TAGS_PER_LIST_MAX} tags. Untick one to add ${exact}.`
      : isReservedTagName(name)
        ? `${UNTAGGED_NAME} is kept for rosters with no tags.`
        : tags.names.length >= ROSTER_TAGS_MAX
          ? `You have ${ROSTER_TAGS_MAX} tags, as many as you can keep. Delete one in Manage tags to make another.`
          : !rosterIds.every(room)
            ? `A roster can carry ${ROSTER_TAGS_PER_LIST_MAX} tags. Untick one to add another.`
            : null
  // A new name leads, so Enter makes it, rather than the nearest tag that contains it.
  const lead: TagOption[] = name && !exact && !refusal ? [{ value: name, label: `Create “${name}”`, create: true }] : []
  const options = [...lead, ...listed.map((used) => ({ value: used, label: used, create: false }))]
  /** What a ticked row says beside its name: how many lists carry it, or for several, how many of them. */
  const detail = (used: string) => {
    const count = carrying(used)
    if (rosterIds.length < 2 || !count) return String(usage.get(used) ?? 0)
    return count === rosterIds.length ? `on all ${count}` : `on ${count} of ${rosterIds.length}`
  }
  const close = () => {
    setTyped('')
    setOpened(null)
    onClose()
  }
  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && close()}>
      {/* Opening it is for typing, so the search takes the focus. */}
      <DialogContent fit initialFocus={search}>
        <DialogHeader>
          <DialogTitle>Tags</DialogTitle>
          <DialogDescription className="break-words">{target?.title}</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-2">
          <Combobox<TagOption>
            inline
            open
            // Only a name typed in full, or a new one, is chosen on Enter; with neither, Enter never picks a longer tag that
            // contains what was typed.
            autoHighlight={Boolean(exact) || lead.length > 0}
            items={options}
            filteredItems={options}
            value={null}
            inputValue={typed}
            onInputValueChange={(text, { reason }) => {
              // Choosing a tag clears the search for the next one, rather than filling it with the choice.
              if (reason !== 'item-press') setTyped(text)
            }}
            onItemHighlighted={(_, { reason }) => {
              highlightedBy.current = reason
            }}
            onValueChange={(option) => {
              if (!option) return
              const state = option.create ? 'off' : stateOf(option.value)
              // A partly carried tag that would overfill a list comes off the lists that carry it instead.
              if (state === 'on' || (state === 'some' && !fits(option.value))) tags.remove(rosterIds, option.value)
              else tags.add(rosterIds, [option.value])
              setTyped('')
            }}
          >
            <ComboboxInput
              ref={search}
              onKeyDown={(event) => {
                // A highlight the list set for a name typed earlier can outlast it, so unless what's typed is a tag's full
                // name or a new one, Enter takes only a choice the player moved to.
                if (event.key === 'Enter' && !exact && !lead.length && highlightedBy.current === 'none') {
                  event.preventBaseUIHandler()
                }
              }}
              placeholder="Find or create a tag…"
              aria-label="Find or create a tag"
              maxLength={ROSTER_TAG_NAME_MAX_LENGTH}
              showTrigger={false}
            />
            {refusal ? (
              <p className="px-1 text-xs text-dim">{refusal}</p>
            ) : !name && !rosterIds.every(room) ? (
              <p className="px-1 text-xs text-dim">{`A roster can carry ${ROSTER_TAGS_PER_LIST_MAX} tags. Untick one to add another.`}</p>
            ) : null}
            {options.length ? (
              <ComboboxList aria-label="Tags" className="-mx-1 max-h-64 p-0">
                {(option: TagOption) => {
                  const state = option.create ? 'off' : stateOf(option.value)
                  return (
                    <ComboboxItem
                      key={option.value}
                      value={option}
                      // A tag that would overfill a list can still be taken off, never put on.
                      disabled={state === 'off' && !option.create && !fits(option.value)}
                      className={cn(
                        CHOICE,
                        'pr-1.5 data-disabled:text-faint data-highlighted:bg-raised',
                        option.create && 'text-parchment',
                      )}
                    >
                      {option.create ? <Plus className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ChoiceBox state={state} />}
                      {/* A new name is what the player typed, which replays mask as they mask the field it came from. */}
                      <span className={cn('min-w-0 flex-1 break-words', option.create && 'ph-no-capture')}>{option.label}</span>
                      {option.create ? null : <span className="readout mt-0.5 text-2xs text-faint">{detail(option.value)}</span>}
                      {/* The box is drawn, not a control, so a screen reader hears whether choosing the tag adds or removes it. */}
                      {option.create ? null : (
                        <span className="sr-only">{state === 'on' ? ', ticked' : state === 'some' ? ', on some' : ', not ticked'}</span>
                      )}
                    </ComboboxItem>
                  )
                }}
              </ComboboxList>
            ) : refusal ? null : (
              <p className="px-1 text-xs text-dim">Type a name to add a tag.</p>
            )}
          </Combobox>
        </DialogBody>
        <DialogFooter>
          <Button onClick={close}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A focused field takes the focus as it opens; stable, so a re-render never pulls focus back. */
const focusOnMount = (field: HTMLElement | null) => field?.focus()

/**
 * Every tag in use with how many lists carry it, each renamed, merged into another or deleted on all of them at once.
 * Renaming a tag to another's name merges them, so it asks first, as merging and deleting do.
 */
export function ManageTagsDialog({
  open,
  tags,
  usage,
  onTagChanged,
  onClose,
}: {
  open: boolean
  tags: RosterTagActions
  usage: ReadonlyMap<string, number>
  /** A tag is being renamed, merged or deleted, so a filter on it can let it go. */
  onTagChanged: (name: string) => void
  onClose: () => void
}) {
  const [typed, setTyped] = useState('')
  const [renaming, setRenaming] = useState<{ name: string; to: string } | null>(null)
  const [merging, setMerging] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<{ kind: 'merge'; from: string; to: string } | { kind: 'delete'; name: string } | null>(null)
  // Closing lets go of a search, a rename or a question half done, so opening again starts afresh.
  const close = () => {
    setTyped('')
    setRenaming(null)
    setMerging(null)
    setConfirming(null)
    onClose()
  }
  const shown = tags.names.filter((name) => matchesSearch(name, typed)).toSorted((left, right) => left.localeCompare(right))
  const lists = (name: string) => countLabel(usage.get(name) ?? 0, 'roster')
  const into = (from: string, to: string) => tags.names.find((name) => !sameTagName(name, from) && sameTagName(name, to))
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent fit>
        <DialogHeader>
          <DialogTitle>Manage tags</DialogTitle>
        </DialogHeader>
        <DialogBody className="grid gap-2">
          <SearchField value={typed} onChange={setTyped} placeholder="Find a tag…" label="Find a tag" clearLabel="Clear" />
          {/* The list scrolls under the search, so a long list never pushes it away. */}
          <ul className="-mx-1 grid max-h-[min(28rem,55vh)] grid-cols-1 gap-px overflow-y-auto px-1">
            {shown.map((name) =>
              renaming?.name === name ? (
                <li key={name}>
                  <form
                    className="flex items-start gap-1 py-1"
                    onSubmit={(event) => {
                      event.preventDefault()
                      const to = renaming.to.trim()
                      if (isReservedTagName(to)) return
                      const existing = into(name, to)
                      if (existing) setConfirming({ kind: 'merge', from: name, to: existing })
                      else if (to && to !== name) {
                        tags.rename(name, to)
                        // Respelled in another case, it is the same tag, which a filter keeps.
                        if (!sameTagName(name, to)) onTagChanged(name)
                      }
                      setRenaming(null)
                    }}
                  >
                    <span className="grid min-w-0 flex-1 gap-1">
                      <Input
                        ref={focusOnMount}
                        aria-label={`New name for ${name}`}
                        value={renaming.to}
                        maxLength={ROSTER_TAG_NAME_MAX_LENGTH}
                        onChange={(event) => setRenaming({ name, to: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key !== 'Escape') return
                          // Kept from the dialog, which would otherwise close on the same key.
                          event.stopPropagation()
                          setRenaming(null)
                        }}
                      />
                      {isReservedTagName(renaming.to) ? (
                        <span className="text-xs text-destructive">{UNTAGGED_NAME} is kept for rosters with no tags.</span>
                      ) : into(name, renaming.to) ? (
                        <span className="text-xs text-dim">Saving merges it into {into(name, renaming.to)}.</span>
                      ) : null}
                    </span>
                    <Button
                      type="submit"
                      variant="ghost"
                      size="icon"
                      aria-label="Save name"
                      disabled={!renaming.to.trim() || isReservedTagName(renaming.to)}
                    >
                      <Check />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="Keep name" onClick={() => setRenaming(null)}>
                      <X />
                    </Button>
                  </form>
                </li>
              ) : merging === name ? (
                <li key={name} className="py-1">
                  <SearchableSelect
                    ariaLabel={`Merge ${name} into`}
                    groups={ungrouped(
                      tags.names
                        .filter((other) => other !== name)
                        .toSorted((left, right) => left.localeCompare(right))
                        .map((other) => ({ label: other, value: other, detail: String(usage.get(other) ?? 0) })),
                    )}
                    value=""
                    placeholder={`Merge ${name} into…`}
                    searchPlaceholder="Find a tag…"
                    defaultOpen
                    onOpenChange={(next) => !next && setMerging(null)}
                    onValueChange={(to) => {
                      setMerging(null)
                      setConfirming({ kind: 'merge', from: name, to })
                    }}
                  />
                </li>
              ) : (
                <li key={name} className={CHOICE_ROW}>
                  {/* The name is the quickest way to rename, as a file's is; the rest waits in its menu, as a roster's does. */}
                  <button
                    type="button"
                    aria-label={`Rename ${name}`}
                    className={cn(CHOICE, 'cursor-text')}
                    onClick={() => setRenaming({ name, to: name })}
                  >
                    <span className="min-w-0 flex-1 break-words">{name}</span>
                    <span className="mt-0.5 text-xs text-faint">{lists(name)}</span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<button type="button" aria-label={`Actions for ${name}`} className={CHOICE_SIDE_BUTTON} />}
                    >
                      <EllipsisVertical className="size-4" aria-hidden />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-max">
                      <DropdownMenuItem onClick={() => setRenaming({ name, to: name })}>
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={tags.names.length < 2} onClick={() => setMerging(name)}>
                        <Merge /> Merge into…
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={() => setConfirming({ kind: 'delete', name })}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ),
            )}
          </ul>
          {shown.length ? null : (
            <p className="px-1 py-2 text-xs text-dim">
              {tags.names.length ? 'Nothing matches that.' : 'No tags yet. Add one from a roster’s Tags….'}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button onClick={close}>Done</Button>
        </DialogFooter>
      </DialogContent>
      <ConfirmDialog
        open={Boolean(confirming)}
        title={confirming?.kind === 'merge' ? `Merge ${confirming.from} into ${confirming.to}?` : `Delete ${confirming?.name ?? 'tag'}?`}
        description={
          confirming?.kind === 'merge'
            ? `The ${lists(confirming.from)} tagged ${confirming.from} are tagged ${confirming.to} instead.`
            : `It comes off ${confirming ? lists(confirming.name) : ''}. No roster is deleted.`
        }
        cancel={confirming?.kind === 'merge' ? 'Keep both' : 'Keep tag'}
        confirm={confirming?.kind === 'merge' ? 'Merge' : 'Delete tag'}
        destructive={confirming?.kind === 'delete'}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          const done = confirming
          if (done?.kind === 'merge') {
            tags.rename(done.from, done.to, true)
            onTagChanged(done.from)
          } else if (done) {
            tags.delete(done.name)
            onTagChanged(done.name)
          }
          setConfirming(null)
        }}
      />
    </Dialog>
  )
}

const CHIP = 'h-8 shrink-0 rounded-full px-3 font-normal text-dim hover:text-bone'
/** The open chip is marked green, the mark of what is current. */
const CHIP_OPEN = 'border-parchment bg-raised text-bone'

/** A chip's place in the library: every list, the lists carrying one tag, or the lists with none. */
export type TagScope = { kind: 'all' } | { kind: 'tag'; name: string } | { kind: 'untagged' }

/**
 * A chip says how many lists it opens once that is known. One opening none cannot be opened, unless it is All or the open
 * chip, which always lead back.
 */
function ScopeChip({
  label,
  count,
  tag,
  open,
}: {
  label: string
  count: number | undefined
  tag: FacetAddress | undefined
  open: boolean
}) {
  const [explaining, setExplaining] = useState(false)
  const reasonId = useId()
  const content = (
    <>
      <span className="max-w-48 truncate">{label}</span>
      {count === undefined ? null : (
        <span aria-hidden className="readout text-xs font-semibold text-faint">
          {count}
        </span>
      )}
    </>
  )
  const chipClass = cn(buttonClass({ variant: 'outline', size: 'sm' }), CHIP, open && CHIP_OPEN)
  // All carries no tag.
  if (count === 0 && !open && tag !== undefined)
    return (
      <li className="flex shrink-0">
        {/* Its reason waits behind a tap, as a refused filter choice's does. */}
        <Tooltip open={explaining} onOpenChange={setExplaining}>
          <TooltipTrigger
            closeOnClick={false}
            render={
              <button
                type="button"
                aria-disabled="true"
                aria-label={`${label}, ${countLabel(0, 'roster')}`}
                aria-describedby={reasonId}
                onClick={() => setExplaining(true)}
                className={cn(chipClass, 'cursor-not-allowed opacity-60 hover:text-dim')}
              />
            }
          >
            {content}
            <span id={reasonId} className="sr-only">
              {NO_MATCHES_BESIDE_FILTERS}
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-60 text-xs">
            {NO_MATCHES_BESIDE_FILTERS}
          </TooltipContent>
        </Tooltip>
      </li>
    )
  return (
    <li className="flex shrink-0">
      <Link
        from="/rosters/"
        to="/rosters"
        // Opening a tag keeps the search and the other filters, which then narrow it.
        search={(previous) => ({ ...previous, tag })}
        aria-current={open ? 'page' : undefined}
        aria-label={count === undefined ? label : `${label}, ${countLabel(count, 'roster')}`}
        title={label}
        className={chipClass}
      >
        {content}
      </Link>
    </li>
  )
}

/**
 * The player's tags as chips above their lists, there from the start so a player finds them before making one: every
 * list, each tag, then the lists with none. A chip opens its lists; New tag names one and picks the lists it goes on.
 */
export function TagStrip({
  names,
  open,
  count,
  onNew,
  onManage,
}: {
  names: readonly string[]
  /** The chip the address opens, if one does. */
  open: TagScope | null
  /** How many lists a chip opens beside the search and the other filters, or `undefined` while that is unknown. */
  count: (scope: TagScope) => number | undefined
  onNew: () => void
  onManage: () => void
}) {
  const locale = useNameLocale()
  const isOpen = (scope: TagScope) =>
    open?.kind === scope.kind && (scope.kind !== 'tag' || (open.kind === 'tag' && sameTagName(open.name, scope.name)))
  return (
    <nav aria-label="Tags">
      <ul className="flex flex-wrap gap-1.5">
        <ScopeChip label="All" count={count({ kind: 'all' })} tag={undefined} open={isOpen({ kind: 'all' })} />
        {names
          .toSorted((left, right) => left.localeCompare(right, locale))
          .map((name) => (
            <ScopeChip
              key={name}
              label={name}
              count={count({ kind: 'tag', name })}
              tag={facetText({ in: [tagKey(name)], out: [] })}
              open={isOpen({ kind: 'tag', name })}
            />
          ))}
        {names.length ? (
          <ScopeChip label={UNTAGGED_NAME} count={count({ kind: 'untagged' })} tag={UNTAGGED} open={isOpen({ kind: 'untagged' })} />
        ) : null}
        <li className="flex shrink-0">
          <Button
            variant="outline"
            size="sm"
            className={cn(CHIP, 'border-dashed text-parchment hover:text-parchment')}
            disabled={names.length >= ROSTER_TAGS_MAX}
            onClick={onNew}
          >
            <Plus /> New tag
          </Button>
        </li>
        {names.length ? (
          <li className="flex shrink-0">
            <Button variant="ghost" size="sm" className={CHIP} onClick={onManage}>
              <Settings2 /> Manage tags
            </Button>
          </li>
        ) : null}
      </ul>
    </nav>
  )
}

/** A list New tag can put a tag on: a base, whose variants follow it. */
export type Taggable = { id: string; title: string; faction?: FactionPresentation }

/**
 * Names a tag and picks the lists it goes on, as making a folder and filing lists in it did. A name already in use, whatever
 * its case, adds that tag to the lists rather than making another.
 */
export function NewTagDialog({
  open,
  rosters,
  tags,
  onTagged,
  onClose,
}: {
  open: boolean
  rosters: readonly Taggable[]
  tags: RosterTagActions
  /** The tag went on the lists, by the name it now has. */
  onTagged: (name: string) => void
  onClose: () => void
}) {
  const id = useId()
  const [name, setName] = useState('')
  const [typed, setTyped] = useState('')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const close = () => {
    setName('')
    setTyped('')
    setChosen(new Set())
    onClose()
  }
  const trimmed = name.trim()
  const existing = tags.names.find((used) => sameTagName(used, trimmed))
  const reserved = isReservedTagName(trimmed)
  const carries = (rosterId: string) => Boolean(existing) && tags.namesOf({ id: rosterId }).some((used) => sameTagName(used, trimmed))
  const full = (rosterId: string) => !carries(rosterId) && tags.namesOf({ id: rosterId }).length >= ROSTER_TAGS_PER_LIST_MAX
  const shown = rosters.filter((roster) => matchesSearch(roster.title, typed))
  const picked = rosters.filter((roster) => chosen.has(roster.id) && !carries(roster.id) && !full(roster.id))
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent fit>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault()
            if (!trimmed || reserved || !picked.length) return
            tags.add(
              picked.map((roster) => roster.id),
              [existing ?? trimmed],
            )
            onTagged(existing ?? trimmed)
            close()
          }}
        >
          <DialogHeader>
            <DialogTitle>New tag</DialogTitle>
          </DialogHeader>
          <DialogBody className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor={id}>Tag name</Label>
              <Input
                id={id}
                value={name}
                maxLength={ROSTER_TAG_NAME_MAX_LENGTH}
                placeholder="Tournament, Campaign, Painting…"
                // The name is what the player typed, which replays mask.
                className="ph-no-capture"
                onChange={(event) => setName(event.target.value)}
              />
              {reserved ? (
                <span className="text-xs text-destructive">{UNTAGGED_NAME} is kept for rosters with no tags.</span>
              ) : existing ? (
                <span className="text-xs text-dim">You already have {existing}, so the rosters you pick are added to it.</span>
              ) : null}
            </div>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">Rosters to tag</legend>
              {rosters.length > 8 ? (
                <SearchField value={typed} onChange={setTyped} placeholder="Find a roster…" label="Find a roster" clearLabel="Clear" />
              ) : null}
              <ul className="-mx-1 grid max-h-[min(24rem,45vh)] grid-cols-1 gap-px overflow-y-auto px-1">
                {shown.map((roster) => {
                  const already = carries(roster.id)
                  const noRoom = full(roster.id)
                  return (
                    <li key={roster.id} className={CHOICE_ROW}>
                      <button
                        type="button"
                        aria-pressed={already || chosen.has(roster.id)}
                        disabled={already || noRoom}
                        onClick={() => setChosen((current) => toggled(current, roster.id))}
                        // A roster picked here is outlined as a ticked roster is in the library.
                        className={cn(
                          CHOICE,
                          'rounded-md',
                          (already || noRoom) && 'text-faint',
                          !already && chosen.has(roster.id) && 'bg-parchment/10 ring-2 ring-parchment/70 ring-inset',
                        )}
                      >
                        <ChoiceBox state={already || chosen.has(roster.id) ? 'on' : 'off'} />
                        {roster.faction ? <FactionMark faction={roster.faction} size="sm" /> : null}
                        <span className="min-w-0 flex-1 break-words">{roster.title}</span>
                        {already ? (
                          <span className="text-2xs text-faint">Tagged</span>
                        ) : noRoom ? (
                          <span className="text-2xs text-faint">{ROSTER_TAGS_PER_LIST_MAX} tags</span>
                        ) : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
              {shown.length ? null : <p className="px-1 py-2 text-xs text-dim">Nothing matches that.</p>}
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed || reserved || !picked.length}>
              {picked.length ? `Tag ${countLabel(picked.length, 'roster')}` : 'Tag rosters'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
