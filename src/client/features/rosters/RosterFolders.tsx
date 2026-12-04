import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { EllipsisVertical, Folder, FolderInput, FolderPlus, Inbox, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useState, type DragEvent } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { ContextMenuItem, DropdownMenuItem } from '../../components/Menu'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  applyRosterFolderChange,
  childFolders,
  folderMoveTargets,
  folderPath,
  folderTree,
  NO_ROSTER_FOLDERS,
  ROSTER_FOLDER_NAME_MAX_LENGTH,
  ROSTER_FOLDERS_MAX,
  type RosterFolder,
  type RosterFolderChange,
  type RosterFolders,
} from '../../../core/rosterFolders'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { changeRosterFolders } from '../../functions'
import { rosterFoldersQuery } from '../../queries'
import { countLabel } from '../../text'

/**
 * The player's folders. Each change shows at once and is saved on its own, so the server applies it to whatever it holds
 * by then rather than to what this device last read; once the last save settles, the folders are read back.
 */
export function useRosterFolders(signedIn: boolean) {
  const queryClient = useQueryClient()
  const { queryKey } = rosterFoldersQuery()
  const query = useQuery({ ...rosterFoldersQuery(), enabled: signedIn })
  const folders = query.data ?? NO_ROSTER_FOLDERS
  const save = useMutation({
    mutationKey: queryKey,
    scope: { id: 'roster-folders' },
    mutationFn: (change: RosterFolderChange) => changeRosterFolders({ data: change }),
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: queryKey }) <= 1) void queryClient.invalidateQueries({ queryKey })
    },
  })
  const apply = (change: RosterFolderChange) => {
    const current = queryClient.getQueryData<RosterFolders>(queryKey)
    if (current) queryClient.setQueryData(queryKey, applyRosterFolderChange(current, change))
    save.mutate(change)
  }
  return {
    folders,
    pending: signedIn && query.isPending,
    full: folders.folders.length >= ROSTER_FOLDERS_MAX,
    error: save.error,
    folderOf: (rosterId: string) => folders.filed[rosterId] ?? null,
    /** Creates a folder inside `parentId`, or at the top level, and files `rosterIds` in it in the same save. */
    create: (name: string, parentId: string | null, rosterIds?: readonly string[]) =>
      apply({ kind: 'add', id: crypto.randomUUID(), name, parentId, rosterIds: rosterIds?.length ? [...rosterIds] : undefined }),
    rename: (folderId: string, name: string) => apply({ kind: 'rename', id: folderId, name }),
    move: (folderId: string, parentId: string | null) => apply({ kind: 'move', id: folderId, parentId }),
    remove: (folderId: string) => apply({ kind: 'remove', id: folderId }),
    file: (rosterIds: readonly string[], folderId: string | null) => {
      if (rosterIds.length) apply({ kind: 'file', rosterIds: [...rosterIds], folderId })
    },
  }
}

export type RosterFolderActions = ReturnType<typeof useRosterFolders>

