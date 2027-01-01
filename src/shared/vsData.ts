import { z } from 'zod'
import type { RuleSummary } from '../contracts/rules'
import { idsIn } from './vsDataPoints'

/** The credit a record served from VS Data alone carries. */
export const VS_DATA_ATTRIBUTION = 'Rules data from VS Data'

const refSchema = z.object({ kind: z.string().min(1), id: z.string().min(1) })
export const vsDataSharedBySchema = z.strictObject({ kind: z.enum(['army', 'datasheet-group']) })
export type VsDataSharedBy = z.infer<typeof vsDataSharedBySchema>
export type VsDataRef = z.infer<typeof refSchema>

const rulesVersionSchema = z.object({ edition: z.string().min(1), update: z.string().min(1) })
export type VsDataRulesVersion = z.infer<typeof rulesVersionSchema>

export const vsDataAttributionSchema = z.object({ credit: z.string(), url: z.string(), licence: z.string() })
export const vsDataSourceSchema = z.object({ title: z.string(), url: z.string().optional(), page: z.string().optional() })
export const vsDataCitationSchema = z.object({
  type: z.string(),
  title: z.string(),
  url: z.string().optional(),
  page: z.string().optional(),
  appVersion: z.string().optional(),
  dataBuild: z.number().optional(),
  releaseDate: z.string().optional(),
})
export type VsDataAttribution = z.infer<typeof vsDataAttributionSchema>

const spanSchema = z.object({
  start: z.number().int(),
  end: z.number().int(),
  bold: z.literal(true).optional(),
  target: refSchema.optional(),
})

const phaseSchema = z.enum(['command', 'movement', 'shooting', 'charge', 'fight'])
const turnSchema = z.enum(['own', 'opponent', 'any'])
/** A Stratagem can also be used as a turn ends, which no mission scores at as a phase. */
const stratagemPhaseSchema = z.enum([...phaseSchema.options, 'end-of-turn'])

/**
 * The windows pair a phase with its own turn where the phases' turns differ, and the Detachment's
 * name is null for a core Stratagem.
 */
export const vsDataDetachmentSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  /**
   * Set where the rules version's build has no such Detachment, though another source prints it.
   */
  absent: z.literal(true).optional(),
  stratagems: z.array(z.string()),
  stratagemsUnlisted: z.array(z.string()),
  enhancements: z.array(z.string()),
  enhancementsUnlisted: z.array(z.string()),
})
export type VsDataDetachment = z.infer<typeof vsDataDetachmentSchema>

export const vsDataStratagemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  detachment: z.string().min(1).nullable(),
  cp: z.number().int().min(0),
  phases: z.array(stratagemPhaseSchema).min(1),
  turn: turnSchema,
  windows: z.array(z.object({ phase: stratagemPhaseSchema, turn: turnSchema })).optional(),
  excludedRounds: z.array(z.int().min(1).max(5)).max(5).optional().catch(undefined),
  type: z.enum(['battle-tactic', 'strategic-ploy', 'epic-deed', 'wargear']).nullable(),
  limit: z.enum(['phase', 'turn', 'battle-round', 'battle']).nullable(),
})
export type VsDataStratagem = z.infer<typeof vsDataStratagemSchema>

const unresolvedSchema = z.object({ unresolved: z.string() })
const orUnresolved = <T extends z.ZodType>(schema: T) => z.union([schema, unresolvedSchema])
const roundsSchema = z.object({ from: z.number().int().optional(), to: z.number().int().optional() })
const windowSchema = z.union([
  z.object({
    at: z.literal('phase-end'),
    phase: phaseSchema,
    turn: turnSchema,
    rounds: roundsSchema.optional(),
    orBattleEnd: z.literal(true).optional(),
  }),
  z.object({ at: z.literal('turn-end'), turn: turnSchema, rounds: roundsSchema.optional(), orBattleEnd: z.literal(true).optional() }),
  z.object({ at: z.literal('battle-end') }),
  // As Combat Patrol's Cult Ritual is, when a Ritual manifests.
  z.object({ at: z.literal('when-met'), rounds: roundsSchema.optional() }),
])
const WINDOW_MOMENTS = new Set<unknown>(windowSchema.options.map((option) => option.shape.at.value))
/**
 * An unknown moment reads as not typed yet, so the pack still loads and only that payout goes
 * unasked, while a known one stated wrong is refused.
 */
