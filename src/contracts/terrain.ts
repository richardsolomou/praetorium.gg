export type Point = { x: number; y: number }

export const KOTC_MATCHUP_ID = 'king-of-the-colosseum'
export const COMBAT_PATROL_MATCHUP_ID = 'combat-patrol'
/** The Combat Patrol mission pack, by the ID a battle's settings name it by: a battle on it plays the pack's own battlefields. */
export const COMBAT_PATROL_PACK_ID = 'combat-patrol'
/** A King of the Colosseum game is played in the Colosseum, or on a Combat Patrol battlefield of the same size of army. */
export const KOTC_BATTLEFIELD_MATCHUP_IDS = [KOTC_MATCHUP_ID, COMBAT_PATROL_MATCHUP_ID]

export type TerrainPiece = {
  id: string
  name: string
  type: string
  templateId: string
  position: Point
  rotation: number
  mirror: string | null
  parentAreaId: string | null
}

/** A distance from a board edge to where something stands. */
export type TerrainMeasurement = {
  from: Point
  to: Point
  approximate?: boolean
  /** Copied from the publisher's card, rather than worked out from the piece's position. */
  printed?: boolean
}

export type TerrainGeometry = {
  /** The board in inches, landscape: `width` is the long edge on a rectangular board. */
  board: { width: number; height: number }
  /** Distances the card prints to no one footprint, such as deployment depths. */
  measurements?: TerrainMeasurement[]
  areas: {
    id: string
    name: string
    points: Point[]
    markers: { label: string; position: Point }[]
    /** The layout may classify an objective as central independently of whether it shares a marker. */
    objective: { position: Point; group: string | null; central?: boolean } | null
    /** Footprints sharing a group form one terrain area; null when the footprint is a terrain area on its own. */
    group: string | null
    measurements: TerrainMeasurement[]
    parts: {
      id: string
      name: string
      material: string
      roof: Point[] | null
      walls: { id: string; points: Point[]; thickness: number }[]
    }[]
  }[]
}

export type Deployment = {
  id: string
  name: string
  description: string | null
  zones: { player: string; name: string; colour: string; points: Point[] }[]
  /** The rest of the board is the defender's territory. */
  attackerTerritory: Point[] | null
  objectives: Point[]
}

export type ObjectivePlayer = 'attacker' | 'defender'
export type MissionObjective = { id: string; position: Point } & (
  | { type: 'home' | 'expansion'; player: ObjectivePlayer }
  | { type: 'central' }
)

export type TerrainLayout = {
  id: string
  name: string
  description: string | null
  matchupId: string
  variant: number | null
  deploymentId: string | null
  pieces: TerrainPiece[]
  geometry: TerrainGeometry | null
  /** Confirmed scoring markers for this layout. Null means its setup could not be verified. */
  objectives?: MissionObjective[] | null
  objectiveSource?: { title: string; page?: string; url?: string }
  publisherObjectiveUrl?: string
  publisherTerrainUrl?: string
  publisherUrl?: string
}

export type TerrainTemplate = {
  id: string
  name: string
  kind: string
  points: Point[]
  features: { id: string; templateId: string; position: Point; rotation: number; mirror: string | null }[]
}
