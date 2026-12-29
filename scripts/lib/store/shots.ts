import { PREVIEW_EMAIL, PREVIEW_PASSWORD } from '../seedPreview/accounts'
import { DEMO_ROSTERS } from './demo'
import type { StoreDevice } from './device'

const { player } = DEMO_ROSTERS

export async function openAsPreviewPlayer(device: StoreDevice) {
  await device.open()
  if (await device.shows('Create a free account')) {
    await device.tap('Sign in', 3_000)
    await device.fill('Email', PREVIEW_EMAIL)
    await device.fill('Password', PREVIEW_PASSWORD)
    await device.tap('Sign in', 5_000)
  }
  // Reading the player's replies clears the dot they put on every page.
  if (await device.shows(/^Send feedback, /)) await device.tap(/^Send feedback, /, 3_000)
}

async function openBattle({ open, shows, tap, tapRow }: StoreDevice) {
  await open()
  await tap('Battles', 2_500)
  // The demo battle is the newest, so it is the first one with these armies.
  await tapRow(/AshenTalon.*Grey Knights.*Tyranids/, 5_000)
  // Each device asks its own player about a card's optional choices.
  for (const answer of ['Skip', 'Gain 1 CP']) while (await shows(answer)) await tap(answer, 2_000)
}

async function openOpponent(device: StoreDevice) {
  await openBattle(device)
  // A tablet shows both sides at once and has no tabs.
  if (await device.shows('Opponent')) await device.tap('Opponent')
}

/** A tablet has a pane for one unit beside the list. */
async function selectUnit(device: StoreDevice) {
  if (!(await device.isTablet())) return false
  await device.tap(/^Grand Master in Nemesis Dreadknight/, 2_500)
  return true
}

async function openRoster({ open, tap, tapRow }: StoreDevice) {
  await open()
  await tap('Rosters', 2_500)
  await tapRow(new RegExp(`^${player.name}\\b`), 5_000)
}

async function rosterAction(device: StoreDevice, action: string) {
  await openRoster(device)
  await device.tap('Roster actions')
  await device.tap(action, 2_500)
}

async function openBoard(device: StoreDevice) {
  await rosterAction(device, 'Plan deployment')
  await device.tap(/^vs Take and Hold/)
  // A tablet's layouts sit side by side in frames that overlap, so this opens the second one there.
  await device.tapMiddle(/^Plan on terrain layout A/, 2_500)
}

/** A drag over the board moves a model and one past the top closes a phone's sheet, so the page goes back up only as far as it came down. */
async function placeUnits(device: StoreDevice) {
  const scrolled = await device.tap('Place all', 2_000)
  if (scrolled) await device.scroll(-scrolled)
}

async function openMatchups(device: StoreDevice) {
  await rosterAction(device, 'Test targets')
  // A device keeps the sides it last compared.
  if (!(await device.shows(`Remove ${DEMO_ROSTERS.chaos.name}`))) {
    await device.tap('Defending with')
    await device.tap(DEMO_ROSTERS.chaos.name)
    await device.tap('The whole roster')
  }
  await device.waitFor(/Complete$/)
}

/** A phone shows two targets at a time, and the best ones start at the fourth. */
async function showBestTargets(device: StoreDevice) {
  await device.scroll(0.3)
  if (await device.shows(/^Swipe for more targets/)) await device.dragBeside('Attacker / Target', /^Cultist Mob/)
}

async function openExample(device: StoreDevice) {
  await device.open()
  await device.tap('More')
  await device.tap(/^(Combat )?Simulator/i, 3_000)
  await device.tap('Try an example', 3_000)
  if (!(await device.isTablet())) await device.scroll(0.47)
}

/** Each picture in the order the stores show them, with the way to its screen from a fresh launch. */
export const STORE_SHOTS: Record<string, (device: StoreDevice) => Promise<void>> = {
  '01-battle': openBattle,
  '02-deployment': async (device) => {
    await openBoard(device)
    await placeUnits(device)
  },
  '03-matchups': async (device) => {
    await openMatchups(device)
    await showBestTargets(device)
  },
  '04-roster': async (device) => {
    await openRoster(device)
    await selectUnit(device)
  },
  '05-simulator': async (device) => {
    await openExample(device)
    await device.tap(/^Breakdown/)
  },
  '06-threats': async (device) => {
    await openOpponent(device)
    await device.tap(/^Threats from/, 3_000)
  },
  '07-reserves': (device) => rosterAction(device, 'Plan reserves'),
  '08-list-stats': async (device) => {
    await rosterAction(device, 'List stats')
    await device.waitFor(/^From \d+ published/, 60_000)
  },
  '09-league': async (device) => {
    await device.open()
    await device.tap('Friends', 2_500)
    await device.tapRow(/^Sunday Round Robin/, 3_000)
  },
}

type Scene = { name: string; open: (device: StoreDevice) => Promise<void>; play: (device: StoreDevice) => Promise<void> }

/** The preview video's scenes in order. Only `play` is recorded. */
export const STORE_SCENES: Scene[] = [
  { name: 'battle', open: openBattle, play: (device) => device.scroll(0.4) },
  {
    name: 'threats',
    open: openOpponent,
    play: async (device) => {
      await device.tap(/^Threats from/)
    },
  },
  {
    name: 'roster',
    open: openRoster,
    play: async (device) => {
      if (!(await selectUnit(device))) await device.scroll(0.5)
    },
  },
  {
    name: 'deployment',
    open: openBoard,
    play: placeUnits,
  },
  { name: 'matchups', open: openMatchups, play: showBestTargets },
  {
    name: 'simulator',
    open: openExample,
    play: async (device) => {
      await device.tap(/^Breakdown/)
      await device.scroll(0.3)
    },
  },
]
