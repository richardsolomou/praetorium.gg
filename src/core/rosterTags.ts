import { z } from 'zod'
import { uniqueBy } from './collections'

export const ROSTER_TAG_NAME_MAX_LENGTH = 40
export const ROSTER_TAGS_PER_LIST_MAX = 20
/** How many different tags a player may use across their lists. */
export const ROSTER_TAGS_MAX = 200
const TAGGED_ROSTERS_MAX = 2_000
const FOLDERS_MAX = 200
const id = z.string().min(1).max(64)

/**
 * What a tag is known by whatever its case, so "Tournament" and "tournament" are one tag. It ignores the reader's locale,
 * so a server and a browser in different languages agree on which names are one.
 */
export const tagKey = (name: string) => name.trim().toLowerCase()
export const sameTagName = (left: string, right: string) => tagKey(left) === tagKey(right)

/** What the library calls the lists with no tag, so no tag may take the name, whatever its case. */
export const UNTAGGED_NAME = 'Untagged'
export const isReservedTagName = (name: string) => sameTagName(name, UNTAGGED_NAME)

/** Any name a player typed, such as an old folder's or the tag a change names. */
const nameText = z.string().trim().min(1).max(ROSTER_TAG_NAME_MAX_LENGTH)
/** A name a list may carry. */
const tagName = nameText.refine((name) => !isReservedTagName(name), `${UNTAGGED_NAME} is kept for rosters with no tags`)

// The document, its table, and the actions and procedures that carry it keep their folder names, so saved documents, actions
// queued offline and older apps still open still reach it.

/**
 * A player's tags: the names each list carries. A tag is only a name in use, so it lasts while a list carries it, and every
 * list spells it the same way. A variant carries its base's tags, so only bases are tagged, and a list with no tags has no
 * entry. `folders` keeps the folders saved before tags, each with the tag it became, `filed` the folder each list was in,
 * and `given` the names its folders gave a list rather than the player, so a folder change an older app queued takes off
 * only what a folder put on, never a tag of the same name the player added themselves.
 */
export const rosterTagsSchema = z
  .strictObject({
    tagged: z
      .record(id, z.array(tagName).min(1).max(ROSTER_TAGS_PER_LIST_MAX))
      .refine((tagged) => Object.keys(tagged).length <= TAGGED_ROSTERS_MAX, 'too many tagged rosters'),
    folders: z
      .record(id, z.strictObject({ name: tagName, parentId: id.nullable() }))
      .refine((folders) => Object.keys(folders).length <= FOLDERS_MAX, 'too many folders')
      .optional(),
    filed: z
      .record(id, id)
      .refine((filed) => Object.keys(filed).length <= TAGGED_ROSTERS_MAX, 'too many filed rosters')
      .optional(),
    given: z
      .record(id, z.array(tagName).min(1).max(ROSTER_TAGS_PER_LIST_MAX))
      .refine((given) => Object.keys(given).length <= TAGGED_ROSTERS_MAX, 'too many filed rosters')
      .optional(),
  })
  .refine(({ tagged }) => {
    const spellings = new Map<string, string>()
    for (const names of Object.values(tagged)) {
      if (new Set(names.map(tagKey)).size !== names.length) return false
      for (const name of names) {
        if ((spellings.get(tagKey(name)) ?? name) !== name) return false
        spellings.set(tagKey(name), name)
      }
    }
    return spellings.size <= ROSTER_TAGS_MAX
  }, 'a list carries a tag twice, a tag is spelled two ways, or there are too many tags')

export type RosterTags = z.infer<typeof rosterTagsSchema>
type Folders = NonNullable<RosterTags['folders']>

export const NO_ROSTER_TAGS: RosterTags = { tagged: {} }

/** Every tag in use, as its lists spell it. */
export const rosterTagNames = (tags: RosterTags) => uniqueBy(Object.values(tags.tagged).flat(), tagKey)

const rosterIdsSchema = z.array(id).min(1).max(100)
const tagNames = z.array(tagName).min(1).max(ROSTER_TAGS_PER_LIST_MAX)

/**
 * One change a player makes to their tags, saved on its own so it applies to whatever the server holds by then. Names
 * match whatever their case, and a name already in use keeps the spelling it has. Renaming and deleting reach every list
 * that carries the tag. Renaming a tag to another's name merges the two only when `merge` says so, so a rename queued
 * offline never merges into a tag another device made meanwhile.
 */
export const rosterTagChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), rosterIds: rosterIdsSchema, names: tagNames }),
  z.strictObject({ kind: z.literal('remove'), rosterIds: rosterIdsSchema, names: z.array(nameText).min(1).max(ROSTER_TAGS_PER_LIST_MAX) }),
  z.strictObject({ kind: z.literal('rename'), from: nameText, to: tagName, merge: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('delete'), name: nameText }),
])

