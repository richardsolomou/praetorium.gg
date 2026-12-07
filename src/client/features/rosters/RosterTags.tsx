import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Merge, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Combobox, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent } from '@/components/ui/popover'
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
import { ChoiceBox, CHOICE, CHOICE_ROW, CHOICE_SIDE_BUTTON } from '../../components/FilterBar'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { SearchableSelect, ungrouped } from '../../components/SearchableSelect'
import { SearchField } from '../../components/SearchField'
import { changeRosterTags } from '../../functions'
import { localOwner } from '../../offline/localRuntime'
import { OfflineRefusal } from '../../offline/offlineRefusal'
import { rosterTagsQuery } from '../../queries'
import { countLabel, matchesSearch } from '../../text'
import { UNTAGGED } from './rosterSearch'
import { TAG_CHIP } from './RosterSummary'

type Listed = { id: string; baseRosterId?: string | null }

/**
 * The player's tags on the lists in `groups`, the variant groups the library still holds, so a list deleted on this
 * device takes its tags with it at once. Each change shows at once and is saved on its own, so the server applies it to
 * whatever it holds by then rather than to what this device last read; once the last save settles, the tags are read back.
 */
export function useRosterTags(signedIn: boolean, groups: ReadonlySet<string> | undefined) {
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
    mutationFn: ({ change, owner }: { change: RosterTagChange; owner: string | undefined }) => {
      if (localOwner()?.id !== owner) throw new Error('Another account signed in, so that tag change was not saved.')
      return changeRosterTags({ data: change })
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: queryKey }) <= 1) void queryClient.invalidateQueries({ queryKey })
    },
  })
  const apply = (change: RosterTagChange) => {
    const current = queryClient.getQueryData(queryKey)
    if (current) queryClient.setQueryData(queryKey, applyRosterTagChange(current, change))
    save.mutate({ change, owner: localOwner()?.id })
  }
  /** The tags on a list, a variant carrying its base's. */
  const namesOf = (roster: Listed) => tagsOn(saved, roster.baseRosterId ?? roster.id)
  return {
    names: rosterTagNames(saved),
    namesOf,
    /**
     * What the Tags filter knows a list by: its tags whatever their case, so renaming `GT` to `gt` keeps a filter on it,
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

/** The lists a picker tags, one or every selected one, and what it opens beside. They are bases; variants follow them. */
export type TagTarget = { rosterIds: string[]; anchor: () => Element | null }

type TagOption = { value: string; label: string; create: boolean }

/**
 * Tags lists as Notion's multi-select does: their tags as chips to take off, then a search over the tags in use, the most
 * used first, with a new name made as it is typed. Each change saves as it is made. A tag only some of the lists carry
 * shows as partly chosen, and choosing it puts it on the rest. The search and its choices are the app's combobox, which
 * keeps the highlighted choice in view and announces it.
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
  const room = (id: string) => tags.namesOf({ id }).length < ROSTER_TAGS_PER_LIST_MAX
  /** Whether every list that lacks the tag has room for another. */
  const fits = (name: string) => rosterIds.every((id) => carries(id, name) || room(id))
  const chosen = tags.names.filter((name) => carrying(name))
  const name = typed.trim()
  const exact = tags.names.find((used) => sameTagName(used, name))
  const offered = tags.names
    .filter((used) => carrying(used) < rosterIds.length && fits(used) && matchesSearch(used, typed))
    .toSorted((left, right) => (usage.get(right) ?? 0) - (usage.get(left) ?? 0) || left.localeCompare(right))
  // Why what was typed cannot be added, said rather than refused without a word.
  const refusal = !name
    ? null
    : exact
      ? fits(exact)
        ? null
        : `A roster can carry ${ROSTER_TAGS_PER_LIST_MAX} tags. Remove one to add ${exact}.`
      : isReservedTagName(name)
        ? `${UNTAGGED_NAME} is kept for rosters with no tags.`
        : tags.names.length >= ROSTER_TAGS_MAX
          ? `You have ${ROSTER_TAGS_MAX} tags, as many as you can keep. Delete one in Manage tags to make another.`
          : !rosterIds.every(room)
            ? `A roster can carry ${ROSTER_TAGS_PER_LIST_MAX} tags. Remove one to add another.`
            : null
  // The tag typed leads, so Enter adds it, or makes it when it is new, rather than the nearest tag that contains it.
  const lead: TagOption[] = refusal
    ? []
    : exact
      ? carrying(exact) < rosterIds.length
        ? [{ value: exact, label: exact, create: false }]
        : []
      : name
        ? [{ value: name, label: `Create “${name}”`, create: true }]
        : []
  const options = [...lead, ...offered.filter((used) => used !== exact).map((used) => ({ value: used, label: used, create: false }))]
  return (
    <Popover
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (open) return
        setTyped('')
        onClose()
      }}
    >
      <PopoverContent
        anchor={target?.anchor}
        align="end"
        // Opening it is for typing, so the search takes the focus rather than the first chip's ×.
        initialFocus={search}
        className="w-80 max-w-[calc(100vw-1.5rem)]"
      >
        {chosen.length ? (
          // Many long tags across a selection scroll, so the search below them stays on a phone screen.
          <ul aria-label="Tags" className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
            {chosen.map((used) => {
              const count = carrying(used)
              const some = count < rosterIds.length
              return (
                <li key={used} className={cn(TAG_CHIP, some && 'border-dashed text-dim')}>
                  <span>{some ? `${used} (${count})` : used}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${used}`}
                    onClick={() => tags.remove(rosterIds, used)}
                    className="text-faint hover:text-bone"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        ) : null}
        <Combobox<TagOption>
          inline
          open
          // Only the tag typed, or a new one, is chosen on Enter; with neither, Enter never picks a longer tag that contains
          // what was typed.
          autoHighlight={lead.length > 0}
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
            tags.add(rosterIds, [option.value])
            setTyped('')
          }}
        >
          <ComboboxInput
            ref={search}
            onKeyDown={(event) => {
              // A highlight the list set for a name typed earlier can outlast it, so with no tag typed to lead, Enter
              // takes only a choice the player moved to.
              if (event.key === 'Enter' && !lead.length && highlightedBy.current === 'none') event.preventBaseUIHandler()
            }}
            placeholder="Find or add a tag…"
            aria-label="Find or add a tag"
            maxLength={ROSTER_TAG_NAME_MAX_LENGTH}
            showTrigger={false}
          />
          {refusal ? <p className="px-1 text-xs text-dim">{refusal}</p> : null}
          {options.length ? (
            <ComboboxList aria-label="Tags to add" className="-mx-1 max-h-52 p-0">
              {(option: TagOption) => (
                <ComboboxItem
                  key={option.value}
                  value={option}
                  className={cn(CHOICE, 'pr-1.5 data-highlighted:bg-raised', option.create && 'text-parchment')}
                >
                  {option.create ? (
                    <Plus className="mt-0.5 size-4 shrink-0" aria-hidden />
                  ) : (
                    <ChoiceBox state={carrying(option.value) ? 'some' : 'off'} />
                  )}
                  {/* A new name is what the player typed, which replays mask as they mask the field it came from. */}
                  <span className={cn('min-w-0 flex-1 break-words', option.create && 'ph-no-capture')}>{option.label}</span>
                  {option.create ? null : <span className="readout mt-0.5 text-2xs text-faint">{usage.get(option.value) ?? 0}</span>}
                </ComboboxItem>
              )}
            </ComboboxList>
          ) : refusal ? null : (
            <p className="px-1 text-xs text-dim">
              {/* A tag left off a full roster is not offered, so the roster's limit is why, not the tags being on. */}
              {tags.names.some((used) => carrying(used) < rosterIds.length) && !rosterIds.every(room)
                ? `A roster can carry ${ROSTER_TAGS_PER_LIST_MAX} tags. Remove one to add another.`
                : tags.names.length
                  ? 'Every tag is on already. Type a name to add a new one.'
                  : 'Type a name to add a tag.'}
            </p>
          )}
        </Combobox>
      </PopoverContent>
    </Popover>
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
                  <span className={CHOICE}>
                    <span className="min-w-0 flex-1 break-words">{name}</span>
                    <span className="readout mt-0.5 text-2xs text-faint">{usage.get(name) ?? 0}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Rename ${name}`}
                    title="Rename"
                    className={CHOICE_SIDE_BUTTON}
                    onClick={() => setRenaming({ name, to: name })}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={`Merge ${name} into another tag`}
                    title="Merge into…"
                    className={CHOICE_SIDE_BUTTON}
                    disabled={tags.names.length < 2}
                    onClick={() => setMerging(name)}
                  >
                    <Merge className="size-3.5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${name}`}
                    title="Delete"
                    className={CHOICE_SIDE_BUTTON}
                    onClick={() => setConfirming({ kind: 'delete', name })}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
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
