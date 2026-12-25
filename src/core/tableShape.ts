/**
 * The count reads the table from outside it: which side the opener sits on in a 2v1 is a separate question, not a fourth
 * shape.
 */
export const TABLE_SHAPES = ['1v1', '2v1', '2v2'] as const
export type TableShape = (typeof TABLE_SHAPES)[number]

export const TABLE_SHAPE_LABELS: Record<TableShape, { name: string; count: string }> = {
  '1v1': { name: 'Duel', count: '1 vs 1' },
  '2v1': { name: 'Solo vs pair', count: '2 vs 1' },
  '2v2': { name: 'Doubles', count: '2 vs 2' },
}
