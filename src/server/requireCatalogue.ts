import { app } from './app'

export async function requireCatalogue(catalogueId: string, catalogueFor = app().catalogueFor) {
  const loaded = await catalogueFor(catalogueId)
  if (!loaded) throw new Response('army data is not available', { status: 409 })
  return loaded
}
