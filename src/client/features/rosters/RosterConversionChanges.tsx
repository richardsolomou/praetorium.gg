import type { RosterConversionRecord } from '../../../core/rosterConversions'

type Conversion = RosterConversionRecord & { convertedAt: number }
type Part = { text: string; pick?: number }

export const conversionShown = (_conversion: Pick<Conversion, 'convertedAt'>, _savedAt: number | undefined) => true

export const conversionLine = (
  _conversion: Conversion,
  _rulesVersion: string,
  _unitName: (pick: number) => string | undefined,
): Part[] => []
