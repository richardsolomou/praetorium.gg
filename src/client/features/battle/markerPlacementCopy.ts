import type { MarkerPlacementKind } from '../../../core/missionSelections'

/** How each marker action reads at the table: which actions to record and what the card counts. */
export const MARKER_PLACEMENT_COPY: Record<
  MarkerPlacementKind,
  { label: string; intro: string; ruledOut: string; counted: string; terrain?: true }
> = {
  decoy: {
    label: 'Record decoys',
    intro: 'Choose the objectives you decoyed and controlled at the end of your turn. Your home objective does not count.',
    ruledOut: 'Already decoyed',
    counted: 'decoyed objective',
  },
  triangulate: {
    label: 'Record triangulations',
    intro: 'Choose the objectives you triangulated and controlled at the end of your turn. Your home objective does not count.',
    ruledOut: 'Your marker still stands at',
    counted: 'triangulated objective',
  },
  'extract-intel': {
    label: 'Record intelligence',
    intro:
      'Choose the objectives where you placed an intelligence marker this turn and held control at the end of the turn. Your home objective does not count.',
    ruledOut: 'Your marker still stands at',
    counted: 'operation marker',
  },
  'maintain-control': {
    label: 'Record markers',
    intro: 'Choose the central objectives where you placed a marker this turn and held control at the end of the turn.',
    ruledOut: '',
    counted: 'operation marker',
  },
  'booby-trap': {
    label: 'Record traps',
    intro:
      'Name the terrain areas you trapped outside your deployment zone. Each trapping unit must have been within its terrain area or within range of an objective.',
    ruledOut: 'Already trapped',
    counted: 'trapped terrain area',
    terrain: true,
  },
}