export type RosterTagChange = z.infer<typeof rosterTagChangeSchema>

// Before tags, lists were filed in nested folders. Saved documents and changes queued by older apps still come in that shape.

const folderDocumentSchema = z.object({
  folders: z.array(z.object({ id, name: nameText, parentId: id.nullable() })),
  filed: z.record(id, id),
})

const folderChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), id, name: nameText, parentId: id.nullable(), rosterIds: rosterIdsSchema.optional() }),
  z.strictObject({ kind: z.literal('rename'), id, name: nameText }),
  z.strictObject({ kind: z.literal('move'), id, parentId: id.nullable() }),
  z.strictObject({ kind: z.literal('remove'), id }),
  z.strictObject({ kind: z.literal('file'), rosterIds: rosterIdsSchema, folderId: id.nullable() }),
])

type FolderChange = z.infer<typeof folderChangeSchema>

/** A tag change, or a folder change an older app queued before tags. */
export const rosterTagOrFolderChangeSchema = z.union([rosterTagChangeSchema, folderChangeSchema])

export type RosterTagOrFolderChange = z.infer<typeof rosterTagOrFolderChangeSchema>

/** A folder's name as a tag: one named like the lists with no tag says it was a folder, as no tag may take that name. */
const folderTagName = (name: string) => (isReservedTagName(name) ? `${name.trim()} folder` : name.trim())

/** The names of a folder and every folder above it, nearest first. */
function folderPath(folders: Folders, folderId: string) {
  const path: string[] = []
  const seen = new Set<string>()
  for (let at: string | null = folderId; at && folders[at] && !seen.has(at); at = folders[at]!.parentId) {
    seen.add(at)
    path.push(folders[at]!.name)
  }
  return uniqueBy(path, tagKey)
}

/**
 * Turns saved folders into tags. Each list carries its folder's name and the name of every folder above it, so a parent's
 * tag shows the lists its folder showed with everything inside it. Folders that share a name are one tag, spelled as the
 * first of them is, and a folder holding no list leaves no tag.
 */
function tagsFromFolders({ folders, filed }: z.infer<typeof folderDocumentSchema>): RosterTags {
  const spelling = new Map<string, string>()
  for (const folder of folders) {
    const name = folderTagName(folder.name)
    if (!spelling.has(tagKey(name))) spelling.set(tagKey(name), name)
  }
  const named: Folders = Object.fromEntries(
    folders.map((folder) => [folder.id, { name: spelling.get(tagKey(folderTagName(folder.name)))!, parentId: folder.parentId }]),
  )
  return {
    tagged: Object.fromEntries(
      Object.entries(filed).flatMap(([rosterId, folderId]) => {
        const names = folderPath(named, folderId)
        return names.length ? [[rosterId, names]] : []
      }),
    ),
    folders: named,
    filed: Object.fromEntries(Object.entries(filed).filter(([, folderId]) => named[folderId])),
    // Every migrated name came from a folder.
    given: Object.fromEntries(
      Object.entries(filed).flatMap(([rosterId, folderId]) => {
        const names = folderPath(named, folderId)
        return names.length ? [[rosterId, names]] : []
      }),
    ),
  }
}

/** Reads a saved document in either shape: tags, or the folders saved before them. */
export function readRosterTags(saved: unknown): RosterTags {
  const tags = rosterTagsSchema.safeParse(saved)
  return tags.success ? tags.data : tagsFromFolders(folderDocumentSchema.parse(saved))
}

/** Only the lists in `groups`, the variant groups the player still has. */
export const liveRosterTags = (tags: RosterTags, groups: ReadonlySet<string>): RosterTags => ({
  ...tags,
  tagged: Object.fromEntries(Object.entries(tags.tagged).filter(([group]) => groups.has(group))),
  ...(tags.filed ? { filed: Object.fromEntries(Object.entries(tags.filed).filter(([group]) => groups.has(group))) } : {}),
  ...(tags.given ? { given: Object.fromEntries(Object.entries(tags.given).filter(([group]) => groups.has(group))) } : {}),
})

/** Keeps `given` to names the lists still carry, so a name the player took off or renamed is no longer a folder's. */
function tidyGiven(tags: RosterTags): RosterTags {
  if (!tags.given) return tags
  const given = Object.fromEntries(
    Object.entries(tags.given).flatMap(([rosterId, names]) => {
      const kept = names.filter((name) => tags.tagged[rosterId]?.includes(name))
      return kept.length ? [[rosterId, kept]] : []
    }),
  )
  return { ...tags, given }
}