const unknownWindowSchema = z
  .looseObject({ at: z.string().refine((at) => !WINDOW_MOMENTS.has(at)) })
  .transform(({ at }) => ({ unresolved: `scored at a moment this reader does not know: ${at}` }))
const modeSchema = z.enum(['fixed', 'tactical'])
const awardSchema = z.object({
  id: z.string(),
  vp: z.number().int(),
  count: z.enum(['once', 'each']),
  max: z.number().int().optional(),
  modes: z.array(modeSchema).optional(),
  exclusive: z.string().optional(),
  criterion: orUnresolved(z.object({ summary: z.string() })),
  windows: z.array(z.union([windowSchema, unresolvedSchema, unknownWindowSchema])),
})
const capSchema = orUnresolved(z.object({ perRound: z.number().int().optional(), perBattle: z.number().int().optional() }))
const memberSchema = z.object({ id: z.string(), name: z.string(), aliases: z.array(z.string()).default([]) })
const objectivePlayers = z.array(z.enum(['attacker', 'defender']))
const ownedObjectiveSchema = z.strictObject({ type: z.enum(['home', 'expansion']), player: objectivePlayers.element })
export const vsDataObjectiveSetupSchema = z.object({
  home: objectivePlayers,
  expansion: objectivePlayers,
  central: z.number().int().nonnegative(),
  markers: z.record(z.string().min(1), z.union([ownedObjectiveSchema, z.strictObject({ type: z.literal('central') })])).optional(),
  source: vsDataSourceSchema,
})

const actionSchema = memberSchema.extend({
  card: z.string(),
  starts: z.object({
    phase: phaseSchema,
    turn: turnSchema,
    at: z.literal('start').optional(),
    fromRound: z.number().int().min(2).optional(),
  }),
})
export const vsDataMissionPackSchema = z.object({
  formatVersion: z.literal(1),
  id: z.string(),
  name: z.string(),
  caps: z.object({ primary: capSchema, secondary: capSchema, fixedSecondaryPerCard: capSchema }),
  dispositions: z.array(memberSchema),
  deployments: z.array(memberSchema),
  hasObjectiveSetups: z.literal(true).optional(),
  layouts: z.array(
    memberSchema.extend({
      deployments: z.array(z.string()),
      variant: z.int().positive().optional(),
      objectiveSetup: vsDataObjectiveSetupSchema.optional().catch(undefined),
    }),
  ),
  // Compaction refuses a pack whose numbers differ from the ones every battle plays
  // (`BATTLE_ROUNDS`, `PAINTED_ARMY_POINTS`).
  battleRounds: z.object({ count: z.number().int().min(1) }).optional(),
  battleReady: z.object({ vp: z.number().int().min(0) }).optional(),
  primaries: z.array(
    memberSchema.extend({
      // For a pack that picks primaries by Detachment, as Combat Patrol, rather than by a pairing
      // of force dispositions.
      detachment: z.string().min(1).optional(),
      pairings: z
        .array(z.object({ friendly: z.string(), opposition: z.string(), deployments: z.array(z.string()), layouts: z.array(z.string()) }))
        .default([]),
      awards: z.array(awardSchema),
    }),
  ),
  secondaries: z.array(
    memberSchema.extend({
      modes: z.array(modeSchema),
      awards: z.array(awardSchema),
      whenDrawn: orUnresolved(
        z.object({
          action: z.enum(['redraw', 'discard']),
          required: z.boolean(),
          untilRound: z.number().int().optional(),
          ifActive: z.string().optional(),
          ifNoEnemy: z
            .object({ entity: z.enum(['model', 'unit']), characteristic: z.enum(['wounds', 'starting-strength']), min: z.number().int() })
            .optional(),
        }),
      ).optional(),
    }),
  ),
  twists: z.array(
    memberSchema.extend({
      changesPrimary: z.boolean(),
      // A replacement this reader does not know is left out, so the twist stays one the table plays
      // by its summary.
      replacesPrimary: z
        .discriminatedUnion('with', [
          z.object({ players: z.literal('both'), with: z.literal('opponents') }),
          z.object({
            players: z.literal('both'),
            with: z.literal('shared'),
            candidates: z.array(z.string()).min(1),
            choice: z.object({
              agreement: z.boolean(),
              roll: z.object({
                die: z.string(),
                results: z.array(z.object({ roll: z.number().int(), primary: z.string() })),
                reroll: z.array(z.number().int()),
              }),
            }),
          }),
        ])
        .optional()
        .catch(undefined),
    }),
  ),
  // An action this cannot read is left out rather than failing the pack.
  actions: z
    .array(z.unknown())
    .default([])
    .transform((actions) => actions.flatMap((action) => actionSchema.safeParse(action).data ?? [])),
})

