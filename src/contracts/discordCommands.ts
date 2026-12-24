/** Discord's option types, as its API numbers them. */
const STRING = 3
const INTEGER = 4

/** The longest option value a command takes; Discord caps an autocomplete choice's name and value at the same length. */
export const DISCORD_CHOICE_MAX = 100

const named = (name: string, description: string) => ({
  type: STRING,
  name,
  description,
  required: true,
  autocomplete: true,
  max_length: DISCORD_CHOICE_MAX,
})

const matchup = [named('you', 'Your force disposition'), named('opponent', 'Your opponent’s force disposition')]

/**
 * The slash commands of the Discord rules bot, as `scripts/registerDiscordCommands.ts` registers them. The server answers
 * exactly these, so a changed option needs both a deploy and a new registration.
 */
const COMMANDS = [
  { name: 'unit', description: 'Look up a datasheet: stats, points, weapons and abilities', options: [named('name', 'The unit')] },
  { name: 'stratagem', description: 'Look up a stratagem: cost, timing and what it does', options: [named('name', 'The stratagem')] },
  {
    name: 'detachment',
    description: 'Look up a detachment: its rule, enhancements and stratagems',
    options: [named('name', 'The detachment')],
  },
  { name: 'mission', description: 'Find the primary missions two force dispositions play', options: matchup },
  {
    name: 'layout',
    description: 'Find the battlefield layouts two force dispositions play on',
    options: [
      ...matchup,
      {
        type: INTEGER,
        name: 'layout',
        description: 'Show one layout only',
        choices: ['A', 'B', 'C'].map((letter, at) => ({ name: `Layout ${letter}`, value: at + 1 })),
      },
    ],
  },
  { name: 'rule', description: 'Look up a core rule by its name or number', options: [named('name', 'The rule’s name or number')] },
  {
    name: 'roll',
    description: 'Roll dice',
    options: [
      { type: STRING, name: 'dice', description: 'Up to 100 dice, such as 5D6 or D3+1', required: true, max_length: 20 },
      { type: INTEGER, name: 'target', description: 'Count the dice that roll this or higher', min_value: 2, max_value: 6 },
    ],
  },
] as const

export type DiscordCommand = (typeof COMMANDS)[number]['name']

/** Every command works in servers that add the bot (0) and for accounts that add it (1), in servers, its own DMs and other DMs. */
export const DISCORD_COMMANDS = COMMANDS.map((command) => ({
  type: 1,
  ...command,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
}))

export const DISCORD_COMMAND_NAMES = COMMANDS.map(({ name }) => name)
