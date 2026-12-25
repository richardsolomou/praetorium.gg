/** Without its rules version's prefix, as `mfm-1-7~<book>` carries. */
export const bareBookId = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)
