export const routeSlug = (name: string) =>
  name
    .split(' - ')
    .at(-1)!
    .toLowerCase()
    .replaceAll(/['’]/g, '')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