const terrainPointSchema = z.object({ x: z.number(), y: z.number() })
const terrainSourceSchema = z.object({ source: z.object({ url: z.string().optional(), pageUrl: z.string().optional() }).optional() })
/** In the landscape board frame. */
export const vsDataTerrainSchema = z.discriminatedUnion('kind', [
  z.object({
    formatVersion: z.literal(1),
    kind: z.literal('terrain-layout'),
    id: z.string(),
    name: z.string(),
    provenance: terrainSourceSchema,
    board: z.object({ width: z.number(), height: z.number() }),
    deployments: z.array(z.string()).optional(),
    areas: z.array(
      z.object({
        id: z.string(),
        name: z.string().optional(),
        // A summary compacted before footprints kept their size still reads; its pieces then get no
        // worked-out distances.
        footprint: z.object({ at: terrainPointSchema, width: z.number().optional(), height: z.number().optional(), rotation: z.number() }),
        outline: z.array(terrainPointSchema),
        group: z.string().nullable(),
        objective: z.object({ id: z.string(), at: terrainPointSchema }).nullable(),
        parts: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            density: z.string(),
            at: terrainPointSchema,
            rotation: z.number(),
            mirror: z.boolean(),
            roof: z.array(terrainPointSchema).nullable(),
            walls: z.array(z.object({ id: z.string(), points: z.array(terrainPointSchema), thickness: z.number() })),
          }),
        ),
        measurements: z.array(z.object({ from: terrainPointSchema, to: terrainPointSchema, approximate: z.boolean() })).optional(),
      }),
    ),
  }),
  z.object({
    formatVersion: z.literal(1),
    kind: z.literal('deployment-map'),
    id: z.string(),
    name: z.string(),
    provenance: terrainSourceSchema,
    board: z.object({ width: z.number(), height: z.number() }),
    zones: z.array(z.object({ role: z.enum(['attacker', 'defender']), points: z.array(terrainPointSchema) })),
    territories: z.array(z.object({ role: z.enum(['attacker', 'defender']), points: z.array(terrainPointSchema) })),
    objectives: z.array(z.object({ id: z.string(), at: terrainPointSchema })),
  }),
])
export type VsDataTerrain = z.infer<typeof vsDataTerrainSchema>
export type VsDataMissionPack = z.infer<typeof vsDataMissionPackSchema>
export type VsDataAward = z.infer<typeof awardSchema>
export type VsDataWindow = z.infer<typeof windowSchema>

export const isUnresolved = (value: unknown): value is { unresolved: string } =>
  Boolean(value && typeof value === 'object' && 'unresolved' in value)
