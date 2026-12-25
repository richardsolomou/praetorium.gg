import type { battlesFrom } from '../../queries'

export type Battle = ReturnType<typeof battlesFrom>[number]