/** `name` as the player's lists already spell it, or as given when none carries it. */
const spelled = (current: RosterTags, name: string) => rosterTagNames(current).find((used) => sameTagName(used, name)) ?? name.trim()

function withNames(current: RosterTags, rosterIds: readonly string[], names: (existing: readonly string[]) => string[]): RosterTags {
  const tagged = { ...current.tagged }
  for (const rosterId of rosterIds) {
    const next = uniqueBy(names(tagged[rosterId] ?? []), tagKey)
    if (next.length) tagged[rosterId] = next
    else delete tagged[rosterId]
  }
  return { ...current, tagged }
}

/** The change applied, or null when it cannot apply, such as a rename into a tag in use that does not ask to merge. */
function applyOne(current: RosterTags, change: RosterTagChange): RosterTags | null {
  switch (change.kind) {
    case 'add': {
      const names = change.names.map((name) => spelled(current, name))
      const added = withNames(current, change.rosterIds, (existing) => [...existing, ...names])
      // A name the player adds is theirs, even one a folder gave first.
      return current.given
        ? {
            ...added,
            given: Object.fromEntries(
              Object.entries(current.given).map(([rosterId, given]) => [
                rosterId,
                change.rosterIds.includes(rosterId) ? given.filter((name) => !names.some((own) => sameTagName(own, name))) : given,
              ]),
            ),
          }
        : added
    }
    case 'remove':
      return withNames(current, change.rosterIds, (existing) =>
        existing.filter((name) => !change.names.some((gone) => sameTagName(gone, name))),
      )
    case 'rename': {
      const into = rosterTagNames(current).find((name) => !sameTagName(name, change.from) && sameTagName(name, change.to))
      if (into && !change.merge) return null
      // Renamed to its own name in another case, a tag is respelled.
      const to = into ?? change.to.trim()
      const renamed = (name: string) => (sameTagName(name, change.from) ? to : name)
      const next = withNames(current, Object.keys(current.tagged), (existing) => existing.map(renamed))
      // An old folder that became this tag is renamed with it, so a queued filing into it gives the new name.
      return {
        ...next,
        ...(current.folders
          ? {
              folders: Object.fromEntries(
                Object.entries(current.folders).map(([at, folder]) => [at, { ...folder, name: renamed(folder.name) }]),
              ),
            }
          : {}),
        ...(current.given
          ? {
              given: Object.fromEntries(
                Object.entries(current.given).map(([rosterId, given]) => [rosterId, uniqueBy(given.map(renamed), tagKey)]),
              ),
            }
          : {}),
      }
    }
    case 'delete':
      return withNames(current, Object.keys(current.tagged), (existing) => existing.filter((name) => !sameTagName(name, change.name)))
  }
}

/** Every folder inside `folderId`, however deep, and the folder itself. */
function folderAndInside(folders: Folders, folderId: string) {
  const inside = new Set([folderId])
  for (let grew = true; grew;) {
    grew = false
    for (const [at, folder] of Object.entries(folders))
      if (folder.parentId && inside.has(folder.parentId) && !inside.has(at)) {
        inside.add(at)
        grew = true
      }
  }
  return inside
}

/**
 * Moves the old folders and filings to `folders` and `filed`, and each list from the names its old folder and those
 * above it gave it to the names its new one gives, leaving every other tag it carries as it is.
 */
function refiled(current: RosterTags, folders: Folders, filed: Record<string, string>): RosterTags {
  const before = current.folders ?? {}
  const was = current.filed ?? {}
  const pathOf = (all: Folders, folderId: string | undefined) => (folderId ? folderPath(all, folderId) : [])
  const spelling = new Map(rosterTagNames(current).map((name) => [tagKey(name), name]))
  const tagged = { ...current.tagged }
  const given = { ...current.given }
  const has = (names: readonly string[], name: string) => names.some((other) => sameTagName(other, name))
  for (const rosterId of new Set([...Object.keys(was), ...Object.keys(filed)])) {
    const old = pathOf(before, was[rosterId])
    const now = pathOf(folders, filed[rosterId])
    // Only the names that change: a folder above that stays, and whose tag the player took off, stays off.
    const gone = old.filter((name) => !has(now, name))
    const added = now.filter((name) => !has(old, name)).map((name) => spelling.get(tagKey(name)) ?? name)
    if (!gone.length && !added.length) continue
    const existing = tagged[rosterId] ?? []
    // A document from before `given` was kept counts its old folder's names as given.
    const folderGave = current.given ? (given[rosterId] ?? []) : old
    const off = gone.filter((name) => has(folderGave, name))
    const fresh = added.filter((name) => !has(existing, name))
    const names = uniqueBy([...existing.filter((name) => !has(off, name)), ...added], tagKey)
    const nowGiven = uniqueBy([...folderGave.filter((name) => !has(off, name)), ...fresh], tagKey)
    if (names.length) tagged[rosterId] = names
    else delete tagged[rosterId]
    if (nowGiven.length) given[rosterId] = nowGiven
    else delete given[rosterId]
  }
  return { tagged, folders, filed, given }
}

