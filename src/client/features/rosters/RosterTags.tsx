import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Merge, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import {
  applyRosterTagChange,
  NO_ROSTER_TAGS,
  readRosterTags,
  isReservedTagName,
  ROSTER_TAG_NAME_MAX_LENGTH,
  ROSTER_TAGS_MAX,
  ROSTER_TAGS_PER_LIST_MAX,
  rosterTagNames,
  sameTagName,
  type RosterTagChange,
  UNTAGGED_NAME,
} from '../../../core/rosterTags'
import { ChoiceBox, CHOICE, CHOICE_ROW, CHOICE_SIDE_BUTTON } from '../../components/FilterBar'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { SearchableSelect, ungrouped } from '../../components/SearchableSelect'
import { SearchField } from '../../components/SearchField'
import { changeRosterFolders } from '../../functions'
import { OfflineRefusal } from '../../offline/offlineRefusal'
import { rosterFoldersQuery } from '../../queries'
import { countLabel, matchesSearch } from '../../text'
import { UNTAGGED } from './rosterSearch'
import { TAG_CHIP } from './RosterSummary'

type Listed = { id: string; baseRosterId?: string | null }

/**
 * The player's tags. Each change shows at once and is saved on its own, so the server applies it to whatever it holds
 * by then rather than to what this device last read; once the last save settles, the tags are read back.
 */
export function useRosterTags(signedIn: boolean) {
  const queryClient = useQueryClient()
  const { queryKey } = rosterFoldersQuery()
  // A screen saved before tags holds folders, which read as tags.
  const query = useQuery({ ...rosterFoldersQuery(), enabled: signedIn, select: readRosterTags })
  const saved = query.data ?? NO_ROSTER_TAGS
  const save = useMutation({
    mutationKey: queryKey,
    scope: { id: 'roster-folders' },
    mutationFn: (change: RosterTagChange) => changeRosterFolders({ data: change }),
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: queryKey }) <= 1) void queryClient.invalidateQueries({ queryKey })
    },
  })
  const apply = (change: RosterTagChange) => {
    const current = queryClient.getQueryData(queryKey)
    if (current) queryClient.setQueryData(queryKey, applyRosterTagChange(readRosterTags(current), change))
    save.mutate(change)
  }
  /** The tags on a list, a variant carrying its base's. */
  const namesOf = (roster: Listed) => saved.tagged[roster.baseRosterId ?? roster.id] ?? []
  return {
    names: rosterTagNames(saved),
    namesOf,
    /** What the Tags filter knows a list by: its tags, or Untagged when it has none. */
    filterValuesOf: (roster: Listed) => {
      const names = namesOf(roster)
      return names.length ? names : [UNTAGGED]
    },
    /** The tag a folder from before tags became, for a link that still names the folder. */
    folderTag: (folderId: string) => saved.folders?.[folderId],
    read: query.data !== undefined,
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
    rename: (from: string, to: string) => apply({ kind: 'rename', from, to }),
    delete: (name: string) => apply({ kind: 'delete', name }),
  }
}

export type RosterTagActions = ReturnType<typeof useRosterTags>

/** The lists a picker tags, one or every selected one, and what it opens beside. They are bases; variants follow them. */
export type TagTarget = { rosterIds: string[]; anchor: () => Element | null }

