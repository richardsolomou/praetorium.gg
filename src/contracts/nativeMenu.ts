import { z } from 'zod'

/** Room for an icon of a few kilobytes on every row of a long menu. */
export const MAX_NATIVE_MENU_BYTES = 1_000_000

const text = z.string().max(300)
const itemSchema = z.object({
  id: z.number().int().nonnegative(),
  label: text,
  detail: text.optional(),
  /** A PNG in base64, three pixels to the point, of which only the shape is used. */
  icon: z.string().max(40_000).optional(),
  checked: z.boolean().optional(),
  disabled: z.boolean().optional(),
  destructive: z.boolean().optional(),
})
const submenuSchema = itemSchema.pick({ label: true, detail: true, icon: true }).extend({
  get sections(): z.ZodArray<typeof sectionSchema> {
    return z.array(sectionSchema).max(50)
  },
})
const sectionSchema = z.object({ title: text.optional(), rows: z.array(z.union([itemSchema, submenuSchema])).max(200) })

const nativeMenuSchema = z.object({
  title: text.optional(),
  /** What the menu opens from, in points from the web view's corner. */
  anchor: z.object({ x: z.number(), y: z.number(), width: z.number().nonnegative(), height: z.number().nonnegative() }),
  sections: z.array(sectionSchema).max(50),
})

export type NativeMenu = z.infer<typeof nativeMenuSchema>
export type NativeMenuItem = z.infer<typeof itemSchema>
export type NativeSubmenu = z.infer<typeof submenuSchema>
export type NativeMenuSection = z.infer<typeof sectionSchema>

/** `unavailable` when the system opened nothing, so the page shows its own. */
export type NativeMenuAnswer = { status: 'chosen'; row: number } | { status: 'dismissed' | 'unavailable' }

export function parseNativeMenu(value: unknown): NativeMenu | null {
  const parsed = nativeMenuSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
