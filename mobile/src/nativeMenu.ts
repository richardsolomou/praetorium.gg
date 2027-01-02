import { requireOptionalNativeModule, type NativeModule } from 'expo'
import type { NativeMenu, NativeMenuAnswer } from '../../src/contracts/nativeMenu'

declare class SystemMenu extends NativeModule {
  readonly available: boolean
  open(menu: string): Promise<number | null>
}

const systemMenu = requireOptionalNativeModule<SystemMenu>('PraetoriumMenu')

export const nativeMenuAvailable = systemMenu?.available === true

export async function openNativeMenu(menu: NativeMenu): Promise<NativeMenuAnswer> {
  const chosen = (await systemMenu?.open(JSON.stringify(menu))) ?? null
  if (chosen === null) return { status: 'unavailable' }
  return chosen === -1 ? { status: 'dismissed' } : { status: 'chosen', row: chosen }
}
