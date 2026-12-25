/** Refuses a root, a backslash, and any empty, `.` or `..` segment. */
export function isSafeRelativePath(value: string) {
  return !value.includes('\\') && value.split('/').every((part) => part && part !== '.' && part !== '..')
}