const countedSchema = z.array(z.tuple([z.string(), z.number().int()]))

// A named flying base comes first: a union takes its first match and drops unknown keys, so one
// with VS Data's own `diameter` would otherwise read as a plain round base.
const plainBaseSchema = z.union([
  z.enum(['hull', 'unique']),
  z.object({ flyingBase: z.enum(['large', 'small']), diameter: z.number().optional() }),
  z.object({ diameter: z.number(), approximate: z.literal(true).optional(), flying: z.literal(true).optional() }),
  z.object({ length: z.number(), width: z.number(), approximate: z.literal(true).optional(), flying: z.literal(true).optional() }),
])
export const singleBaseSchema = z.union([plainBaseSchema, z.object({ alternatives: z.array(plainBaseSchema).min(1) })])
/**
 * One size, sizes left to the player, a size for each of a profile's models, or one the model takes
 * with some wargear in place of its own.
 */
const equippedBaseSchema = z.union([
  singleBaseSchema,
  z.object({ size: singleBaseSchema, withWargear: z.array(z.object({ wargear: z.array(z.string()), size: singleBaseSchema })).min(1) }),
])
export const vsDataBaseSizeSchema = z.union([
  equippedBaseSchema,
  z.object({ byModel: z.array(z.object({ models: z.array(z.string()), size: equippedBaseSchema })).min(1) }),
])
export type VsDataBaseSize = z.infer<typeof vsDataBaseSizeSchema>
export type VsDataSingleBase = z.infer<typeof singleBaseSchema>

const vsDataTransportCapsSchema = z.array(z.object({ limit: z.number().int(), selectors: z.array(z.string()) }))
/**
 * `upTo` caps some of the pool's models, as a Sokar-pattern Stormbird's one Rhino, and `byWounds`
 * seats models that each take their Wounds in places, as a Mastodon's two Dreadnoughts.
 */
