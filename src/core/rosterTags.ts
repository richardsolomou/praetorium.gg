import { z } from 'zod'

export const ROSTER_TAG_NAME_MAX_LENGTH = 40
export const ROSTER_TAGS_PER_LIST_MAX = 20
/** How many different tags a player may use across their lists. */
export const ROSTER_TAGS_MAX = 200
const TAGGED_ROSTERS_MAX = 2_000
const FOLDER_NAMES_MAX = 200
const id = z.string().min(1).max(64)

/** Names compare whatever their case, so "Tournament" and "tournament" are one tag. */
export const sameTagName = (left: string, right: string) => left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase()

/** What the library calls the lists with no tag, so no tag may take the name, whatever its case. */
export const UNTAGGED_NAME = 'Untagged'
export const isReservedTagName = (name: string) => sameTagName(name, UNTAGGED_NAME)

/** Any name a player typed, such as an old folder's or the tag a change names. */
const nameText = z.string().trim().min(1).max(ROSTER_TAG_NAME_MAX_LENGTH)
/** A name a list may carry. */
const tagName = nameText.refine((name) => !isReservedTagName(name), `${UNTAGGED_NAME} is kept for rosters with no tags`)

const key = (name: string) => name.trim().toLocaleLowerCase()

// The document, its table, and the actions and procedures that carry it keep their folder names, so saved documents, actions
// queued offline and older apps still open still reach it.

/**
 * A player's tags: the names each list carries. A tag is only a name in use, so it lasts while a list carries it, and every
 * list spells it the same way. A variant carries its base's tags, so only bases are tagged, and a list with no tags has no
 * entry. `folders` names the folders saved before tags, so a folder change an older app queued still finds its tag.
 */
export const rosterTagsSchema = z
  .strictObject({
    tagged: z
      .record(id, z.array(tagName).min(1).max(ROSTER_TAGS_PER_LIST_MAX))
      .refine((tagged) => Object.keys(tagged).length <= TAGGED_ROSTERS_MAX, 'too many tagged rosters'),
    folders: z
      .record(id, tagName)
      .refine((folders) => Object.keys(folders).length <= FOLDER_NAMES_MAX, 'too many folders')
      .optional(),
  })
  .refine(({ tagged }) => {
    const spellings = new Map<string, string>()
    for (const names of Object.values(tagged)) {
      if (new Set(names.map(key)).size !== names.length) return false
      for (const name of names) {
        if ((spellings.get(key(name)) ?? name) !== name) return false
        spellings.set(key(name), name)
      }
    }
    return spellings.size <= ROSTER_TAGS_MAX
  }, 'a list carries a tag twice, a tag is spelled two ways, or there are too many tags')

export type RosterTags = z.infer<typeof rosterTagsSchema>

export const NO_ROSTER_TAGS: RosterTags = { tagged: {} }

/** Every tag in use, as its lists spell it. */
export const rosterTagNames = (tags: RosterTags) => [
  ...new Map(
    Object.values(tags.tagged)
      .flat()
      .map((name) => [key(name), name]),
  ).values(),
]

const rosterIdsSchema = z.array(id).min(1).max(100)
const tagNames = z.array(tagName).max(ROSTER_TAGS_PER_LIST_MAX)

/**
 * One change a player makes to their tags, saved on its own so it applies to whatever the server holds by then. Names
 * match whatever their case, and a name already in use keeps the spelling it has. Renaming a tag to another's name merges
 * the two, and renaming and deleting reach every list that carries the tag.
 */
export const rosterTagChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), rosterIds: rosterIdsSchema, names: tagNames.min(1) }),
  z.strictObject({ kind: z.literal('remove'), rosterIds: rosterIdsSchema, names: z.array(nameText).min(1).max(ROSTER_TAGS_PER_LIST_MAX) }),
  z.strictObject({ kind: z.literal('set'), rosterIds: rosterIdsSchema, names: tagNames }),
  z.strictObject({ kind: z.literal('rename'), from: nameText, to: tagName }),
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

/**
 * Turns saved folders into tags. Each list carries its folder's name and the name of every folder above it, so a parent's
 * tag shows the lists its folder showed with everything inside it. Folders that share a name are one tag, spelled as the
 * first of them is, and a folder holding no list leaves no tag.
 */
function tagsFromFolders({ folders, filed }: z.infer<typeof folderDocumentSchema>): RosterTags {
  const folderById = new Map(folders.map((folder) => [folder.id, folder]))
  const spelling = new Map<string, string>()
  for (const folder of folders) if (!spelling.has(key(folder.name))) spelling.set(key(folder.name), folderTagName(folder.name))
  const nameOf = (folderId: string) => spelling.get(key(folderById.get(folderId)!.name))!
  const withAncestors = (folderId: string) => {
    const path: string[] = []
    for (let at = folderById.get(folderId); at && !path.includes(at.id); at = at.parentId ? folderById.get(at.parentId) : undefined)
      path.push(at.id)
    return [...new Set(path.map(nameOf))]
  }
  return {
    tagged: Object.fromEntries(
      Object.entries(filed).flatMap(([rosterId, folderId]) => {
        const names = withAncestors(folderId)
        return names.length ? [[rosterId, names]] : []
      }),
    ),
    folders: Object.fromEntries(folders.map((folder) => [folder.id, nameOf(folder.id)])),
  }
}