/**
 * What a folder change an older app queued means for tags: the folders and filings change as they did in that app, and
 * each list they reach trades its old folder's names for its new folder's. A list's own tags stay, so a tag added on a
 * newer device survives an older device's filing, and a folder deleted, moved or renamed reaches only the lists in it.
 */
function applyFolderChange(current: RosterTags, change: FolderChange): RosterTags {
  const folders = current.folders ?? {}
  const filed = current.filed ?? {}
  switch (change.kind) {
    case 'add': {
      const added = { ...folders, [change.id]: { name: folderTagName(change.name), parentId: change.parentId } }
      const rosterIds = change.rosterIds ?? []
      return filedInto(
        refiled(current, added, { ...filed, ...Object.fromEntries(rosterIds.map((rosterId) => [rosterId, change.id])) }),
        rosterIds,
        change.id,
      )
    }
    case 'rename':
      if (!folders[change.id]) return current
      return refiled(current, { ...folders, [change.id]: { ...folders[change.id]!, name: folderTagName(change.name) } }, filed)
    case 'move':
      // Never into itself, a folder inside it, or a folder another device deleted.
      if (
        !folders[change.id] ||
        (change.parentId && (!folders[change.parentId] || folderAndInside(folders, change.id).has(change.parentId)))
      )
        return current
      return refiled(current, { ...folders, [change.id]: { ...folders[change.id]!, parentId: change.parentId } }, filed)
    case 'remove': {
      // The folders inside go too, and their lists move up to the folder it was in.
      if (!folders[change.id]) return current
      const gone = folderAndInside(folders, change.id)
      const parentId = folders[change.id]!.parentId
      return refiled(
        current,
        Object.fromEntries(Object.entries(folders).filter(([at]) => !gone.has(at))),
        Object.fromEntries(
          Object.entries(filed).flatMap(([rosterId, folderId]) =>
            !gone.has(folderId) ? [[rosterId, folderId]] : parentId ? [[rosterId, parentId]] : [],
          ),
        ),
      )
    }
    case 'file': {
      // A folder another device deleted takes nothing.
      if (change.folderId && !folders[change.folderId]) return current
      const next = { ...filed }
      for (const rosterId of change.rosterIds) {
        if (change.folderId) next[rosterId] = change.folderId
        else delete next[rosterId]
      }
      return change.folderId
        ? filedInto(refiled(current, folders, next), change.rosterIds, change.folderId)
        : refiled(current, folders, next)
    }
  }
}

/** A list filed into a folder carries that folder's own tag, even one the player took off while the list was below it. */
const filedInto = (current: RosterTags, rosterIds: readonly string[], folderId: string) => {
  const name = spelled(current, current.folders![folderId]!.name)
  const given = { ...current.given }
  for (const rosterId of rosterIds)
    if (!current.tagged[rosterId]?.some((own) => sameTagName(own, name)))
      given[rosterId] = uniqueBy([...(given[rosterId] ?? []), name], tagKey)
  return { ...withNames(current, rosterIds, (existing) => [...existing, name]), given }
}

const isFolderChange = (change: RosterTagOrFolderChange): change is FolderChange =>
  change.kind === 'move' || change.kind === 'file' || 'id' in change

/**
 * Applies one change, or what an older app's folder change stands for, or answers null when it cannot: a list would pass
 * the number of tags it may carry, the player the number of tags they may keep, or a rename would merge unasked. With
 * `groups`, the variant groups the player still has, tags on deleted lists are dropped as it goes.
 */
export function changedRosterTags(current: RosterTags, change: RosterTagOrFolderChange, groups?: ReadonlySet<string>): RosterTags | null {
  const applied = isFolderChange(change) ? applyFolderChange(current, change) : applyOne(current, change)
  if (!applied) return null
  const changed = tidyGiven(applied)
  const next = groups ? liveRosterTags(changed, groups) : changed
  return rosterTagsSchema.safeParse(next).success ? next : null
}

/** Applies a change, or keeps the tags as they are when it cannot apply, as a device does until the server answers. */
export const applyRosterTagChange = (current: RosterTags, change: RosterTagOrFolderChange) => changedRosterTags(current, change) ?? current
