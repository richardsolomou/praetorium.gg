import { z } from 'zod'

export const catalogueReferencePolicySchema = z.object({
  datacardExcludedCatalogueIds: z.array(z.string().min(1).max(256)).max(1000),
})
