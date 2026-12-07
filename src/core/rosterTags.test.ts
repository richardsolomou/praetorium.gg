import { expect, it } from 'vitest'
import { changedRosterTags, readRosterTags, rosterTagChangeSchema, tagsFromFolders, tagsOn, type RosterTags } from './rosterTags'

const tags: RosterTags = { tagged: { necrons: ['Events'], orks: ['Events', 'Casual'] } }

/** Applies a change as the server receives one, checked against the schema the client sends. */
const apply = (current: RosterTags, change: unknown) => changedRosterTags(current, rosterTagChangeSchema.parse(change))

it('takes tags from saved folders, each list carrying its folder and every folder above it', () => {
  const folders = {
    folders: [
      { id: 'events', name: 'Events', parentId: null },
      { id: 'gt', name: 'GT', parentId: 'events' },
      { id: 'rtt', name: 'RTT', parentId: 'gt' },
      { id: 'other-gt', name: 'gt', parentId: null },
      { id: 'empty', name: 'Someday', parentId: null },
    ],
    filed: { necrons: 'rtt', orks: 'other-gt' },
  }
  expect(tagsFromFolders(folders)).toEqual({ tagged: { necrons: ['RTT', 'GT', 'Events'], orks: ['GT'] } })
})

it('takes a folder named like the lists with no tag, beside one named for it, as one tag', () => {
  const folders = {
    folders: [
      { id: 'reserved', name: 'Untagged', parentId: null },
      { id: 'named', name: 'untagged folder', parentId: null },
    ],
    filed: { necrons: 'reserved', orks: 'named' },
  }
  expect(tagsFromFolders(folders).tagged).toEqual({ necrons: ['Untagged folder'], orks: ['Untagged folder'] })
})

it('reads saved tags as they are', () => {
  expect(readRosterTags(tags)).toEqual(tags)
})

it('reads only a list’s own tags, so an id such as constructor reads none', () => {
  expect(tagsOn(tags, 'constructor')).toEqual([])
  expect(apply(tags, { kind: 'add', rosterIds: ['constructor'], names: ['GT'] })?.tagged.constructor).toEqual(['GT'])
})

it('keeps the spelling a tag has, whatever case a new use types', () => {
  expect(apply(tags, { kind: 'add', rosterIds: ['necrons'], names: ['casual', 'EVENTS'] })?.tagged.necrons).toEqual(['Events', 'Casual'])
})

it('merges a tag into another only when the rename asks to, so a list carrying both keeps one', () => {
  expect(apply(tags, { kind: 'rename', from: 'Casual', to: 'events' })).toBeNull()
  expect(apply(tags, { kind: 'rename', from: 'Casual', to: 'events', merge: true })?.tagged).toEqual({
    necrons: ['Events'],
    orks: ['Events'],
  })
})

it('refuses a tag on a list that already carries as many as it may', () => {
  const full: RosterTags = { tagged: { necrons: Array.from({ length: 20 }, (_, at) => `Tag ${at}`) } }
  expect(apply(full, { kind: 'add', rosterIds: ['necrons'], names: ['One more'] })).toBeNull()
})

it('keeps the name of the lists with no tag for them alone', () => {
  expect(() => rosterTagChangeSchema.parse({ kind: 'add', rosterIds: ['necrons'], names: ['untagged'] })).toThrow()
  expect(() => rosterTagChangeSchema.parse({ kind: 'rename', from: 'Casual', to: 'UNTAGGED' })).toThrow()
})