const vsDataTransportPoolSchema = z.object({
  count: z.string(),
  limit: z.number().int(),
  selectors: z.array(z.string()),
  maxWounds: z.number().int().optional(),
  upTo: vsDataTransportCapsSchema.optional(),
  byWounds: vsDataTransportCapsSchema.optional(),
})
export const vsDataUnitSchema = z.object({
  sizes: z.array(z.number().int()),
  /** The `shared.*` abilities VS Data publishes once for several units, this one among them. */
  shared: z.array(z.string()).optional(),
  /** Set where the unit does not start at its smallest size. */
  defaultModels: countedSchema.optional(),
  models: z.array(
    z.object({
      name: z.string(),
      min: z.number().int(),
      max: z.number().int(),
      wargear: countedSchema,
    }),
  ),
  options: z.array(
    z.object({
      carrier: z.string().optional(),
      perModels: z.number().int().optional(),
      choose: z.object({ min: z.number().int(), max: z.number().int() }),
      choices: z.array(z.string()),
      replaces: countedSchema.optional(),
      /** A fuller option's every-model choices, with what that option replaces. */
      via: z.array(z.object({ choices: z.array(z.string()), replaces: countedSchema })).optional(),
      /** `shared` where a limit counts the same choices in the unit's other options too. */
      caps: z
        .array(
          z.object({
            choices: z.array(z.string()),
            max: z.number().int(),
            perModels: z.number().int().optional(),
            shared: z.literal(true).optional(),
          }),
        )
        .optional(),
      /** Set where the models' defaults differ, as how many take each choice before any change. */
      defaults: countedSchema.optional(),
      /**
       * Set where the carrier's name would say otherwise: one of several models, or each model of a
       * unit no model carries it for (`vsOptionStatements`).
       */
      taker: z.string().optional(),
      /**
       * A page words these in place of `caps`: absent from an older release, and where the words
       * can't say the limits faithfully.
       */
      limits: z.array(z.string()).optional(),
      /**
       * Places among the unit's `sharedLimits`, each of which `limits` still says in full for a
       * client built before `sharedLimits`.
       */
      shares: z.array(z.number().int()).optional(),
    }),
  ),
  /**
   * Limits several options count towards, said once for the unit, as a Canoness's one choice among
   * all her weapons.
   */
  sharedLimits: z.array(z.string()).optional(),
  /**
   * A model's own save is given only where it is not the unit's; `profile` names the `unit-profile`
   * record summarizing a condition.
   */
  invulnerableSaves: z
    .array(
      z.object({
        profile: z.string(),
        model: z.string().optional(),
        roll: z.number().int(),
        against: z.enum(['ranged', 'melee']).optional(),
        conditional: z.literal(true).optional(),
        condition: z.string().optional(),
      }),
    )
    .optional(),
  /**
   * `size` is null where no official source prints one, as for most Warhammer Legends datasheets.
   */
  bases: z.array(z.object({ models: z.array(z.string()).optional(), size: vsDataBaseSizeSchema.nullable() })).optional(),
  transport: z
    .object({
      capacityAbility: z.string().optional(),
      loads: z.array(z.array(vsDataTransportPoolSchema)).optional(),
      // Replaces the first load's first pool while the transport carries the wargear or fields the
      // model, as a Land Raider Proteus with an Explorator Augury Web.
      whenEquipped: z
        .array(z.object({ wargear: z.string().optional(), model: z.string().optional(), pool: vsDataTransportPoolSchema }))
        .optional(),
      // A model is refused where it matches `selectors` and has more Wounds than `moreWoundsThan`,
      // whichever are given, unless it matches `except`.
      excluded: z
        .array(
          z
            .object({
              selectors: z.array(z.string()).optional(),
              moreWoundsThan: z.number().int().min(1).optional(),
              except: z.array(z.string()).optional(),
            })
            .refine((entry) => entry.selectors?.length || entry.moreWoundsThan !== undefined, 'An exclusion names selectors or Wounds'),
        )
        .optional(),
      space: z
        .array(
          z.object({
            selectors: z.array(z.string()).optional(),
            moreWoundsThan: z.number().int().min(1).optional(),
            size: z.number().int(),
          }),
        )
        .optional(),
      // For models `space` can't tell apart from the rest of their unit; it wins over `space`.
      modelSpace: z.array(z.object({ models: z.array(z.string()), size: z.number().int() })).optional(),
      firingDeck: z.number().int().optional(),
    })
    .optional(),
})
export type VsDataUnit = z.infer<typeof vsDataUnitSchema>
/** Units are by BSData entry id, and summaries by VS Data id. */
export type VsDataInvulnerableSave = NonNullable<VsDataUnit['invulnerableSaves']>[number] & { summary?: RuleSummary }
export type VsDataUnits = {
  units: Record<string, Omit<VsDataUnit, 'invulnerableSaves'> & { id: string; invulnerableSaves?: VsDataInvulnerableSave[] }>
  abilities: Record<string, RuleSummary>
  /** By BSData profile id. */
  aliases: Record<string, string>
  /**
   * Only the factions whose name's slug is no faction's id, by that slug, as Adeptus Titanicus is
   * `titan-legions`.
   */
  factions?: Record<string, string>
}

/** Each name's spellings, its English one first. */
const spellingsSchema = z.array(z.array(z.string()))
export const vsDataNamesSchema = z.object({
  factions: spellingsSchema,
  /** Its English name alone where no language spells it otherwise. */
  detachments: z.record(z.string(), z.array(z.string())),
  enhancements: spellingsSchema,
  dispositions: spellingsSchema.default([]),
  units: z.record(z.string(), z.object({ name: z.array(z.string()), pieces: spellingsSchema })),
  /** A rule read by its record is shown by this name. */
  abilities: z.record(z.string(), z.string()).optional(),
})
export type VsDataNames = z.infer<typeof vsDataNamesSchema>

