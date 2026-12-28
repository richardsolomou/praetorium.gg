/** A saved response or queued draft whose event names no group has no page to show it, so it is dropped and read again. */
export function lacksGroup(data: unknown) {
  return typeof data === 'object' && data !== null && !Array.isArray(data) && !('group' in data && data.group)
}