/**
 * Tags lists as Notion's multi-select does: their tags as chips to take off, then a search over the tags in use, the most
 * used first, with a new name made as it is typed. Each change saves as it is made. A tag only some of the lists carry
 * shows as partly chosen, and choosing it puts it on the rest.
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
  const [highlight, setHighlight] = useState(0)
  const popup = useRef<HTMLDivElement>(null)
  const rosterIds = target?.rosterIds ?? []
  const carrying = (name: string) => rosterIds.filter((id) => tags.namesOf({ id }).some((used) => sameTagName(used, name))).length
  const chosen = tags.names.filter((name) => carrying(name))
  const name = typed.trim()
  const offered = tags.names
    .filter((used) => carrying(used) < rosterIds.length && matchesSearch(used, typed))
    .toSorted((left, right) => (usage.get(right) ?? 0) - (usage.get(left) ?? 0) || left.localeCompare(right))
  const isNew = Boolean(name) && !tags.names.some((used) => sameTagName(used, name))
  const full = rosterIds.some((id) => tags.namesOf({ id }).length >= ROSTER_TAGS_PER_LIST_MAX)
  // Why nothing can be added, said rather than refused without a word.
  const refusal = full
    ? `A roster can carry ${ROSTER_TAGS_PER_LIST_MAX} tags. Remove one to add another.`
    : isNew && isReservedTagName(name)
      ? `${UNTAGGED_NAME} is kept for rosters with no tags.`
      : isNew && tags.names.length >= ROSTER_TAGS_MAX
        ? `You have ${ROSTER_TAGS_MAX} tags, as many as you can keep. Delete one in Manage tags to make another.`
        : null
  // A new name leads, so Enter makes what was typed rather than the nearest tag that contains it.
  const create = isNew && !refusal ? name : null
  const options = full
    ? []
    : [...(create ? [{ create: true, name: create }] : []), ...offered.map((used) => ({ create: false, name: used }))]
  const at = Math.min(highlight, Math.max(options.length - 1, 0))
  const choose = (option: (typeof options)[number] | undefined) => {
    if (!option) return
    tags.add(rosterIds, [option.name])
    setTyped('')
    setHighlight(0)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlight((at + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % Math.max(options.length, 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(options[at])
    }
  }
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
        ref={popup}
        anchor={target?.anchor}
        align="end"
        // Opening it is for typing, so the search takes the focus rather than the first chip's ×.
        initialFocus={() => popup.current?.querySelector('input') ?? true}
        className="w-80 max-w-[calc(100vw-1.5rem)]"
      >
        {chosen.length ? (
          <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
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
        <SearchField
          value={typed}
          onChange={(next) => {
            setTyped(next)
            setHighlight(0)
          }}
          placeholder="Find or add a tag…"
          label="Find or add a tag"
          clearLabel="Clear"
          maxLength={ROSTER_TAG_NAME_MAX_LENGTH}
          onKeyDown={onKeyDown}
        />
        {refusal ? <p className="px-1 text-xs text-dim">{refusal}</p> : null}
        {options.length ? (
          <ul aria-label="Tags to add" className="-mx-1 grid max-h-52 grid-cols-1 gap-px overflow-y-auto">
            {options.map((option, index) => (
              <li key={option.create ? 'create' : option.name} className={cn(CHOICE_ROW, index === at && 'bg-raised')}>
                <button
                  type="button"
                  className={cn(CHOICE, option.create && 'text-parchment')}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => choose(option)}
                >
                  {option.create ? (
                    <Plus className="mt-0.5 size-4 shrink-0" aria-hidden />
                  ) : (
                    <ChoiceBox state={carrying(option.name) ? 'some' : 'off'} />
                  )}
                  <span className="min-w-0 flex-1 break-words">{option.create ? `Create “${option.name}”` : option.name}</span>
                  {option.create ? null : <span className="readout mt-0.5 text-2xs text-faint">{usage.get(option.name) ?? 0}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : refusal ? null : (
          <p className="px-1 text-xs text-dim">
            {tags.names.length ? 'Every tag is on already. Type a name to add a new one.' : 'Type a name to add a tag.'}
          </p>
        )}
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
  onClose,
}: {
  open: boolean
  tags: RosterTagActions
  usage: ReadonlyMap<string, number>
  onClose: () => void
}) {
  const [typed, setTyped] = useState('')
  const [renaming, setRenaming] = useState<{ name: string; to: string } | null>(null)
  const [merging, setMerging] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<{ kind: 'merge'; from: string; to: string } | { kind: 'delete'; name: string } | null>(null)
  const shown = tags.names.filter((name) => matchesSearch(name, typed)).toSorted((left, right) => left.localeCompare(right))
  const lists = (name: string) => countLabel(usage.get(name) ?? 0, 'roster')
  const into = (from: string, to: string) => tags.names.find((name) => !sameTagName(name, from) && sameTagName(name, to))
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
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
                      else if (to && to !== name) tags.rename(name, to)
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
          <Button onClick={onClose}>Done</Button>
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
          if (confirming?.kind === 'merge') tags.rename(confirming.from, confirming.to)
          else if (confirming) tags.delete(confirming.name)
          setConfirming(null)
        }}
      />
    </Dialog>
  )
}