/**
 * A clarification numbered beneath a rule names that rule as `parent`, and a rule that prints a
 * core Stratagem names it.
 */
export const vsDataCoreRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  document: z.string().min(1),
  section: z.string().nullable(),
  number: z.string().nullable(),
  parent: z.string().nullable(),
  order: z.number().int(),
  anchor: z.string().min(1),
  stratagem: z.string().nullable(),
})
export type VsDataCoreRule = z.infer<typeof vsDataCoreRuleSchema>

/** In the parts the official app gives a Stratagem; its summary is them joined. */
export const stratagemPartsSchema = z.object({
  when: z.string().min(1),
  target: z.string().min(1),
  effect: z.string().min(1),
  restrictions: z.string().min(1).optional(),
})

/** `attributions` is the upstream work the records adapt, which must be credited. */
export const vsDataSummariesSchema = z.object({
  release: z.string(),
  rulesVersion: rulesVersionSchema,
  /**
   * The official app's data build the release was converted from, which its exports print as "Data
   * Version: v981".
   */
  dataBuild: z.number().int().optional(),
  entries: z.record(z.string(), z.array(z.string())),
  /**
   * Only where VS Data names exactly one successor; a retired record's `bsdata.*` alias makes its
   * BSData profile the successor ability, so the datasheet that still prints Grand Strategist shows
   * Tactical Leader.
   */
  redirects: z.record(z.string(), z.string()).optional(),
  /**
   * For a record retired into several successors, the one each unit references, by the retired
   * name, then the unit's id; a BSData profile aliased on it joins on that unit's datasheets only.
   */
  unitRedirects: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  attributions: z.array(vsDataAttributionSchema).default([]),
  stratagems: z.array(vsDataStratagemSchema).default([]),
  missionPacks: z.array(vsDataMissionPackSchema).default([]),
  /** Each under the ID of the card it extends. */
  missionActions: z.array(z.object({ id: z.string(), name: z.string() })).default([]),
  /**
   * The battlefields of formats no mission pack lists, as King of the Colosseum, and their
   * deployment maps.
   */
  terrain: z.array(vsDataTerrainSchema).default([]),
  /** By ID for the ones the release publishes, and by name for printed ones it does not. */
  detachments: z.array(vsDataDetachmentSchema).default([]),
  /** By BSData ids: what the rules version does not print though BSData gives it. */
  absentAbilities: z.array(z.tuple([z.string(), z.string()])).optional(),
  absentAbilityNames: z.array(z.tuple([z.string(), z.string()])).optional(),
  absentDetachmentRules: z.array(z.tuple([z.string(), z.string()])).optional(),
  /**
   * By BSData id: profiles only a record retired with no successor names, withheld wherever BSData
   * gives them.
   */
  retiredAbilities: z.array(z.string()).optional(),
  /** The unit's BSData aliases are in `entries` under `unit:<id>`. */
  units: z.record(z.string(), vsDataUnitSchema).default({}),
  /** By VS Data id, in printed order. */
  offers: z.record(z.string(), z.array(z.string())).optional(),
  sharedBy: z.record(z.string(), vsDataSharedBySchema).optional(),
  factions: z.record(z.string(), z.string()).default({}),
  /** Imports read lists by these. */
  // A snapshot compacted in an earlier shape reads as having no names rather than no release.
  names: vsDataNamesSchema.optional().catch(undefined),
  /** The keywords a datasheet prints, by `kind:id`. */
  keywords: z.record(z.string(), z.string()).default({}),
  /** In no particular order. */
  coreRules: z.array(vsDataCoreRuleSchema).default([]),
  records: z.array(
    refSchema.extend({
      summary: z.string().min(1),
      // Spans are VS Data's markup before its Markdown; a Markdown release has none.
      spans: z.array(spanSchema).default([]),
      questions: z.array(z.string()),
      parts: stratagemPartsSchema.optional(),
      source: vsDataSourceSchema.optional(),
      citations: z.array(vsDataCitationSchema).optional(),
      provisional: z.literal(true).optional(),
    }),
  ),
})
export type VsDataSummariesFile = z.infer<typeof vsDataSummariesSchema>