/** Names a new folder, or renames one. */
export function FolderNameDialog({
  open,
  initial = '',
  title,
  action,
  onSave,
  onClose,
}: {
  open: boolean
  initial?: string
  title: string
  action: string
  onSave: (name: string) => void
  onClose: () => void
}) {
  const id = useId()
  const [name, setName] = useState(initial)
  const trimmed = name.trim()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent fit>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault()
            if (!trimmed) return
            onSave(trimmed)
            onClose()
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <DialogBody className="grid gap-2">
            <Label htmlFor={id}>Folder name</Label>
            <Input
              id={id}
              value={name}
              maxLength={ROSTER_FOLDER_NAME_MAX_LENGTH}
              placeholder="Tournament, Trying out, Necrons…"
              onChange={(event) => setName(event.target.value)}
            />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Every folder as a tree to pick a destination from, with the top level first. */
function FolderPicker({
  folders,
  topLabel,
  disabled,
  onPick,
}: {
  folders: readonly RosterFolder[]
  topLabel: string
  disabled: (folderId: string | null) => boolean
  onPick: (folderId: string | null) => void
}) {
  return (
    <>
      <Button variant="ghost" className="justify-start" disabled={disabled(null)} onClick={() => onPick(null)}>
        <Inbox /> {topLabel}
      </Button>
      {folderTree(folders).map(({ folder, depth }) => (
        <Button
          key={folder.id}
          variant="ghost"
          className="justify-start"
          style={{ paddingLeft: `${0.625 + (depth + 1) * 1.25}rem` }}
          disabled={disabled(folder.id)}
          onClick={() => onPick(folder.id)}
        >
          <Folder /> <span className="truncate">{folder.name}</span>
        </Button>
      ))}
    </>
  )
}

/** Files one list, or every selected one, in a folder, in a new folder, or in none. */
export function MoveToFolderDialog({
  rosterIds,
  folders,
  onMoved,
  onClose,
}: {
  /** The bases being moved; their variants go with them. */
  rosterIds: readonly string[] | null
  folders: RosterFolderActions
  onMoved?: () => void
  onClose: () => void
}) {
  const [naming, setNaming] = useState(false)
  const ids = rosterIds ?? []
  const current = new Set(ids.map((id) => folders.folderOf(id)))
  const only = current.size === 1 ? [...current][0] : undefined
  const move = (folderId: string | null) => {
    folders.file(ids, folderId)
    onMoved?.()
    onClose()
  }
  return (
    <>
      <Dialog open={Boolean(rosterIds) && !naming} onOpenChange={(next) => !next && onClose()}>
        <DialogContent fit>
          <DialogHeader>
            <DialogTitle>Move to folder</DialogTitle>
            <DialogDescription>
              {ids.length === 1 ? 'Its variants move with it.' : `${countLabel(ids.length, 'roster')}, each with its variants.`}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-1">
            <FolderPicker folders={folders.folders.folders} topLabel="Not in a folder" disabled={(id) => only === id} onPick={move} />
            <Button variant="ghost" className="justify-start text-parchment" disabled={folders.full} onClick={() => setNaming(true)}>
              <FolderPlus /> New folder…
            </Button>
          </DialogBody>
        </DialogContent>
      </Dialog>
      <FolderNameDialog
        key={String(naming)}
        open={naming}
        title="New folder"
        action="Create and move"
        onSave={(name) => {
          folders.create(name, null, ids)
          onMoved?.()
        }}
        onClose={() => {
          setNaming(false)
          onClose()
        }}
      />
    </>
  )
}

/** Moves a folder, with everything in it, into another folder or to the top level, never into itself. */
export function MoveFolderDialog({
  folder,
  folders,
  onClose,
}: {
  folder: RosterFolder | null
  folders: RosterFolderActions
  onClose: () => void
}) {
  const all = folders.folders.folders
  const canMove = folder ? folderMoveTargets(all, folder.id) : () => false
  return (
    <Dialog open={Boolean(folder)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent fit>
        <DialogHeader>
          <DialogTitle>Move {folder?.name}</DialogTitle>
          <DialogDescription>Everything in it moves too.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-1">
          <FolderPicker
            folders={all}
            topLabel="Top level"
            disabled={(id) => !canMove(id)}
            onPick={(parentId) => {
              if (folder) folders.move(folder.id, parentId)
              onClose()
            }}
          />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

/** What a dragged card carries: a list with its variants, one variant on its own, or a folder. */
export const ROSTER_DRAG_TYPE = 'application/x-praetorium-roster'
export const VARIANT_DRAG_TYPE = 'application/x-praetorium-variant'
const FOLDER_DRAG_TYPE = 'application/x-praetorium-folder'
const DRAG_TYPES = { roster: ROSTER_DRAG_TYPE, variant: VARIANT_DRAG_TYPE, folder: FOLDER_DRAG_TYPE } as const

/** A dropped variant names the base it came from, so dropping it back on its own card does nothing. */
export type DroppedItem = { kind: 'roster' | 'folder'; id: string } | { kind: 'variant'; id: string; baseId: string }

/**
 * A dragged folder also names itself in a type of its own, since a target can read a drag's types while it hovers but its
 * data only once it drops. Browsers lower-case types, so the id travels as lower-case hex to keep "ABC" and "abc" apart.
 */
const FOLDER_ID_TYPE = `${FOLDER_DRAG_TYPE}-id-`
const folderIdType = (folderId: string) =>
  FOLDER_ID_TYPE + [...new TextEncoder().encode(folderId)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
const draggedFolder = (event: DragEvent) => {
  const hex = event.dataTransfer.types.find((type) => type.startsWith(FOLDER_ID_TYPE))?.slice(FOLDER_ID_TYPE.length)
  return hex ? new TextDecoder().decode(Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))) : null
}

/**
 * Makes an element take a dragged item of `kinds`: highlighted while one is over it, and handing it over when dropped. A
 * folder `takesFolder` refuses is neither highlighted nor dropped.
 */
function useDrop(onDrop: (item: DroppedItem) => void, kinds: readonly DroppedItem['kind'][], takesFolder?: (folderId: string) => boolean) {
  const [over, setOver] = useState(false)
  const kind = (event: DragEvent) =>
    kinds.find(
      (candidate) =>
        event.dataTransfer.types.includes(DRAG_TYPES[candidate]) &&
        !(candidate === 'folder' && takesFolder && !takesFolder(draggedFolder(event) ?? '')),
    ) ?? null
  return {
    over,
    props: {
      onDragOver: (event: DragEvent) => {
        if (!kind(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (event: DragEvent) => {
        setOver(false)
        const dropped = kind(event)
        if (!dropped) return
        event.preventDefault()
        // A folder inside a tile or a card inside the list would otherwise hand the same drop on to the target around it.
        event.stopPropagation()
        const data = event.dataTransfer.getData(DRAG_TYPES[dropped])
        onDrop(
          dropped === 'variant' ? { kind: dropped, ...(JSON.parse(data) as { id: string; baseId: string }) } : { kind: dropped, id: data },
        )
      },
    },
  }
}

/**
 * While a variant is dragged, the whole page takes it except the card it came from: dropped anywhere outside that card,
 * it becomes a roster of its own. Folder targets stop the drop first and file it as well. Returns the base of the variant
 * in the air, so its card can say where outside begins.
 */
export function useVariantDetach(onDetach: (variantId: string) => void) {
  const [dragged, setDragged] = useState<{ id: string; baseId: string } | null>(null)
  const detach = useEffectEvent(onDetach)
  useEffect(() => {
    let current: { id: string; baseId: string } | null = null
    const outside = (event: globalThis.DragEvent) =>
      current !== null &&
      (event.target as Element | null)?.closest?.('[data-roster-group]')?.getAttribute('data-roster-group') !== current.baseId
    const start = (event: globalThis.DragEvent) => {
      const data = event.dataTransfer?.getData(VARIANT_DRAG_TYPE)
      current = data ? (JSON.parse(data) as { id: string; baseId: string }) : null
      setDragged(current)
    }
    const over = (event: globalThis.DragEvent) => {
      if (outside(event)) event.preventDefault()
    }
    const drop = (event: globalThis.DragEvent) => {
      if (outside(event)) {
        event.preventDefault()
        detach(current!.id)
      }
      current = null
      setDragged(null)
    }
    const end = () => {
      current = null
      setDragged(null)
    }
    window.addEventListener('dragstart', start)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    window.addEventListener('dragend', end)
    return () => {
      window.removeEventListener('dragstart', start)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
      window.removeEventListener('dragend', end)
    }
  }, [])
  return dragged?.baseId ?? null
}

/** What can be done to a folder, from its chip or from the heading while it is open. */
export type FolderActions = {
  onNewInside: (folder: RosterFolder) => void
  /** False when the folder is as deep as folders go, or the player has as many folders as they may keep. */
  canNewInside: (folder: RosterFolder) => boolean
  onRename: (folder: RosterFolder) => void
  onMove: (folder: RosterFolder) => void
  onDelete: (folder: RosterFolder) => void
}

/** A folder's actions, in whichever menu asked for them. */
function FolderActionItems({
  Item,
  folder,
  actions,
}: {
  Item: typeof DropdownMenuItem | typeof ContextMenuItem
  folder: RosterFolder
  actions: FolderActions
}) {
  return (
    <>
      <Item disabled={!actions.canNewInside(folder)} onClick={() => actions.onNewInside(folder)}>
        <FolderPlus /> New folder inside…
      </Item>
      <Item onClick={() => actions.onRename(folder)}>
        <Pencil /> Rename folder
      </Item>
      <Item onClick={() => actions.onMove(folder)}>
        <FolderInput /> Move folder…
      </Item>
      <Item variant="destructive" onClick={() => actions.onDelete(folder)}>
        <Trash2 /> Delete folder
      </Item>
    </>
  )
}

/** The open folder's menu, beside its name in the library's heading. */
export function FolderMenu({ folder, actions }: { folder: RosterFolder; actions: FolderActions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" className="-my-2 self-center" aria-label={`Actions for ${folder.name}`} />}
      >
        <EllipsisVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max">
        <FolderActionItems Item={DropdownMenuItem} folder={folder} actions={actions} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The `folder` search value for the lists in no folder. */
export const UNFILED = 'unfiled'

/** Where the library is: every list, one folder with everything inside it, or the lists in no folder. */
export type FolderScope = { kind: 'all' } | { kind: 'unfiled' } | { kind: 'folder'; folder: RosterFolder }

const CHIP = 'h-8 shrink-0 rounded-full px-3 font-normal text-dim hover:text-bone'
/** The open folder is marked green, the mark of what is current; the folders above it are only raised. */
const CHIP_OPEN = 'border-parchment bg-raised text-bone'
const CHIP_ABOVE = 'bg-raised text-bone'
const CHIP_DROP = 'outline-2 outline-offset-1 outline-parchment'

function ChipCount({ count }: { count: number }) {
  return (
    <span aria-hidden className="readout text-xs font-semibold text-faint">
      {count}
    </span>
  )
}

/** A chip that opens a scope; a folder's also takes dropped rosters and folders, and opens the folder's menu on right-click. */
function ScopeChip({
  label,
  count,
  folder,
  search,
  state,
  onDrop,
  takesFolder,
  actions,
}: {
  label: string
  count: number
  folder?: RosterFolder
  search: string | undefined
  state: 'open' | 'above' | null
  onDrop?: (item: DroppedItem) => void
  takesFolder?: (folderId: string) => boolean
  actions: FolderActions
}) {
  const drop = useDrop((item) => onDrop?.(item), onDrop ? ['roster', 'variant', 'folder'] : [], takesFolder)
  const chip = (
    <Link
      from="/rosters/"
      to="/rosters"
      // Opening a folder keeps the search and filters, which then reach into it.
      search={(previous) => ({ ...previous, folder: search })}
      // Every chip's address shares the open one's search, so only an exact match is the current scope.
      activeOptions={{ exact: true }}
      aria-current={state === 'open' ? 'page' : undefined}
      // A folder named like a scope, such as "All", still reads as a folder.
      aria-label={`${folder ? 'Folder ' : ''}${label}, ${countLabel(count, 'roster')}`}
      title={label}
      data-folder={folder?.name}
      {...drop.props}
      onDragStart={
        folder
          ? (event) => {
              event.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id)
              event.dataTransfer.setData(folderIdType(folder.id), folder.id)
              event.dataTransfer.effectAllowed = 'copyMove'
            }
          : undefined
      }
      className={cn(
        buttonClass({ variant: 'outline', size: 'sm' }),
        CHIP,
        state === 'open' ? CHIP_OPEN : state === 'above' ? CHIP_ABOVE : null,
        drop.over && CHIP_DROP,
      )}
    >
      {folder ? <Folder className="text-parchment" aria-hidden /> : null}
      <span className="max-w-48 truncate">{label}</span>
      <ChipCount count={count} />
    </Link>
  )
  if (!folder) return chip
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className="flex shrink-0" />}>{chip}</ContextMenuTrigger>
      <ContextMenuContent className="w-max">
        <FolderActionItems Item={ContextMenuItem} folder={folder} actions={actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

function NewFolderChip({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" className={cn(CHIP, 'border-dashed text-parchment hover:text-parchment')} onClick={onClick}>
      <FolderPlus /> New folder
    </Button>
  )
}

/**
 * The library's folders as chips under its filters, there from the start so a player finds them before making one. The first
 * row picks every list, a top-level folder, or the lists in no folder; each folder opened beneath adds a row of the folders
 * inside it, so the path down and the folders beside it stay in sight. A row's "New folder" makes one at that row's level.
 */
export function FolderStrip({
  folders,
  scope,
  count,
  onDrop,
  onNew,
  canNew,
  actions,
}: {
  folders: readonly RosterFolder[]
  scope: FolderScope
  /** How many lists a scope holds: every list for null, the lists in no folder for `UNFILED`, else a folder with all inside it. */
  count: (scope: string | null) => number
  onDrop: (item: DroppedItem, folderId: string | null) => void
  /** Makes a folder at the top level, when null, or inside the folder given. */
  onNew: (parentId: string | null) => void
  canNew: (parentId: string | null) => boolean
  actions: FolderActions
}) {
  const path = scope.kind === 'folder' ? [...folderPath(folders, scope.folder.id), scope.folder] : []
  /**
   * Whether a chip takes a dragged folder. One this tab has not loaded yet, such as one made in another tab, goes to the
   * save, which applies it to the folders the server holds.
   */
  const takesFolderInto = (parentId: string | null) => (folderId: string) =>
    !folders.some((entry) => entry.id === folderId) || folderMoveTargets(folders, folderId)(parentId)
  // A drag from another tab may carry no id type, so the drop checks the folder again.
  const dropInto = (parentId: string | null) => (item: DroppedItem) =>
    (item.kind !== 'folder' || takesFolderInto(parentId)(item.id)) && onDrop(item, parentId)
  const stateOf = (folder: RosterFolder) => (folder === path.at(-1) ? 'open' : path.includes(folder) ? 'above' : null)
  const folderChip = (folder: RosterFolder) => (
    <li key={folder.id} className="flex shrink-0">
      <ScopeChip
        label={folder.name}
        count={count(folder.id)}
        folder={folder}
        search={folder.id}
        state={stateOf(folder)}
        onDrop={dropInto(folder.id)}
        takesFolder={takesFolderInto(folder.id)}
        actions={actions}
      />
    </li>
  )
  const newFolder = (parentId: string | null) =>
    canNew(parentId) ? (
      <li className="flex shrink-0">
        <NewFolderChip onClick={() => onNew(parentId)} />
      </li>
    ) : null
  // Each opened folder with folders inside it adds their row.
  const deeper = path.map((above) => ({ parent: above, inside: childFolders(folders, above.id) })).filter(({ inside }) => inside.length)
  const row = 'flex gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible'
  return (
    <nav aria-label="Folders" className="grid gap-1.5">
      <ul aria-label="Top level" className={row}>
        <li className="flex shrink-0">
          <ScopeChip label="All" count={count(null)} search={undefined} state={scope.kind === 'all' ? 'open' : null} actions={actions} />
        </li>
        {childFolders(folders, null).map(folderChip)}
        {folders.length || scope.kind === 'unfiled' ? (
          <li className="flex shrink-0">
            <ScopeChip
              label="Not in a folder"
              count={count(UNFILED)}
              search={UNFILED}
              state={scope.kind === 'unfiled' ? 'open' : null}
              onDrop={dropInto(null)}
              takesFolder={takesFolderInto(null)}
              actions={actions}
            />
          </li>
        ) : null}
        {newFolder(null)}
      </ul>
      {deeper.map(({ parent, inside }) => (
        <ul key={parent.id} aria-label={`Inside ${parent.name}`} className={cn(row, 'border-l-2 border-edge pl-2')}>
          {inside.map(folderChip)}
          {newFolder(parent.id)}
        </ul>
      ))}
    </nav>
  )
}
