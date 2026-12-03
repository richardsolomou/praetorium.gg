import type { AttachmentData, ConditionalAttachment, VsDataDefinitions } from '../core/vsDataConstruction'

// Not read yet: the shapes the view will give, and stubs.
export type VsJoining = { units: string[]; keywords?: string[]; ledBy?: string[]; exclusive?: string[]; anyHost?: true }
export type VsHostCondition = ConditionalAttachment & { units: string[] }
export type VsUnitAttachment = {
  unit: string
  role?: 'leads' | 'supports'
  bothRoles?: true
  hosts: string[]
  conditional: VsHostCondition[]
  joins?: VsJoining[]
  besideAnother: { units: string[]; besideUnits: string[]; besideKeywords?: string[] }[]
  capacity?: AttachmentData['capacity']
  complete: boolean
  refused: string[]
  unraised: boolean
}

export function vsAttachmentView(definitions: VsDataDefinitions): (unit: string) => VsUnitAttachment | undefined {
  void definitions
  return () => undefined
}

export function vsDecidesUnitHost(definitions: VsDataDefinitions, joiner: string, host: string): boolean | undefined {
  void [definitions, joiner, host]
  return undefined
}