export const vsDataKey = ({ kind, id }: VsDataRef) => `${kind}:${id}`

/**
 * Only the cards of the version a release describes print the rules its summaries describe, so no
 * other version shows them.
 */
export function vsDataEdition(rulesVersion: VsDataRulesVersion, editions: readonly { id: string; name: string }[]) {
  return rulesVersion.edition === '11th' ? (editions.find((edition) => edition.name === rulesVersion.update)?.id ?? null) : null
}

export function vsDataIndex(entries: Readonly<Record<string, readonly string[]>>) {
  const byName = new Map<string, VsDataRef>()
  for (const [key, aliases] of Object.entries(entries)) {
    const at = key.indexOf(':')
    const ref = { kind: key.slice(0, at), id: key.slice(at + 1) }
    byName.set(key, ref)
    for (const alias of aliases) byName.set(alias, ref)
  }
  return {
    entry: (names: readonly string[]) => names.map((name) => byName.get(name)).find(Boolean),
    aliasesOf: (ref: VsDataRef) => entries[vsDataKey(ref)] ?? [],
  }
}

/**
 * By `<datasheet>/<id>` where one profile is a different record on each datasheet, else by its
 * `bsdata.*` alias; `bySheet` holds null for a pair frozen as having no record, which the alias
 * must not stand in for.
 */
export type BsdataRecords = { byId: Readonly<Record<string, string>>; bySheet: Readonly<Record<string, string | null>> }

/**
 * A profile whose ability is retired reads as its successor (`redirects`), or, where there are
 * several (`unitRedirects`), as each unit's own on that unit's datasheets.
 */
export function bsdataRecords(
  entries: Readonly<Record<string, readonly string[]>>,
  frozen: Readonly<Record<string, string | null>>,
  edition: string | null,
  redirects: Readonly<Record<string, string>> = {},
  unitRedirects: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
): BsdataRecords {
  const byId: Record<string, string> = {}
  const idOf = (alias: string) => alias.slice('bsdata.'.length).replaceAll('.', '-')
  // An alias is unique only within its kind, so one that is both a unit's own ability and a core
  // one reads as the unit's own, as the Absolver of Sin specialism's Leader profile.
  for (const [key, aliases] of Object.entries(entries))
    for (const alias of aliases) if (alias.startsWith('bsdata.') && !byId[idOf(alias)]?.startsWith('ability:')) byId[idOf(alias)] = key
  // Compaction never redirects a name an active record holds, so a successor never displaces a
  // current alias.
  for (const [alias, key] of Object.entries(redirects))
    if (alias.startsWith('bsdata.') && key.startsWith('ability:')) byId[idOf(alias)] ??= key
  const bySheet: Record<string, string | null> = Object.fromEntries(idsIn(frozen, edition))
  // A frozen row stays the datasheet's record, as it does over an alias.
  for (const [alias, byUnit] of Object.entries(unitRedirects))
    if (alias.startsWith('bsdata.'))
      for (const [unit, key] of Object.entries(byUnit))
        for (const sheet of entries[`unit:${unit}`] ?? [])
          if (sheet.startsWith('bsdata.') && key.startsWith('ability:')) {
            const row = `${idOf(sheet)}/${idOf(alias)}`
            if (bySheet[row] === undefined) bySheet[row] = key
          }
  return { byId, bySheet }
}

export function vsDataRecordOfBsdata(records: BsdataRecords, id: string, sheet?: string): string | undefined {
  const held = sheet ? records.bySheet[`${sheet}/${id}`] : undefined
  return held === undefined ? records.byId[id] : (held ?? undefined)
}