/** Reads a saved document in either shape: tags, or the folders saved before them. */
export function readRosterTags(saved: unknown): RosterTags {
  const tags = rosterTagsSchema.safeParse(saved)
  return tags.success ? tags.data : tagsFromFolders(folderDocumentSchema.parse(saved))
}

/** `name` as the player's lists already spell it, or as given when none carries it. */
const spelled = (current: RosterTags, name: string) =>
  Object.values(current.tagged)
    .flat()
    .find((used) => sameTagName(used, name)) ?? name.trim()

function withNames(current: RosterTags, rosterIds: readonly string[], names: (existing: readonly string[]) => string[]): RosterTags {
  const tagged = { ...current.tagged }
  for (const rosterId of rosterIds) {
    const next = names(tagged[rosterId] ?? [])
    if (next.length) tagged[rosterId] = next
    else delete tagged[rosterId]
  }
  return { ...current, tagged }
}

/** Keeps the first of names that match whatever their case. */
const distinct = (names: readonly string[]) => names.filter((name, at) => names.findIndex((other) => sameTagName(other, name)) === at)

function applyOne(current: RosterTags, change: RosterTagChange): RosterTags {
  switch (change.kind) {
    case 'add': {
      const names = change.names.map((name) => spelled(current, name))
      return withNames(current, change.rosterIds, (existing) => distinct([...existing, ...names]))
    }
    case 'remove':
      return withNames(current, change.rosterIds, (existing) =>
        existing.filter((name) => !change.names.some((gone) => sameTagName(gone, name))),
      )
    case 'set': {
      const names = distinct(change.names.map((name) => spelled(current, name)))
      return withNames(current, change.rosterIds, () => names)
    }
    case 'rename': {
      // Renamed to another tag's name, it merges into that tag; renamed to its own name in another case, it is respelled.
      const to = rosterTagNames(current).find((name) => !sameTagName(name, change.from) && sameTagName(name, change.to)) ?? change.to.trim()
      const renamed = (name: string) => (sameTagName(name, change.from) ? to : name)
      const next = withNames(current, Object.keys(current.tagged), (existing) => distinct(existing.map(renamed)))
      return current.folders
        ? { ...next, folders: Object.fromEntries(Object.entries(current.folders).map(([folderId, name]) => [folderId, renamed(name)])) }
        : next
    }
    case 'delete': {
      const next = withNames(current, Object.keys(current.tagged), (existing) => existing.filter((name) => !sameTagName(name, change.name)))
      return current.folders
        ? { ...next, folders: Object.fromEntries(Object.entries(current.folders).filter(([, name]) => !sameTagName(name, change.name))) }
        : next
    }
  }
}

/** What a folder change means for tags, found by the folder names the document keeps. Moving a folder changes nothing. */
function applyFolderChange(current: RosterTags, change: FolderChange): RosterTags {
  const folders = current.folders ?? {}
  const named = (folderId: string, name: string) => ({ ...current, folders: { ...folders, [folderId]: name } })
  switch (change.kind) {
    case 'add': {
      const name = spelled(current, folderTagName(change.name))
      const added = named(change.id, name)
      return change.rosterIds ? applyOne(added, { kind: 'add', rosterIds: change.rosterIds, names: [name] }) : added
    }
    case 'rename':
      return folders[change.id] ? applyOne(current, { kind: 'rename', from: folders[change.id]!, to: folderTagName(change.name) }) : current
    case 'move':
      return current
    case 'remove':
      return folders[change.id] ? applyOne(current, { kind: 'delete', name: folders[change.id]! }) : current
    case 'file': {
      // Filing moved lists into one folder, so they keep only its tag; a folder another device deleted takes nothing.
      if (change.folderId && !folders[change.folderId]) return current
      const names = change.folderId ? [folders[change.folderId]!] : []
      return applyOne(current, { kind: 'set', rosterIds: change.rosterIds, names })
    }
  }
}

const isFolderChange = (change: RosterTagOrFolderChange): change is FolderChange =>
  change.kind === 'move' || change.kind === 'file' || 'id' in change

/**
 * Applies one change, or what an older app's folder change stands for. A change that would break the document, such as
 * a list passing the number of tags it may carry, changes nothing. With `groups`, the variant groups the player still
 * has, tags on deleted lists are dropped as it goes.
 */
export function applyRosterTagChange(current: RosterTags, change: RosterTagOrFolderChange, groups?: ReadonlySet<string>): RosterTags {
  const changed = isFolderChange(change) ? applyFolderChange(current, change) : applyOne(current, change)
  const next = groups
    ? { ...changed, tagged: Object.fromEntries(Object.entries(changed.tagged).filter(([group]) => groups.has(group))) }
    : changed
  return rosterTagsSchema.safeParse(next).success ? next : current
}
